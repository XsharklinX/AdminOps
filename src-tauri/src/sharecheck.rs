//! «No puedo entrar a la carpeta compartida»: se escribe `\\servidor\recurso` y AdminOps comprueba, en orden y con
//! un resultado por línea, lo que suele romper el acceso:
//!
//! 1. el nombre resuelve (DNS o NetBIOS, lo que use Windows),
//! 2. el equipo responde al ping (su fallo no es definitivo: muchos equipos lo bloquean),
//! 3. el puerto 445 está abierto (tope de 2 s),
//! 4. el tipo de red (en una red pública Windows no deja compartir),
//! 5. hay una clave guardada para ese servidor y de cuándo es,
//! 6. hay conexiones abiertas a ese servidor (error 1219: otro usuario),
//! 7. solo si el servidor parece antiguo: SMB1 (se explica; nunca se activa desde aquí),
//! 8. la carpeta se abre (con un tope de 8 s) y, si no, el código de Windows.
//!
//! Cada fallo trae su arreglo; todos pasan por el Historial. Nada se guarda: ni nombres ni claves.

use crate::tweaks::journal::{Backup, Op};
use crate::tweaks::TweakState;
use serde::Serialize;
use std::net::{IpAddr, Ipv4Addr, SocketAddr, TcpStream, ToSocketAddrs};
use std::time::Duration;
use tauri::State;

/// Cuánto se espera al puerto 445.
const PORT_TIMEOUT: Duration = Duration::from_secs(2);
/// Cuánto se espera a que la carpeta se abra (SMB puede quedarse colgado).
const OPEN_TIMEOUT: Duration = Duration::from_secs(8);
/// Una clave guardada con más días que esto se avisa como «antigua».
const OLD_CREDENTIAL_DAYS: i64 = 180;

const SMB1_TEXT: &str = "Ese servidor parece muy antiguo: los equipos de esa época solo hablan SMB1, un protocolo inseguro que Windows ya no trae activado. Lo recomendable es actualizar ese equipo o su carpeta para que use SMB2 o superior. AdminOps no activa SMB1 por ti.";

#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ShareFix {
    /// `forget-credential` | `close-connections` | `private-network`
    pub id: &'static str,
    pub label: &'static str,
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct ShareStep {
    pub id: &'static str,
    /// `ok` | `warn` | `bad` | `info` | `skip`
    pub level: &'static str,
    pub title: String,
    pub text: String,
    pub fix: Option<ShareFix>,
}

#[derive(Serialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct ShareCheck {
    pub host: String,
    pub path: String,
    pub steps: Vec<ShareStep>,
    /// La carpeta se abrió. `None`: no se probó (solo se escribió el servidor).
    pub opened: Option<bool>,
    /// Código de Windows del fallo al abrir (`os error N`), para explicarlo.
    pub open_code: Option<i32>,
    /// El texto del error tal cual (la interfaz lo traduce con su diccionario).
    pub open_raw: Option<String>,
}

fn step(id: &'static str, level: &'static str, title: &str, text: impl Into<String>) -> ShareStep {
    ShareStep { id, level, title: title.into(), text: text.into(), fix: None }
}

fn with_fix(mut s: ShareStep, id: &'static str, label: &'static str) -> ShareStep {
    s.fix = Some(ShareFix { id, label });
    s
}

/// Lo que se escribe: `\\servidor` o `\\servidor\recurso[\subcarpeta]`. Devuelve (servidor, ruta completa).
pub(crate) fn parse_target(input: &str) -> Result<(String, String), String> {
    let t = input.trim().trim_end_matches('\\');
    let bad = || r"Escribe la ruta así: \\servidor\recurso".to_string();
    if !t.starts_with(r"\\") {
        return Err(bad());
    }
    if let Some((host, _)) = crate::shares::parse_unc(t) {
        return Ok((host.to_string(), t.to_string()));
    }
    let host = &t[2..];
    if !host.contains('\\') && crate::office::valid_host(host) {
        return Ok((host.to_string(), t.to_string()));
    }
    Err(bad())
}

/// ¿La credencial guardada (`target`) es del servidor `host`? Vale el nombre corto, el largo y el prefijo de dominio.
pub(crate) fn credential_matches(target: &str, host: &str) -> bool {
    let t = target.trim().trim_start_matches('\\').to_ascii_lowercase();
    let t = t.strip_prefix("domain:target=").or_else(|| t.strip_prefix("target=")).unwrap_or(&t);
    let h = host.trim().to_ascii_lowercase();
    if t.is_empty() || h.is_empty() {
        return false;
    }
    t == h || t.strip_prefix(&format!("{h}.")).is_some() || h.strip_prefix(&format!("{t}.")).is_some()
}

/// Rutas `\\servidor\recurso` de la salida de `net use` que son del servidor (por nombre o por alguna de sus IP).
pub(crate) fn connections_to(net_use: &str, host: &str, ips: &[String]) -> Vec<String> {
    let mut out: Vec<String> = Vec::new();
    for tok in net_use.split_whitespace().filter(|t| t.starts_with(r"\\")) {
        let server = tok[2..].split('\\').next().unwrap_or("");
        let same = credential_matches(server, host) || ips.iter().any(|ip| ip.eq_ignore_ascii_case(server));
        if same && !out.iter().any(|o| o.eq_ignore_ascii_case(tok)) {
            out.push(tok.to_string());
        }
    }
    out
}

/// Errores de «entrar» (el servidor contesta, pero no te deja pasar con lo que le damos).
pub(crate) fn is_auth_code(code: i32) -> bool {
    matches!(code, 5 | 86 | 1219 | 1326 | 1327 | 1385 | 1907 | 1909 | 2242)
}

/// ¿El servidor parece antiguo? Contesta en el 445 pero Windows no logra hablar con él (no es ni un permiso ni un nombre
/// mal escrito), o solo contesta en el puerto de NetBIOS.
pub(crate) fn looks_old(p445: bool, p139: bool, open_code: Option<i32>) -> bool {
    (!p445 && p139) || (p445 && matches!(open_code, Some(58 | 64 | 121 | 1231)))
}

/// Días desde un FILETIME (cien nanosegundos desde 1601).
pub(crate) fn filetime_age_days(filetime: u64, now_unix: i64) -> Option<i64> {
    if filetime == 0 {
        return None;
    }
    let unix = (filetime / 10_000_000) as i64 - 11_644_473_600;
    Some(((now_unix - unix) / 86_400).max(0))
}

#[derive(Debug, Clone)]
struct SavedCredential {
    target: String,
    /// Días desde que se guardó, si se sabe.
    age_days: Option<i64>,
}

#[cfg(windows)]
fn saved_credentials() -> Vec<SavedCredential> {
    use windows_sys::Win32::Security::Credentials::{CredEnumerateW, CredFree, CREDENTIALW};
    let mut count = 0u32;
    let mut list: *mut *mut CREDENTIALW = std::ptr::null_mut();
    if unsafe { CredEnumerateW(std::ptr::null(), 0, &mut count, &mut list) } == 0 {
        return vec![];
    }
    let read = |p: *const u16| -> String {
        if p.is_null() {
            return String::new();
        }
        let len = (0..).take_while(|&i| unsafe { *p.add(i) } != 0).count();
        String::from_utf16_lossy(unsafe { std::slice::from_raw_parts(p, len) })
    };
    let now = chrono::Utc::now().timestamp();
    let mut out = Vec::new();
    for i in 0..count as usize {
        let c = unsafe { &**list.add(i) };
        let ft = ((c.LastWritten.dwHighDateTime as u64) << 32) | c.LastWritten.dwLowDateTime as u64;
        out.push(SavedCredential { target: read(c.TargetName), age_days: filetime_age_days(ft, now) });
    }
    unsafe { CredFree(list.cast()) };
    out
}

#[cfg(not(windows))]
fn saved_credentials() -> Vec<SavedCredential> {
    vec![]
}

/// Los destinos de las claves guardadas que son de ese servidor (las de este proceso).
fn credentials_for(host: &str) -> Vec<SavedCredential> {
    saved_credentials().into_iter().filter(|c| credential_matches(&c.target, host)).collect()
}

// ---------- Como el usuario de la sesión ----------
//
// En modo técnico (elevado, o con la cuenta de otro) este proceso no ve lo de la sesión del usuario: sus conexiones de
// red son de otro inicio de sesión de Windows, y sus claves guardadas y su acceso a la carpeta pueden ser de otra
// cuenta. Entonces todo eso se mira y se hace como él (`shellopen::run_script_as_user`, que espera y devuelve la salida).

/// Cuánto se espera al usuario de la sesión (la apertura de prueba ya tiene su tope de 8 s dentro).
const AS_USER_WAIT: Duration = Duration::from_secs(45);

/// Función de PowerShell que lista las claves guardadas del usuario como líneas `FILETIME|destino`
/// (CredEnumerateW; los campos de CREDENTIALW se leen por posición: TargetName en 8 y LastWritten en 8 + 2 punteros).
const CRED_LIST_PS: &str = r#"if (-not ('AdminOpsCred' -as [type])) {
Add-Type -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
public static class AdminOpsCred {
  [DllImport("advapi32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
  static extern bool CredEnumerateW(string filter, int flags, out int count, out IntPtr list);
  [DllImport("advapi32.dll")]
  static extern void CredFree(IntPtr p);
  public static string[] List() {
    int n; IntPtr list;
    if (!CredEnumerateW(null, 0, out n, out list)) { return new string[0]; }
    var o = new List<string>();
    try {
      for (int i = 0; i < n; i++) {
        IntPtr c = Marshal.ReadIntPtr(list, i * IntPtr.Size);
        IntPtr t = Marshal.ReadIntPtr(c, 8);
        long ft = Marshal.ReadInt64(c, 8 + 2 * IntPtr.Size);
        o.Add(ft.ToString() + "|" + Marshal.PtrToStringUni(t));
      }
    } finally { CredFree(list); }
    return o.ToArray();
  }
}
'@
}
"#;

/// Lo que se ve desde la sesión del usuario.
#[derive(Debug, Default)]
struct UserView {
    creds: Vec<SavedCredential>,
    net_use: String,
    /// La apertura de prueba, si se pidió.
    open: Option<Result<(), (Option<i32>, String)>>,
}

/// Las líneas `FILETIME|destino` a claves guardadas.
fn parse_cred_lines(lines: &[String], now_unix: i64) -> Vec<SavedCredential> {
    lines
        .iter()
        .filter_map(|l| l.split_once('|'))
        .map(|(ft, t)| SavedCredential { target: t.to_string(), age_days: ft.trim().parse::<i64>().ok().and_then(|f| filetime_age_days(f.max(0) as u64, now_unix)) })
        .collect()
}

/// Un campo de ConvertTo-Json que puede llegar como texto suelto o como lista.
fn json_strings(v: Option<&serde_json::Value>) -> Vec<String> {
    match v {
        Some(serde_json::Value::Array(a)) => a.iter().filter_map(|x| x.as_str().map(String::from)).collect(),
        Some(serde_json::Value::String(s)) => vec![s.clone()],
        _ => vec![],
    }
}

/// La respuesta JSON del script del usuario a `UserView`.
fn parse_user_view(json: &str, now_unix: i64) -> Option<UserView> {
    let v: serde_json::Value = serde_json::from_str(json.trim()).ok()?;
    let creds = parse_cred_lines(&json_strings(v.get("creds")), now_unix);
    let net_use = v.get("netUse").and_then(|x| x.as_str()).unwrap_or("").to_string();
    let open = match v.get("open") {
        Some(o) if o.is_object() => Some(if o.get("ok").and_then(|x| x.as_bool()) == Some(true) {
            Ok(())
        } else {
            let code = o.get("code").and_then(|x| x.as_i64()).map(|c| c as i32);
            let raw = o.get("raw").and_then(|x| x.as_str()).unwrap_or("").to_string();
            Err((code, raw))
        }),
        _ => None,
    };
    Some(UserView { creds, net_use, open })
}

/// El script del usuario: sus claves, su `net use` y, si `full` no está vacío, abrir esa carpeta con un tope de 8 s.
fn user_view_script(full: Option<&str>) -> String {
    let mut s = String::from(CRED_LIST_PS);
    s.push_str(&crate::ps::text_var("full", full.unwrap_or("")));
    s.push_str(
        r#"$creds = @([AdminOpsCred]::List())
# Con 'Stop', Windows PowerShell 5.1 corta el script en cuanto un programa escribe en su salida de error (2>&1).
$ErrorActionPreference = 'Continue'
$netUse = (& net.exe use 2>&1 | ForEach-Object { "$_" } | Out-String)
$ErrorActionPreference = 'Stop'
$open = $null
if ($full) {
  $ps = [powershell]::Create().AddScript({
    param($p)
    try { [void][IO.Directory]::GetFileSystemEntries($p); 'ok' }
    catch { $e = $_.Exception; while ($e.InnerException) { $e = $e.InnerException }; 'err|' + $e.HResult + '|' + $e.Message }
  }).AddArgument($full)
  $h = $ps.BeginInvoke()
  if ($h.AsyncWaitHandle.WaitOne(8000)) {
    $r = "$(@($ps.EndInvoke($h)) | Select-Object -Last 1)"
    if ($r -eq 'ok') { $open = @{ ok = $true } }
    else {
      $parts = $r.Split('|', 3)
      $hr = 0; [void][int]::TryParse($parts[1], [ref]$hr)
      $code = $null
      if ((($hr -shr 16) -band 0xFFFF) -eq 0x8007) { $code = $hr -band 0xFFFF }
      $msg = if ($parts.Count -gt 2) { $parts[2] } else { $r }
      if ($code -ne $null) { $msg = "$msg (os error $code)" }
      $open = @{ ok = $false; code = $code; raw = $msg }
    }
  } else {
    $open = @{ ok = $false; code = $null; raw = 'La conexión tardó demasiado y se canceló. (os error 10060)' }
  }
}
[pscustomobject]@{ creds = $creds; netUse = $netUse; open = $open } | ConvertTo-Json -Compress -Depth 4
"#,
    );
    s
}

/// Lo que se ve desde la sesión del usuario. En modo usuario, aquí mismo; en modo técnico, como él. `Err`: no se pudo
/// mirar como el usuario (no se da nada por bueno).
fn user_view(full: Option<&str>) -> Result<UserView, String> {
    if !crate::shellopen::acts_as_other() {
        return Ok(UserView {
            creds: saved_credentials(),
            net_use: crate::ps::exec("net.exe", &["use"]).unwrap_or_default(),
            open: full.map(try_open),
        });
    }
    let out = crate::shellopen::run_script_as_user(&user_view_script(full), AS_USER_WAIT)?;
    parse_user_view(&out, chrono::Utc::now().timestamp()).ok_or_else(|| crate::shellopen::NOT_AS_USER.to_string())
}

/// Abre la carpeta (listarla) con tope de tiempo. `Ok(())` o `(código de Windows, texto)`.
fn try_open(path: &str) -> Result<(), (Option<i32>, String)> {
    let (tx, rx) = std::sync::mpsc::channel();
    let p = path.to_string();
    std::thread::spawn(move || {
        let r = std::fs::read_dir(&p).map(|_| ()).map_err(|e| (e.raw_os_error(), e.to_string()));
        let _ = tx.send(r);
    });
    match rx.recv_timeout(OPEN_TIMEOUT) {
        Ok(r) => r,
        Err(_) => Err((None, "La conexión tardó demasiado y se canceló. (os error 10060)".into())),
    }
}

fn open_port(addrs: &[SocketAddr], port: u16) -> bool {
    addrs.iter().take(3).any(|a| TcpStream::connect_timeout(&SocketAddr::new(a.ip(), port), PORT_TIMEOUT).is_ok())
}

/// El tipo de la red por la que se llega a esa IP: (índice del adaptador, categoría).
fn route_category(ip: &str) -> Option<(u32, String)> {
    let script = format!(
        "{}$r = @(Find-NetRoute -RemoteIPAddress $ip -ErrorAction SilentlyContinue)\n\
         $dir = $r | Where-Object {{ $_.IPAddress }} | Select-Object -First 1\n\
         $idx = if ($dir) {{ $dir.InterfaceIndex }} else {{ $null }}\n\
         $p = if ($idx) {{ Get-NetConnectionProfile -InterfaceIndex $idx -ErrorAction SilentlyContinue | Select-Object -First 1 }} else {{ $null }}\n\
         [pscustomobject]@{{ ifIndex = $idx; category = if ($p) {{ \"$($p.NetworkCategory)\" }} else {{ '' }} }} | ConvertTo-Json -Compress\n",
        crate::ps::text_var("ip", ip)
    );
    let out = crate::ps::powershell_opts(&script, crate::ps::Opts { timeout: Some(Duration::from_secs(20)), task: None }).ok()?;
    let v: serde_json::Value = serde_json::from_str(out.trim()).ok()?;
    let idx = v.get("ifIndex")?.as_u64()? as u32;
    Some((idx, v.get("category").and_then(|c| c.as_str()).unwrap_or("").to_string()))
}

fn fmt_age(days: i64) -> String {
    match days {
        0 => "hoy".into(),
        1 => "ayer".into(),
        d if d < 60 => format!("hace {d} días"),
        d if d < 700 => format!("hace {} meses", d / 30),
        d => format!("hace {} años", d / 365),
    }
}

/// Las comprobaciones, en orden. Sin tocar nada.
#[tauri::command(async)]
pub fn share_check(path: String) -> Result<ShareCheck, String> {
    let (host, full) = parse_target(&path)?;
    let mut steps: Vec<ShareStep> = Vec::new();
    let is_ip = host.parse::<IpAddr>().is_ok();

    // 1. ¿El nombre resuelve?
    let addrs: Vec<SocketAddr> = (host.as_str(), 445u16).to_socket_addrs().map(|a| a.collect()).unwrap_or_default();
    let ips: Vec<String> = addrs.iter().map(|a| a.ip().to_string()).collect();
    if addrs.is_empty() {
        steps.push(step("name", "bad", "El nombre resuelve", "Windows no encuentra ningún equipo con ese nombre. Revisa que esté bien escrito, prueba con su IP o mira que el DNS de esta red lo conozca."));
    } else if is_ip {
        steps.push(step("name", "ok", "El nombre resuelve", "Has escrito una IP: no hace falta resolver nada."));
    } else {
        steps.push(step("name", "ok", "El nombre resuelve", format!("Corresponde a {}.", ips.iter().take(2).cloned().collect::<Vec<_>>().join(" y "))));
    }

    // 2. Ping (su fallo no es definitivo).
    let v4: Option<Ipv4Addr> = addrs.iter().find_map(|a| match a.ip() {
        IpAddr::V4(v) => Some(v),
        _ => None,
    });
    match v4 {
        None if addrs.is_empty() => steps.push(step("ping", "skip", "Responde al ping", "Sin nombre resuelto no se puede probar.")),
        None => steps.push(step("ping", "skip", "Responde al ping", "El equipo solo tiene dirección IPv6: el ping no se prueba.")),
        Some(ip) => {
            let (status, _, ms) = crate::network::tools::echo(ip, 64, 1500);
            if status == 0 {
                steps.push(step("ping", "ok", "Responde al ping", format!("Contestó en {ms} ms.")));
            } else {
                steps.push(step("ping", "warn", "Responde al ping", "No contestó. No es definitivo: muchos equipos tienen el ping bloqueado aunque compartan carpetas."));
            }
        }
    }

    // 3. Puerto 445.
    let p445 = !addrs.is_empty() && open_port(&addrs, 445);
    if addrs.is_empty() {
        steps.push(step("port", "skip", "Puerto 445 abierto", "Sin nombre resuelto no se puede probar."));
    } else if p445 {
        steps.push(step("port", "ok", "Puerto 445 abierto", "El equipo acepta conexiones de carpetas compartidas."));
    } else {
        steps.push(step("port", "bad", "Puerto 445 abierto", "No contesta por el puerto de las carpetas compartidas: el equipo está apagado, su cortafuegos lo bloquea, no comparte archivos o hay un cortafuegos en medio."));
    }
    let p139 = !p445 && !addrs.is_empty() && open_port(&addrs, 139);

    // 4. Tipo de red.
    match ips.first().and_then(|ip| route_category(ip)) {
        Some((_, cat)) if cat == "Public" => steps.push(with_fix(
            step("network", "bad", "Tipo de red", "Esta red está marcada como pública y Windows no deja compartir carpetas en ellas."),
            "private-network",
            "Marcar esta red como privada",
        )),
        Some((_, cat)) if cat.is_empty() => steps.push(step("network", "info", "Tipo de red", "Windows no dice de qué tipo es la red por la que se llega a ese equipo.")),
        Some((_, cat)) => steps.push(step("network", "ok", "Tipo de red", if cat == "DomainAuthenticated" { "Red de dominio: compartir carpetas está permitido." } else { "Red privada: compartir carpetas está permitido." })),
        None => steps.push(step("network", "skip", "Tipo de red", "No se pudo saber el tipo de red.")),
    }

    // Se intenta abrir antes de valorar claves y conexiones: su resultado las explica. Las claves, las conexiones y la
    // apertura son de la sesión del usuario: en modo técnico se miran como él (si no se puede, no se da nada por bueno).
    let has_share = crate::shares::parse_unc(&full).is_some();
    let probe = has_share && !addrs.is_empty() && p445;
    let view = match user_view(probe.then_some(full.as_str())) {
        Ok(v) => v,
        Err(e) => {
            log::warn!("Carpeta compartida: no se pudo mirar como el usuario de la sesión: {e}");
            // En auditoría no se registra la tarea ni se escribe en la carpeta temporal del usuario: se dice así.
            let why = if e == crate::shellopen::IN_AUDIT {
                crate::shellopen::IN_AUDIT
            } else {
                "No se pudo mirar como el usuario de la sesión, y lo que ve AdminOps en modo técnico no es lo suyo. Usa esta comprobación en modo usuario."
            };
            steps.push(step("credentials", "skip", "Clave guardada para ese servidor", why));
            steps.push(step("connections", "skip", "Conexiones abiertas a ese servidor", why));
            if looks_old(p445, p139, None) {
                steps.push(step("smb1", "warn", "Servidor antiguo (SMB1)", SMB1_TEXT));
            }
            steps.push(step("open", "skip", "La carpeta se abre", why));
            return Ok(ShareCheck { host, path: full, steps, opened: None, open_code: None, open_raw: None });
        }
    };
    let opened = view.open;
    let open_code = opened.as_ref().and_then(|r| r.as_ref().err()).and_then(|(c, _)| *c);
    let auth_failed = open_code.is_some_and(is_auth_code);

    // 5. Claves guardadas.
    let creds: Vec<SavedCredential> = view.creds.into_iter().filter(|c| credential_matches(&c.target, &host)).collect();
    if creds.is_empty() {
        steps.push(step("credentials", "ok", "Clave guardada para ese servidor", "No hay ninguna clave guardada: Windows pedirá usuario y contraseña."));
    } else {
        let newest = creds.iter().filter_map(|c| c.age_days).min();
        let old = newest.is_some_and(|d| d >= OLD_CREDENTIAL_DAYS);
        let when = newest.map(|d| format!(" La más reciente se guardó {}.", fmt_age(d))).unwrap_or_default();
        let n = creds.len();
        let has = if n == 1 { "Hay una clave guardada para ese servidor.".to_string() } else { format!("Hay {n} claves guardadas para ese servidor.") };
        if auth_failed || old {
            let why = if auth_failed { " Windows las usa solas y el servidor no las acepta: lo más probable es que sean las viejas." } else { " Es antigua: si la contraseña cambió desde entonces, Windows sigue enviando la vieja." };
            steps.push(with_fix(step("credentials", "warn", "Clave guardada para ese servidor", format!("{has}{when}{why}")), "forget-credential", "Olvidar la clave guardada"));
        } else {
            steps.push(step("credentials", "info", "Clave guardada para ese servidor", format!("{has}{when}")));
        }
    }

    // 6. Conexiones abiertas a ese servidor.
    let conns = connections_to(&view.net_use, &host, &ips);
    if open_code == Some(1219) {
        steps.push(with_fix(
            step("connections", "bad", "Conexiones abiertas a ese servidor", "Ya hay una conexión a ese servidor con otro usuario y Windows no deja dos a la vez (error 1219)."),
            "close-connections",
            "Cerrar las conexiones a ese servidor",
        ));
    } else if !conns.is_empty() && auth_failed {
        steps.push(with_fix(
            step("connections", "warn", "Conexiones abiertas a ese servidor", format!("Hay {} abierta(s) a ese servidor, seguramente con otro usuario: Windows reutiliza esa y no deja entrar con la tuya.", conns.len())),
            "close-connections",
            "Cerrar las conexiones a ese servidor",
        ));
    } else if conns.is_empty() {
        steps.push(step("connections", "ok", "Conexiones abiertas a ese servidor", "No hay ninguna abierta."));
    } else {
        steps.push(step("connections", "info", "Conexiones abiertas a ese servidor", format!("Hay {} abierta(s) a ese servidor.", conns.len())));
    }

    // 7. SMB1, solo si parece antiguo.
    if looks_old(p445, p139, open_code) {
        steps.push(step("smb1", "warn", "Servidor antiguo (SMB1)", SMB1_TEXT));
    }

    // 8. La carpeta se abre.
    let (opened_flag, open_raw) = match &opened {
        None => (None, None),
        Some(Ok(())) => (Some(true), None),
        Some(Err((_, raw))) => (Some(false), Some(raw.clone())),
    };
    match opened {
        None if !has_share => steps.push(step("open", "info", "La carpeta se abre", "Escribe también el recurso (\\\\servidor\\recurso) para probar que se abre.")),
        None => steps.push(step("open", "skip", "La carpeta se abre", "No se prueba hasta que el servidor conteste.")),
        Some(Ok(())) => steps.push(step("open", "ok", "La carpeta se abre", "Se abre y se puede ver lo que hay dentro.")),
        Some(Err(_)) => steps.push(step("open", "bad", "La carpeta se abre", "Windows no la abre.")),
    }

    Ok(ShareCheck { host, path: full, steps, opened: opened_flag, open_code, open_raw })
}

fn host_arg(host: &str) -> Result<String, String> {
    let h = host.trim().trim_start_matches('\\');
    if crate::office::valid_host(h) {
        Ok(h.to_string())
    } else {
        Err("Nombre de servidor no válido.".into())
    }
}

/// Las claves guardadas de ese servidor que ve el usuario de la sesión (en modo técnico, como él).
fn session_credentials_for(host: &str) -> Result<Vec<SavedCredential>, String> {
    if !crate::shellopen::acts_as_other() {
        return Ok(credentials_for(host));
    }
    let script = format!("{CRED_LIST_PS}[AdminOpsCred]::List()\n");
    let out = crate::shellopen::run_script_as_user(&script, AS_USER_WAIT)?;
    let lines: Vec<String> = out.lines().map(|l| l.trim().to_string()).filter(|l| !l.is_empty()).collect();
    Ok(parse_cred_lines(&lines, chrono::Utc::now().timestamp()).into_iter().filter(|c| credential_matches(&c.target, host)).collect())
}

/// La salida de `net use` del usuario de la sesión (en modo técnico, como él).
fn session_net_use() -> Result<String, String> {
    if !crate::shellopen::acts_as_other() {
        return Ok(crate::ps::exec("net.exe", &["use"]).unwrap_or_default());
    }
    crate::shellopen::run_script_as_user(NET_USE_PS, AS_USER_WAIT)
}

/// `net use` como el usuario. Con 'Stop', Windows PowerShell 5.1 corta el script en cuanto un programa escribe en su
/// salida de error (2>&1): aquí va con 'Continue'.
const NET_USE_PS: &str = "$ErrorActionPreference = 'Continue'\n& net.exe use 2>&1 | ForEach-Object { \"$_\" } | Out-String\n";

/// El script de `run_each_as_user`: cada elemento de `$datos` (lista JSON) con el programa, aunque falle alguno.
fn run_each_script(program: &str, args: &[&str]) -> String {
    let quoted: Vec<String> = args.iter().map(|a| if *a == "{}" { "$x".to_string() } else { crate::ps::ps_literal(a) }).collect();
    // 'Continue': en Windows PowerShell 5.1, con 'Stop', un programa que escribe en su salida de error (2>&1) corta el
    // script y los demás no se tratarían (p. ej. `net use` de una conexión que ya no está). Sin `@(…)`: en Windows
    // PowerShell 5.1 `ConvertFrom-Json` saca la lista entera como un solo objeto y `@(…)` daría una sola vuelta.
    format!(
        "$ErrorActionPreference = 'Continue'\nforeach ($x in (ConvertFrom-Json $datos)) {{ try {{ & {} {} 2>&1 | Out-Null }} catch {{ }} }}\n'ok'\n",
        crate::ps::ps_literal(program),
        quoted.join(" ")
    )
}

/// Un programa (`cmdkey`, `net`) con cada uno de `items` como argumento, como el usuario de la sesión. `args` lleva
/// `{}` donde va cada uno. No mira el resultado: quien llama lo vuelve a comprobar.
fn run_each_as_user(program: &str, args: &[&str], items: &[String]) -> Result<(), String> {
    let list = serde_json::to_string(items).unwrap_or_default();
    crate::shellopen::run_script_as_user_with_data(&run_each_script(program, args), &list, AS_USER_WAIT).map(|_| ())
}

/// Borra las claves guardadas de ese servidor (solo las suyas). En modo técnico, las del usuario de la sesión (como él).
/// Después vuelve a mirar: solo cuenta lo que de verdad ya no está.
#[tauri::command(async)]
pub fn share_forget_credential(host: String, tweaks: State<'_, TweakState>) -> Result<String, String> {
    let host = host_arg(&host)?;
    let r = (|| {
        let targets: Vec<String> = session_credentials_for(&host)?.into_iter().map(|c| c.target).collect();
        if targets.is_empty() {
            return Err("No hay ninguna clave guardada para ese servidor.".to_string());
        }
        if crate::shellopen::acts_as_other() {
            let deletes: Vec<String> = targets.iter().map(|t| format!("/delete:{t}")).collect();
            run_each_as_user("cmdkey.exe", &["{}"], &deletes)?;
        } else {
            for t in &targets {
                let _ = crate::ps::exec("cmdkey.exe", &[&format!("/delete:{t}")]);
            }
        }
        let left = session_credentials_for(&host)?;
        let done = targets.iter().filter(|t| !left.iter().any(|l| l.target.eq_ignore_ascii_case(t))).count();
        match (done, left.len()) {
            (0, _) => Err("Windows no dejó borrar la clave guardada.".to_string()),
            (n, 0) => Ok(n),
            (n, m) => Err(format!("Se olvidaron {n} clave(s), pero quedan {m} guardada(s) para ese servidor que Windows no dejó borrar.")),
        }
    })();
    tweaks.record(Op::Run, "Olvidar la clave guardada de un servidor de archivos", &r);
    r.map(|n| format!("{n} clave(s) guardada(s) olvidada(s). La próxima vez Windows pedirá usuario y contraseña."))
}

/// Cierra las conexiones abiertas a ese servidor (`net use \\servidor /delete`). En modo técnico, las del usuario de la
/// sesión (como él). Después vuelve a mirar: solo se da por hecho si ya no queda ninguna.
#[tauri::command(async)]
pub fn share_close_connections(host: String, tweaks: State<'_, TweakState>) -> Result<String, String> {
    let host = host_arg(&host)?;
    let ips: Vec<String> = (host.as_str(), 445u16).to_socket_addrs().map(|a| a.map(|x| x.ip().to_string()).collect()).unwrap_or_default();
    let r = (|| {
        let listing = session_net_use()?;
        let before = connections_to(&listing, &host, &ips);
        let mut targets: Vec<String> = before.iter().filter_map(|c| c[2..].split('\\').next().map(|s| format!(r"\\{s}"))).collect();
        if targets.is_empty() {
            targets.push(format!(r"\\{host}"));
        }
        targets.sort_by_key(|t| t.to_ascii_lowercase());
        targets.dedup_by(|a, b| a.eq_ignore_ascii_case(b));
        if crate::shellopen::acts_as_other() {
            run_each_as_user("net.exe", &["use", "{}", "/delete", "/y"], &targets)?;
        } else {
            for t in &targets {
                let _ = crate::ps::exec("net.exe", &["use", t, "/delete", "/y"]);
            }
        }
        let after = connections_to(&session_net_use()?, &host, &ips);
        if !after.is_empty() {
            return Err(format!("Siguen abiertas {} conexión(es) a ese servidor: Windows no dejó cerrarlas (hay archivos abiertos).", after.len()));
        }
        if before.is_empty() {
            return Err("No había conexiones que cerrar.".to_string());
        }
        Ok(())
    })();
    tweaks.record(Op::Run, "Cerrar las conexiones a un servidor de archivos", &r);
    r.map(|()| "Conexiones cerradas. Vuelve a abrir la carpeta: Windows pedirá usuario y contraseña si hace falta.".into())
}

/// Pone como privada la red por la que se llega a ese servidor (con «Deshacer»).
#[tauri::command(async)]
pub fn share_private_network(host: String, tweaks: State<'_, TweakState>) -> Result<String, String> {
    let host = host_arg(&host)?;
    if !crate::elevation::is_elevated() {
        return Err("Requiere ejecutar AdminOps como administrador.".into());
    }
    let ip = (host.as_str(), 445u16).to_socket_addrs().ok().and_then(|mut a| a.next()).map(|a| a.ip().to_string()).ok_or("No se encuentra ese servidor.")?;
    let (idx, cat) = route_category(&ip).ok_or("Windows no dice por qué red se llega a ese servidor.")?;
    if cat != "Public" {
        return Err("La red no es pública: no hace falta cambiarla.".into());
    }
    let script = format!("$i = {idx}\nSet-NetConnectionProfile -InterfaceIndex $i -NetworkCategory Private\n'ok'");
    let r = crate::ps::powershell_opts(&script, crate::ps::Opts { timeout: Some(Duration::from_secs(30)), task: None }).map(|_| ());
    tweaks.log_change("Marcar la red como privada", vec![Backup::NetworkCategory { interface_index: idx, previous: cat }], &r);
    r?;
    Ok("La red ahora es privada.".into())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn escribe_la_ruta_bien() {
        assert_eq!(parse_target(r"\\SRV01\Datos").unwrap(), ("SRV01".into(), r"\\SRV01\Datos".into()));
        assert_eq!(parse_target(r"  \\srv01.oficina.local\datos\sub\  ").unwrap().0, "srv01.oficina.local");
        assert_eq!(parse_target(r"\\10.0.0.5").unwrap(), ("10.0.0.5".into(), r"\\10.0.0.5".into()));
        for mal in ["", r"srv01\datos", "//srv01/datos", r"\\", r"\\srv 01\datos", r"\\srv01\da|tos"] {
            assert!(parse_target(mal).is_err(), "{mal:?} debería fallar");
        }
    }

    #[test]
    fn claves_del_servidor() {
        assert!(credential_matches("srv01", "SRV01"));
        assert!(credential_matches("Domain:target=SRV01", "srv01"));
        assert!(credential_matches("srv01.oficina.local", "srv01"));
        assert!(credential_matches("srv01", "srv01.oficina.local"));
        assert!(!credential_matches("srv010", "srv01"));
        assert!(!credential_matches("MicrosoftOffice16_Data:SSPI:ana@x.com", "srv01"));
        assert!(!credential_matches("", "srv01"));
    }

    #[test]
    fn conexiones_del_servidor() {
        let salida = "Estado  Local  Remoto  Red\n-----\nOK  Z:  \\\\SRV01\\Datos  Microsoft Windows Network\nOK      \\\\srv01\\IPC$  Microsoft Windows Network\nOK  Y:  \\\\OTRO\\x  Microsoft Windows Network\nOK  X:  \\\\10.0.0.5\\z  Microsoft Windows Network\n";
        assert_eq!(connections_to(salida, "srv01", &[]).len(), 2);
        assert_eq!(connections_to(salida, "otro", &[]).len(), 1);
        assert_eq!(connections_to(salida, "srv01", &["10.0.0.5".into()]).len(), 3);
        assert!(connections_to("", "srv01", &[]).is_empty());
    }

    #[test]
    fn servidor_antiguo_y_errores_de_entrada() {
        assert!(looks_old(true, false, Some(58)));
        assert!(looks_old(false, true, None));
        assert!(!looks_old(true, false, Some(5)));
        assert!(!looks_old(false, false, None));
        assert!(is_auth_code(5) && is_auth_code(1219) && is_auth_code(1326));
        assert!(!is_auth_code(53) && !is_auth_code(67));
    }

    #[test]
    fn edad_de_una_clave() {
        let now = 1_700_000_000i64;
        let ft = ((now - 10 * 86_400 + 11_644_473_600) as u64) * 10_000_000;
        assert_eq!(filetime_age_days(ft, now), Some(10));
        assert_eq!(filetime_age_days(0, now), None);
        assert_eq!(fmt_age(0), "hoy");
        assert_eq!(fmt_age(400), "hace 13 meses");
    }

    #[test]
    fn lo_que_ve_el_usuario_se_entiende() {
        let now = 1_700_000_000i64;
        let ft = (now - 3 * 86_400 + 11_644_473_600) * 10_000_000;
        let json = format!(r#"{{"creds":["{ft}|Domain:target=SRV01","0|otra"],"netUse":"OK  Z:  \\\\SRV01\\Datos  Red","open":{{"ok":false,"code":5,"raw":"Acceso denegado (os error 5)"}}}}"#);
        let v = parse_user_view(&json, now).unwrap();
        assert_eq!(v.creds.len(), 2);
        assert_eq!(v.creds[0].age_days, Some(3));
        assert_eq!(v.creds[1].age_days, None);
        assert_eq!(connections_to(&v.net_use, "srv01", &[]).len(), 1);
        assert!(matches!(v.open, Some(Err((Some(5), _)))));
        // Una sola clave llega como texto suelto; sin apertura, `open` es null.
        let v = parse_user_view(r#"{"creds":"0|srv01","netUse":"","open":null}"#, now).unwrap();
        assert_eq!(v.creds.len(), 1);
        assert!(v.open.is_none());
        assert!(parse_user_view(r#"{"creds":[],"netUse":"","open":{"ok":true}}"#, now).unwrap().open.unwrap().is_ok());
        assert!(parse_user_view("no es json", now).is_none());
    }

    #[test]
    fn los_scripts_del_usuario_son_powershell_valido() {
        assert_eq!(crate::ps::parse_errors(&user_view_script(Some(r"\\srv01\datos"))), "");
        assert_eq!(crate::ps::parse_errors(&user_view_script(None)), "");
        assert_eq!(crate::ps::parse_errors(&format!("{CRED_LIST_PS}[AdminOpsCred]::List()\n")), "");
        let inner = user_view_script(None);
        let wrapped = crate::shellopen::user_wrapper(&inner, r"C:\x\salida.txt", None);
        assert_eq!(crate::ps::parse_errors(&wrapped), "");
        assert_eq!(crate::ps::parse_errors(&crate::shellopen::as_user_script("S-1-5-21-1-2-3-1001", &inner, r"C:\x\salida.txt", None, 45).unwrap()), "");
        assert_eq!(crate::ps::parse_errors(NET_USE_PS), "");
        assert_eq!(crate::ps::parse_errors(&run_each_script("net.exe", &["use", "{}", "/delete", "/y"])), "");
    }

    /// Un destino que falla (`net use` de una conexión que ya no está: escribe en su salida de error y sale con error) no
    /// corta los demás: los dos dejan su marca en un archivo de prueba de %TEMP%.
    #[test]
    fn cada_destino_se_trata_aunque_falle_uno() {
        let marks = std::env::temp_dir().join(format!("adminops-prueba-destinos-{}-{:?}.txt", std::process::id(), std::thread::current().id()).replace(['(', ')'], ""));
        let _ = std::fs::remove_file(&marks);
        let script = run_each_script("cmd.exe", &["/c", "{}"]).replace("'ok'", "'fin'");
        let datos = crate::ps::text_var("datos", r#"["echo uno>>\"%ADMINOPS_PRUEBA%\" & echo mal 1>&2 & exit /b 2","echo dos>>\"%ADMINOPS_PRUEBA%\""]"#);
        let env = crate::ps::text_var("env:ADMINOPS_PRUEBA", &marks.to_string_lossy());
        // Un PowerShell propio: la variable de entorno de la prueba no queda en el de las consultas.
        let out = crate::ps::powershell_process(&format!("{env}{datos}{script}"), crate::ps::Opts { timeout: Some(Duration::from_secs(30)), task: None }).unwrap();
        assert_eq!(out.trim(), "fin");
        let got = std::fs::read_to_string(&marks).unwrap_or_default();
        let _ = std::fs::remove_file(&marks);
        assert_eq!(got.lines().map(str::trim).collect::<Vec<_>>(), ["uno", "dos"], "{got:?}");
    }

    /// En Windows PowerShell 5.1 el bucle da una vuelta por elemento de la lista (con `@(ConvertFrom-Json …)` daba una
    /// sola con la lista entera). El «programa» es una función de la prueba que solo apunta lo que recibe.
    #[test]
    fn el_bucle_da_una_vuelta_por_elemento() {
        let script = run_each_script("contar", &["{}"]).replace("'ok'", "");
        let probe = format!(
            "$vistas = New-Object System.Collections.ArrayList\nfunction contar {{ [void]$vistas.Add(\"$args\") }}\n{}{script}$vistas.Count\n",
            crate::ps::text_var("datos", r#"["uno","dos"]"#)
        );
        let out = crate::ps::powershell_process(&probe, crate::ps::Opts { timeout: Some(Duration::from_secs(30)), task: None }).unwrap();
        assert_eq!(out.trim(), "2");
    }

    /// Las claves del propio usuario se leen igual por PowerShell (como el usuario) que por Rust.
    #[test]
    fn las_claves_por_powershell_son_las_mismas() {
        let out = crate::pspool::query(&format!("{CRED_LIST_PS}[AdminOpsCred]::List()\n"), Some(Duration::from_secs(60)), "claves").unwrap();
        let lines: Vec<String> = out.lines().map(|l| l.trim().to_string()).filter(|l| !l.is_empty()).collect();
        let by_ps = parse_cred_lines(&lines, chrono::Utc::now().timestamp());
        let by_rust = saved_credentials();
        let mut a: Vec<_> = by_ps.iter().map(|c| (c.target.clone(), c.age_days)).collect();
        let mut b: Vec<_> = by_rust.iter().map(|c| (c.target.clone(), c.age_days)).collect();
        a.sort();
        b.sort();
        assert_eq!(a, b);
    }

    /// A mano, contra el propio equipo: `cargo test --lib share_check_a_mano -- --ignored --nocapture`
    #[test]
    #[ignore]
    fn share_check_a_mano() {
        let r = share_check(r"\\localhost\recurso-que-no-existe".into()).unwrap();
        for s in &r.steps {
            println!("{:<12} {:<5} {} · {}", s.id, s.level, s.title, s.text);
        }
        println!("opened={:?} code={:?} raw={:?}", r.opened, r.open_code, r.open_raw);
        println!("credenciales de localhost: {:?}", credentials_for("localhost").len());
    }

    #[test]
    fn un_servidor_que_no_existe_no_rompe_la_comprobacion() {
        // El nombre no resuelve: sin ping, sin puerto y sin abrir; todo sale en orden y sin colgarse.
        let r = share_check(r"\\adminops-no-existe.invalid\datos".into()).unwrap();
        let ids: Vec<&str> = r.steps.iter().map(|s| s.id).collect();
        assert_eq!(&ids[..3], ["name", "ping", "port"]);
        assert_eq!(r.steps[0].level, "bad");
        assert_eq!(r.opened, None);
    }
}
