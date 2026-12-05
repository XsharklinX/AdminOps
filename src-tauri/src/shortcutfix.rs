//! «Los accesos directos ya no abren»: cambió el servidor (\\srv-viejo → \\srv-nuevo) o la letra de una unidad, y los
//! accesos directos del Escritorio, del menú Inicio y de la barra de tareas apuntan a un sitio que ya no existe.
//!
//! AdminOps los busca como el usuario de la sesión (sus unidades de red y sus credenciales), los agrupa por el sitio
//! que falta (`\\servidor\carpeta` o `X:`) y propone el sitio nuevo: prueba con las unidades de red del usuario, con
//! los servidores a los que apuntan sus accesos que sí funcionan y con las letras de unidad que hay, y se queda con el
//! que hace abrir más accesos. Antes de cambiar nada se ve, acceso a acceso, si abrirá; al cambiarlos se guarda una
//! copia de cada uno (los del usuario, en su carpeta local de AdminOps; los del Escritorio público, en los datos de
//! AdminOps) y el cambio queda en el Historial con su «Deshacer».
//!
//! La interfaz nunca recibe rutas con el nombre del usuario (se tapan con `escalate::scrub`) ni las rutas de los
//! archivos .lnk: trabaja con su número en la última búsqueda, que se guarda aquí.
//!
//! Lo que devuelve el script del usuario (las rutas de los .lnk, si son del Escritorio público) lo escribe un proceso
//! que el usuario controla: el proceso elevado nunca escribe donde diga ese script. Los del Escritorio público los
//! cambia solo si el .lnk está directamente en el Escritorio público que lee él mismo, sin enlaces, y relee el destino
//! del acceso en ese momento (ver `shared_lnk_path` y `RETARGET_PS`).

use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::Duration;

/// Cuánto se espera al usuario de la sesión (cada ruta de red tiene su tope dentro y el script entero, 90 s).
const WAIT: Duration = Duration::from_secs(120);
/// Candidatos que se prueban por grupo, y accesos de muestra por candidato.
const MAX_CANDIDATES: usize = 8;
const SAMPLE: usize = 4;
const TITLE: &str = "Arreglar accesos directos rotos (cambiar de servidor o de unidad)";

/// Prueba una ruta con tope de tiempo, sin que un servidor caído congele el script. De una ruta de red (o de una letra
/// de unidad de red, que se traduce a su `\\servidor\carpeta` con las unidades del usuario) se mira primero el servidor:
/// su nombre (3 s, para los nombres NetBIOS) y su puerto 445 (1,5 s), una vez por servidor; luego la ruta en un hilo
/// aparte (4 s; si no contesta, esa carpeta compartida se da por caída y no se vuelve a esperar). Las de los discos del
/// equipo, directamente. Pasados 90 s, lo que quede se da como «sin comprobar» (las llamadas esperan 120–150 s).
///
/// `ok`, `missing` (no existe), `down` (no responde), `denied` (existe pero este usuario no tiene permiso) o `unknown`
/// (sin comprobar: WebDAV/SharePoint, direcciones web, un error que no dice si existe). Solo `missing` y `down` cuentan
/// como rotas (`is_dead`): lo demás nunca se quita ni se cambia.
pub(crate) const TEST_PATH_PS: &str = r#"$__hosts = @{}
$__roots = @{}
$__fin = (Get-Date).AddSeconds(90)
$__local = @([IO.DriveInfo]::GetDrives() | Where-Object { $_.DriveType -eq 'Fixed' -or $_.DriveType -eq 'Removable' } | ForEach-Object { $_.Name.Substring(0, 1).ToUpper() })
$__map = @{}
Get-ChildItem 'HKCU:\Network' -ErrorAction SilentlyContinue | ForEach-Object { $r = "$((Get-ItemProperty -LiteralPath $_.PSPath -ErrorAction SilentlyContinue).RemotePath)"; if ($r) { $__map[$_.PSChildName.Substring(0, 1).ToUpper()] = $r } }
try { Get-PSDrive -PSProvider FileSystem -ErrorAction Stop | Where-Object { "$($_.DisplayRoot)".StartsWith('\\') } | ForEach-Object { $__map[$_.Name.Substring(0, 1).ToUpper()] = "$($_.DisplayRoot)" } } catch { }
$__probe = {
  param($x)
  try { [void][IO.File]::GetAttributes($x); 'ok' }
  catch {
    $e = $_.Exception; if ($e.InnerException) { $e = $e.InnerException }
    $code = $e.HResult -band 0xFFFF
    if ($e -is [UnauthorizedAccessException] -or $code -in @(5, 1219, 1311, 1326, 1907, 1909)) { 'denied' }
    elseif ($e -is [IO.FileNotFoundException] -or $e -is [IO.DirectoryNotFoundException] -or $code -in @(2, 3, 53, 67, 123)) { 'missing' }
    else { 'unknown' }
  }
}
function Test-Servidor([string]$h) {
  if (-not $__hosts.ContainsKey($h)) {
    $ok = $false; $c = $null
    try {
      $n = [Net.Dns]::GetHostAddressesAsync($h)
      if ($n.Wait(3000) -and $n.Result.Count -gt 0) {
        $c = New-Object Net.Sockets.TcpClient($n.Result[0].AddressFamily)
        $t = $c.ConnectAsync($n.Result[0], 445); $ok = $t.Wait(1500) -and $c.Connected
      }
    } catch { $ok = $false } finally { if ($c) { $c.Dispose() } }
    $__hosts[$h] = $ok
  }
  $__hosts[$h]
}
function Test-Ruta([string]$p) {
  if (-not $p) { return 'missing' }
  if ($p -match '^[a-z][a-z0-9+.-]+://') { return 'unknown' }
  if ($p -match '^([A-Za-z]):' -and $__local -contains $Matches[1].ToUpper()) { return (& $__probe $p) }
  $unc = $p
  if ($p -match '^([A-Za-z]):' -and $__map.ContainsKey($Matches[1].ToUpper())) { $unc = $__map[$Matches[1].ToUpper()] }
  $root = ''
  if ($unc.StartsWith('\\')) {
    $parts = $unc.Substring(2).Split('\')
    $h = $parts[0]
    if ($h -match '@' -or $unc -match '(?i)\\DavWWWRoot(\\|$)') { return 'unknown' }
    # No es SMB por el 445: Escritorio remoto, WSL, maquinas virtuales y los prefijos \\?\ y \\.\
    if ($h -in @('?', '.', 'tsclient', 'wsl$', 'wsl.localhost', 'Mac', 'vmware-host')) { return 'unknown' }
    $root = ('\\' + $h + '\' + $(if ($parts.Count -gt 1) { $parts[1] } else { '' })).ToUpper()
    if ($__roots.ContainsKey($root)) { return 'down' }
    if (-not (Test-Servidor $h)) { return 'down' }
  }
  if ((Get-Date) -gt $__fin) { return 'unknown' }
  $ps = [powershell]::Create().AddScript($__probe).AddArgument($p)
  $w = $ps.BeginInvoke()
  if ($w.AsyncWaitHandle.WaitOne(4000)) {
    $r = "$(@($ps.EndInvoke($w)) | Select-Object -Last 1)"; $ps.Dispose()
    if ($r) { $r } else { 'unknown' }
  } else {
    [void]$ps.BeginStop($null, $null)
    if ($root) { $__roots[$root] = 1 }
    'down'
  }
}
"#;

/// ¿Cuenta como roto? Solo lo que no existe o no responde; «sin permiso» y «sin comprobar», no.
pub(crate) fn is_dead(state: &str) -> bool {
    state == "missing" || state == "down"
}

/// Busca los accesos directos del usuario (Escritorio, menú Inicio, barra de tareas) y del Escritorio público, y
/// devuelve los rotos, los servidores de los que funcionan y las unidades de red del usuario.
const SCAN_PS: &str = r#"$ErrorActionPreference = 'Continue'
$sh = New-Object -ComObject WScript.Shell
$dirs = @(
  @{ p = [Environment]::GetFolderPath('Desktop'); w = 'desktop'; s = $false },
  @{ p = [Environment]::GetFolderPath('Programs'); w = 'start'; s = $false },
  @{ p = (Join-Path $env:APPDATA 'Microsoft\Internet Explorer\Quick Launch\User Pinned\TaskBar'); w = 'taskbar'; s = $false },
  @{ p = [Environment]::GetFolderPath('CommonDesktopDirectory'); w = 'desktop'; s = $true }
)
$broken = @(); $roots = @{}; $n = 0
foreach ($d in $dirs) {
  if (-not $d.p -or -not (Test-Path -LiteralPath $d.p)) { continue }
  $depth = if ($d.w -eq 'start') { 3 } else { 0 }
  foreach ($f in @(Get-ChildItem -LiteralPath $d.p -Filter *.lnk -File -Recurse -Depth $depth -ErrorAction SilentlyContinue | Select-Object -First 400)) {
    $n++
    try { $l = $sh.CreateShortcut($f.FullName) } catch { continue }
    $t = "$($l.TargetPath)"
    if (-not $t -or $t -match '^(shell:|::|[a-z]+://)') { continue }
    $st = Test-Ruta $t
    if ($st -eq 'ok') {
      if ($t.StartsWith('\\')) { $parts = $t.Substring(2).Split('\'); if ($parts.Count -ge 2) { $roots['\\' + $parts[0] + '\' + $parts[1]] = 1 } }
      continue
    }
    if ($st -ne 'missing' -and $st -ne 'down') { continue }
    $broken += [pscustomobject]@{ lnk = $f.FullName; name = $f.BaseName; where = $d.w; shared = $d.s; target = $t; workdir = "$($l.WorkingDirectory)"; state = $st }
  }
}
$mapped = @(Get-ChildItem 'HKCU:\Network' -ErrorAction SilentlyContinue | ForEach-Object { [pscustomobject]@{ letter = $_.PSChildName.ToUpper() + ':'; remote = "$((Get-ItemProperty -LiteralPath $_.PSPath -ErrorAction SilentlyContinue).RemotePath)" } })
$drives = @([IO.DriveInfo]::GetDrives() | Where-Object { ($_.DriveType -eq 'Fixed' -or $_.DriveType -eq 'Removable') -and $_.IsReady } | ForEach-Object { $_.Name.Substring(0, 2).ToUpper() })
[pscustomobject]@{ scanned = $n; broken = $broken; roots = @($roots.Keys); mapped = $mapped; drives = $drives } | ConvertTo-Json -Depth 4 -Compress
"#;

/// Prueba rutas (una lista JSON en `$datos`) y devuelve su estado en el mismo orden.
const PROBE_PS: &str = r#"$ErrorActionPreference = 'Continue'
$out = @(foreach ($p in (ConvertFrom-Json $datos)) { Test-Ruta "$p" })
ConvertTo-Json -InputObject $out -Compress
"#;

/// Cambia el sitio de los accesos de `$datos` (JSON: `de`, `a`, `copias`, `fecha` e `items` con `lnk` y `copia`). El
/// destino se relee del propio .lnk en ese momento y solo se cambia si empieza por `de` (nunca se escribe un destino
/// que venga de fuera). Antes se copia cada uno en `copias` (`usuario`: la carpeta local de AdminOps de quien ejecuta
/// el script, `%LOCALAPPDATA%\AdminOps\copias-accesos\<fecha>`). No toca enlaces ni lo que no sea un `.lnk`. Devuelve,
/// por cada uno, `ok` con el destino y la carpeta de trabajo de antes (para deshacer) o el error.
const RETARGET_PS: &str = r#"$ErrorActionPreference = 'Continue'
$sh = New-Object -ComObject WScript.Shell
$j0 = ConvertFrom-Json $datos
function Cambiar([string]$p, [string]$de, [string]$a) {
  if (-not $p -or $p.Length -lt $de.Length -or -not $p.StartsWith($de, [StringComparison]::OrdinalIgnoreCase)) { return '' }
  $resto = $p.Substring($de.Length)
  if ($resto -and -not $resto.StartsWith('\')) { return '' }
  $a + $resto
}
$copias = if ($j0.copias -eq 'usuario') { Join-Path $env:LOCALAPPDATA ('AdminOps\copias-accesos\' + $j0.fecha) } else { "$($j0.copias)" }
$out = @(foreach ($j in $j0.items) {
  try {
    $it = Get-Item -LiteralPath $j.lnk -Force -ErrorAction Stop
    if ($it.PSIsContainer -or $it.Extension -ne '.lnk' -or ($it.Attributes -band [IO.FileAttributes]::ReparsePoint)) { throw 'no es un acceso directo normal' }
    $l = $sh.CreateShortcut($it.FullName)
    $t = "$($l.TargetPath)"; $w = "$($l.WorkingDirectory)"
    $nt = Cambiar $t $j0.de $j0.a
    if (-not $nt) { throw 'ya no apunta al sitio que falta' }
    if ($copias) { [void](New-Item -ItemType Directory -Force -Path $copias -ErrorAction Stop); Copy-Item -LiteralPath $it.FullName -Destination (Join-Path $copias $j.copia) -Force -ErrorAction Stop }
    $l.TargetPath = $nt
    $nw = Cambiar $w $j0.de $j0.a
    if ($nw) { $l.WorkingDirectory = $nw }
    $l.Save()
    [pscustomobject]@{ ok = $true; t = $t; w = $w; e = '' }
  } catch { [pscustomobject]@{ ok = $false; t = ''; w = ''; e = "$($_.Exception.Message)" } }
})
ConvertTo-Json -InputObject $out -Compress
"#;

/// Deshace: deja cada acceso de `$datos` (lista JSON con `lnk`, `target`, `workdir`) como estaba.
const RESTORE_PS: &str = r#"$ErrorActionPreference = 'Continue'
$sh = New-Object -ComObject WScript.Shell
$out = @(foreach ($j in (ConvertFrom-Json $datos)) {
  try {
    $it = Get-Item -LiteralPath $j.lnk -Force -ErrorAction Stop
    if ($it.PSIsContainer -or $it.Extension -ne '.lnk' -or ($it.Attributes -band [IO.FileAttributes]::ReparsePoint)) { throw 'no es un acceso directo normal' }
    $l = $sh.CreateShortcut($it.FullName)
    $l.TargetPath = "$($j.target)"
    $l.WorkingDirectory = "$($j.workdir)"
    $l.Save()
    [pscustomobject]@{ ok = $true; t = ''; w = ''; e = '' }
  } catch { [pscustomobject]@{ ok = $false; t = ''; w = ''; e = "$($_.Exception.Message)" } }
})
ConvertTo-Json -InputObject $out -Compress
"#;

#[derive(Deserialize, Default, Debug, Clone)]
#[serde(rename_all = "camelCase", default)]
struct RawItem {
    lnk: String,
    name: String,
    #[serde(rename = "where")]
    place: String,
    shared: bool,
    target: String,
    workdir: String,
    state: String,
}

#[derive(Deserialize, Default, Debug, Clone)]
#[serde(rename_all = "camelCase", default)]
struct Mapped {
    letter: String,
    remote: String,
}

#[derive(Deserialize, Default, Debug)]
#[serde(rename_all = "camelCase", default)]
struct RawScan {
    scanned: usize,
    #[serde(deserialize_with = "one_or_many")]
    broken: Vec<RawItem>,
    #[serde(deserialize_with = "one_or_many")]
    roots: Vec<String>,
    #[serde(deserialize_with = "one_or_many")]
    mapped: Vec<Mapped>,
    #[serde(deserialize_with = "one_or_many")]
    drives: Vec<String>,
}

/// ConvertTo-Json deja una lista de uno como el elemento suelto.
fn one_or_many<'de, D, T>(d: D) -> Result<Vec<T>, D::Error>
where
    D: serde::Deserializer<'de>,
    T: serde::de::DeserializeOwned,
{
    let v = serde_json::Value::deserialize(d)?;
    Ok(match v {
        serde_json::Value::Null => vec![],
        serde_json::Value::Array(a) => a.into_iter().filter_map(|x| serde_json::from_value(x).ok()).collect(),
        other => serde_json::from_value(other).map(|x| vec![x]).unwrap_or_default(),
    })
}

/// La última búsqueda: la interfaz se refiere a los accesos por su número aquí.
static LAST: Mutex<Vec<RawItem>> = Mutex::new(Vec::new());

#[derive(Serialize, Debug, Clone, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct BrokenItem {
    pub idx: usize,
    pub name: String,
    /// desktop | start | taskbar
    pub place: String,
    /// Del Escritorio público (cambiarlo pide modo técnico).
    pub shared: bool,
    /// A dónde apunta (con el nombre del usuario tapado).
    pub target: String,
    /// down: el servidor no responde · missing: no existe.
    pub state: String,
}

#[derive(Serialize, Debug, Clone, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct BrokenGroup {
    /// Lo que falta: `\\servidor\carpeta`, `X:` o vacío (el archivo ya no está y no hay a qué cambiarlo).
    pub root: String,
    pub items: Vec<BrokenItem>,
    /// El sitio nuevo que hace abrir más accesos de la muestra, si hay alguno.
    pub suggestion: Option<String>,
    /// Cuántos de la muestra abren con la sugerencia (de `sample`).
    pub suggestion_ok: usize,
    pub sample: usize,
}

#[derive(Serialize, Debug, Clone)]
#[serde(rename_all = "camelCase")]
pub struct BrokenScan {
    pub scanned: usize,
    pub groups: Vec<BrokenGroup>,
}

#[derive(Serialize, Debug, Clone)]
#[serde(rename_all = "camelCase")]
pub struct PreviewItem {
    pub idx: usize,
    pub name: String,
    pub target: String,
    pub ok: bool,
}

/// Cómo estaba un acceso directo antes de cambiarlo, para «Deshacer» en el Historial.
#[derive(Serialize, Deserialize, Debug, Clone, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ShortcutUndo {
    pub lnk: String,
    pub target: String,
    pub workdir: String,
    /// Del Escritorio público: se deshace desde el proceso elevado (y solo si sigue allí).
    pub shared: bool,
}

/// `\\srv\carpeta\sub\a.xlsx` → `\\srv\carpeta`; `Z:\conta\a.xlsx` → `Z:`; lo demás → vacío.
pub fn root_of(path: &str) -> String {
    if let Some(rest) = path.strip_prefix(r"\\") {
        let mut it = rest.split('\\').filter(|s| !s.is_empty());
        return match (it.next(), it.next()) {
            (Some(h), Some(s)) => format!(r"\\{h}\{s}"),
            _ => String::new(),
        };
    }
    let b = path.as_bytes();
    if b.len() >= 2 && b[0].is_ascii_alphabetic() && b[1] == b':' {
        return path[..2].to_ascii_uppercase();
    }
    String::new()
}

/// Cambia el principio `from` (sin distinguir mayúsculas) por `to`. `None` si `path` no empieza por `from` (o lo que
/// sigue no es un `\`: `\\srv\conta` no cambia `\\srv\contabilidad`).
pub fn swap_root(path: &str, from: &str, to: &str) -> Option<String> {
    let from = from.trim_end_matches('\\');
    let to = to.trim().trim_end_matches('\\');
    if from.is_empty() || to.is_empty() || path.len() < from.len() || !path.is_char_boundary(from.len()) || !path[..from.len()].eq_ignore_ascii_case(from) {
        return None;
    }
    let rest = &path[from.len()..];
    if !(rest.is_empty() || rest.starts_with('\\')) {
        return None;
    }
    Some(format!("{to}{rest}"))
}

/// ¿Vale `to` como sitio nuevo? `\\servidor\carpeta` (con o sin más carpetas) o una letra de unidad `X:`.
pub fn valid_root(to: &str) -> bool {
    let t = to.trim().trim_end_matches('\\');
    if t.contains(['"', '*', '?', '<', '>', '|', '\n', '\r']) {
        return false;
    }
    if let Some(rest) = t.strip_prefix(r"\\") {
        let parts: Vec<&str> = rest.split('\\').collect();
        return parts.len() >= 2 && parts.iter().all(|p| !p.is_empty() && !p.contains(':'));
    }
    let b = t.as_bytes();
    b.len() >= 2 && b[0].is_ascii_alphabetic() && b[1] == b':' && (b.len() == 2 || b[2] == b'\\') && !t[2..].contains(':')
}

/// La ruta de un acceso del Escritorio público que puede tocar el proceso elevado, rehecha desde `desk` (el Escritorio
/// público que lee este proceso, no el script del usuario): `lnk` tiene que ser un archivo `.lnk` directamente dentro
/// de `desk`, sin subcarpetas, `..` ni flujos (`a.lnk:x`). `None` si no lo es.
pub fn shared_lnk_path(lnk: &str, desk: &Path) -> Option<PathBuf> {
    let norm = |s: &str| s.strip_prefix(r"\\?\").unwrap_or(s).replace('/', "\\").trim_end_matches('\\').to_lowercase();
    let (parent, name) = lnk.replace('/', "\\").rsplit_once('\\').map(|(p, n)| (p.to_string(), n.to_string()))?;
    let lower = name.to_lowercase();
    if name.len() <= 4 || !lower.ends_with(".lnk") || name.contains(':') || name.trim_matches(['.', ' ']).is_empty() || name.starts_with(' ') {
        return None;
    }
    if parent.split('\\').any(|c| c == "." || c == "..") {
        return None;
    }
    let desk_s = desk.to_str()?;
    if desk_s.is_empty() || norm(&parent) != norm(desk_s) {
        return None;
    }
    Some(desk.join(name))
}

/// El Escritorio público según Windows (no lo que diga el script del usuario ni una variable de entorno).
#[cfg(windows)]
fn public_desktop() -> Option<PathBuf> {
    use windows::Win32::System::Com::CoTaskMemFree;
    use windows::Win32::UI::Shell::{FOLDERID_PublicDesktop, SHGetKnownFolderPath, KF_FLAG_DEFAULT};
    // SAFETY: la cadena la reserva Windows y se libera con CoTaskMemFree tras copiarla.
    unsafe {
        let p = SHGetKnownFolderPath(&FOLDERID_PublicDesktop, KF_FLAG_DEFAULT, None).ok()?;
        let s = p.to_string().ok();
        CoTaskMemFree(Some(p.0 as *const std::ffi::c_void));
        s.filter(|s| !s.is_empty()).map(PathBuf::from)
    }
}

#[cfg(not(windows))]
fn public_desktop() -> Option<PathBuf> {
    None
}

/// ¿Es `p` lo que dice ser, sin enlaces ni junctions? (`dir`: carpeta; si no, archivo).
fn no_link(p: &Path, dir: bool) -> bool {
    let Ok(m) = std::fs::symlink_metadata(p) else { return false };
    #[cfg(windows)]
    let reparse = {
        use std::os::windows::fs::MetadataExt;
        m.file_attributes() & 0x400 != 0
    };
    #[cfg(not(windows))]
    let reparse = m.file_type().is_symlink();
    !reparse && if dir { m.is_dir() } else { m.is_file() }
}

/// La ruta del .lnk del Escritorio público, comprobada por este proceso (ver `shared_lnk_path`), y que ni ella ni el
/// Escritorio público son enlaces.
fn checked_shared(lnk: &str) -> Result<PathBuf, String> {
    let desk = public_desktop().filter(|d| no_link(d, true)).ok_or("no se encuentra el Escritorio público")?;
    let p = shared_lnk_path(lnk, &desk).ok_or("no está en el Escritorio público")?;
    if !no_link(&p, false) {
        return Err("no es un acceso directo normal".into());
    }
    Ok(p)
}

/// Las sugerencias que se prueban para un grupo: las unidades de red del usuario (su ruta y su letra), los servidores
/// a los que apuntan sus accesos que sí abren y, para una letra, las demás letras que hay. Sin repetir ni el propio.
fn candidates(root: &str, scan: &RawScan) -> Vec<String> {
    let mut out: Vec<String> = Vec::new();
    let mut push = |c: String| {
        if !c.is_empty() && !c.eq_ignore_ascii_case(root) && !out.iter().any(|o| o.eq_ignore_ascii_case(&c)) {
            out.push(c);
        }
    };
    let unc = root.starts_with(r"\\");
    if unc {
        // El mismo nombre de carpeta en otro servidor primero (\\srv-viejo\conta → \\srv-nuevo\conta).
        let share = root.rsplit('\\').next().unwrap_or("");
        for m in &scan.mapped {
            let r = root_of(&m.remote);
            if r.rsplit('\\').next().is_some_and(|s| s.eq_ignore_ascii_case(share)) {
                push(r);
            }
        }
        for r in &scan.roots {
            if r.rsplit('\\').next().is_some_and(|s| s.eq_ignore_ascii_case(share)) {
                push(r.clone());
            }
        }
        for m in &scan.mapped {
            push(root_of(&m.remote));
            push(m.letter.clone());
        }
        for r in &scan.roots {
            push(r.clone());
        }
    } else {
        for m in &scan.mapped {
            push(m.letter.clone());
            push(root_of(&m.remote));
        }
        for d in &scan.drives {
            push(d.clone());
        }
    }
    out.truncate(MAX_CANDIDATES);
    out
}

fn group(scan: &RawScan) -> Vec<(String, Vec<usize>)> {
    let mut by: BTreeMap<String, Vec<usize>> = BTreeMap::new();
    for (i, it) in scan.broken.iter().enumerate() {
        // Un archivo que ya no está en una carpeta que sí existe no se arregla cambiando el sitio.
        let r = root_of(&it.target);
        let key = if it.state == "missing" && r.len() == 2 && scan.drives.iter().any(|d| d.eq_ignore_ascii_case(&r)) { String::new() } else { r.to_ascii_uppercase() };
        by.entry(key).or_default().push(i);
    }
    let mut v: Vec<_> = by.into_iter().collect();
    // Los que tienen arreglo primero, el grupo más grande antes.
    v.sort_by_key(|(r, ix)| (r.is_empty(), std::cmp::Reverse(ix.len())));
    v
}

fn display(path: &str) -> String {
    crate::escalate::scrub(path)
}

fn as_user(script: &str, data: Option<&str>) -> Result<String, String> {
    let full = format!("{TEST_PATH_PS}{script}");
    match data {
        Some(d) => crate::shellopen::run_script_as_user_with_data(&full, d, WAIT),
        None => crate::shellopen::run_script_as_user(&full, WAIT),
    }
}

fn probe(paths: &[String]) -> Result<Vec<bool>, String> {
    if paths.is_empty() {
        return Ok(vec![]);
    }
    let out = as_user(PROBE_PS, Some(&serde_json::to_string(paths).map_err(|e| e.to_string())?))?;
    let v: Vec<String> = match serde_json::from_str::<serde_json::Value>(out.trim()).map_err(|e| format!("Respuesta inesperada: {e}"))? {
        serde_json::Value::Array(a) => a.into_iter().map(|x| x.as_str().unwrap_or("").to_string()).collect(),
        serde_json::Value::String(s) => vec![s],
        _ => vec![],
    };
    Ok(paths.iter().enumerate().map(|(i, _)| v.get(i).is_some_and(|s| s == "ok")).collect())
}

/// Busca los accesos directos rotos del usuario de la sesión y propone el sitio nuevo de cada grupo.
#[tauri::command(async)]
pub fn shortcuts_broken() -> Result<BrokenScan, String> {
    scan_broken(true)
}

/// `keep`: se guarda como la lista con la que trabaja la tarjeta (sus números). La comprobación de «Solucionar
/// problemas» no la toca: la tarjeta abierta seguiría mandando los números de su búsqueda.
fn scan_broken(keep: bool) -> Result<BrokenScan, String> {
    let out = as_user(SCAN_PS, None)?;
    let mut scan: RawScan = serde_json::from_str(out.trim()).map_err(|e| format!("Respuesta inesperada: {e}"))?;
    scan.broken.retain(|it| is_dead(&it.state));
    let groups = group(&scan);
    // Todas las pruebas de todos los grupos en una sola llamada (en modo técnico, cada llamada es una tarea programada).
    let mut asks: Vec<String> = Vec::new();
    let mut plan: Vec<(usize, String, Vec<usize>)> = Vec::new(); // (grupo, candidato, posiciones en asks)
    for (gi, (root, ix)) in groups.iter().enumerate() {
        if root.is_empty() {
            continue;
        }
        for c in candidates(root, &scan) {
            let mut pos = Vec::new();
            for &i in ix.iter().take(SAMPLE) {
                if let Some(p) = swap_root(&scan.broken[i].target, root, &c) {
                    pos.push(asks.len());
                    asks.push(p);
                }
            }
            plan.push((gi, c, pos));
        }
    }
    let results = probe(&asks)?;
    let mut out_groups = Vec::new();
    for (gi, (root, ix)) in groups.iter().enumerate() {
        let best = plan
            .iter()
            .filter(|(g, _, _)| *g == gi)
            .map(|(_, c, pos)| (c, pos.iter().filter(|&&p| results.get(p).copied().unwrap_or(false)).count()))
            .filter(|(_, n)| *n > 0)
            .max_by_key(|(_, n)| *n);
        out_groups.push(BrokenGroup {
            root: display(root),
            items: ix
                .iter()
                .map(|&i| {
                    let it = &scan.broken[i];
                    BrokenItem { idx: i, name: it.name.clone(), place: it.place.clone(), shared: it.shared, target: display(&it.target), state: it.state.clone() }
                })
                .collect(),
            suggestion: best.map(|(c, _)| display(c)),
            suggestion_ok: best.map_or(0, |(_, n)| n),
            sample: ix.len().min(SAMPLE),
        });
    }
    if keep {
        *LAST.lock().unwrap_or_else(|e| e.into_inner()) = scan.broken;
    }
    Ok(BrokenScan { scanned: scan.scanned, groups: out_groups })
}

/// La comprobación «Accesos directos que no abren» de «Solucionar problemas» (la usa la solución guiada para decir si
/// ya funciona). Arreglarlos se hace en su tarjeta, con la vista previa.
pub fn check() -> Result<Vec<crate::troubleshoot::Finding>, String> {
    Ok(findings_of(&scan_broken(false)?))
}

pub fn findings_of(s: &BrokenScan) -> Vec<crate::troubleshoot::Finding> {
    use crate::troubleshoot::finding;
    let n: usize = s.groups.iter().map(|g| g.items.len()).sum();
    if n == 0 {
        return vec![finding("ok", "Los accesos directos abren", format!("Los {} accesos directos revisados del Escritorio, el menú Inicio y la barra de tareas abren bien.", s.scanned))];
    }
    let sites = s.groups.iter().filter(|g| !g.root.is_empty()).map(|g| g.root.clone()).collect::<Vec<_>>().join(", ");
    vec![finding(
        "bad",
        if n == 1 { "1 acceso directo no abre".to_string() } else { format!("{n} accesos directos no abren") },
        format!(
            "{}Arréglalos en «Solucionar problemas» → «Accesos directos que no abren»: se propone el sitio nuevo y se ve antes cuáles abrirán.",
            if sites.is_empty() { String::new() } else { format!("Apuntan a {sites}, que ya no está. ") }
        ),
    )
    .page("troubleshoot")]
}

/// El sitio que falta de verdad (sin tapar) de un grupo: el de su primer acceso.
fn real_root(items: &[RawItem], idx: &[usize]) -> Result<String, String> {
    let first = idx.first().and_then(|&i| items.get(i)).ok_or("Vuelve a buscar los accesos directos: la lista ha cambiado.")?;
    let r = root_of(&first.target);
    if r.is_empty() {
        return Err("Estos accesos directos no apuntan a un servidor ni a una unidad: no hay sitio que cambiar.".into());
    }
    Ok(r)
}

fn picked(idx: &[usize]) -> Result<(Vec<RawItem>, String), String> {
    let all = LAST.lock().unwrap_or_else(|e| e.into_inner()).clone();
    let root = real_root(&all, idx)?;
    let mut v = Vec::new();
    for &i in idx {
        let it = all.get(i).ok_or("Vuelve a buscar los accesos directos: la lista ha cambiado.")?;
        if !root_of(&it.target).eq_ignore_ascii_case(&root) {
            return Err("Los accesos elegidos no apuntan al mismo sitio.".into());
        }
        v.push(it.clone());
    }
    Ok((v, root))
}

/// Cómo quedaría cada acceso con el sitio nuevo `to`, y si abriría.
#[tauri::command(async)]
pub fn shortcuts_preview(idx: Vec<usize>, to: String) -> Result<Vec<PreviewItem>, String> {
    if !valid_root(&to) {
        return Err("Escribe el sitio nuevo como \\\\servidor\\carpeta o como una letra de unidad (Z:).".into());
    }
    let (items, root) = picked(&idx)?;
    let news: Vec<String> = items.iter().map(|it| swap_root(&it.target, &root, &to).unwrap_or_default()).collect();
    let ok = probe(&news)?;
    Ok(items.iter().zip(&idx).zip(news.iter().zip(ok)).map(|((it, &i), (n, ok))| PreviewItem { idx: i, name: it.name.clone(), target: display(n), ok }).collect())
}

#[derive(Serialize, Debug, Clone)]
#[serde(rename_all = "camelCase")]
pub struct RetargetResult {
    pub done: usize,
    pub failed: Vec<String>,
    /// Dónde quedaron las copias de los de antes, sin el nombre del usuario.
    pub copies: Vec<String>,
}

/// Lo que contesta `RETARGET_PS` / `RESTORE_PS` por cada acceso.
#[derive(Deserialize, Default, Debug, Clone, PartialEq)]
#[serde(default)]
struct Outcome {
    ok: bool,
    t: String,
    w: String,
    e: String,
}

fn outcomes(out: &str) -> Vec<Outcome> {
    match serde_json::from_str::<serde_json::Value>(out.trim()) {
        Ok(serde_json::Value::Array(a)) => a.into_iter().map(|x| serde_json::from_value(x).unwrap_or_default()).collect(),
        Ok(o @ serde_json::Value::Object(_)) => vec![serde_json::from_value(o).unwrap_or_default()],
        _ => vec![],
    }
}

/// El nombre de la copia de un acceso: su número y su nombre sin caracteres que no valen en un archivo.
fn copy_name(n: usize, name: &str) -> String {
    format!("{n:03}-{}.lnk", name.chars().filter(|c| !r#"\/:*?"<>|"#.contains(*c) && !c.is_control()).take(60).collect::<String>())
}

/// Cambia el sitio de los accesos elegidos por `to` (los que no abrirían con él, también: el técnico ya lo vio en la
/// vista previa o lo confirmó). Los del usuario los cambia el propio usuario (con copia en su carpeta local de
/// AdminOps); los del Escritorio público, este proceso en modo técnico (con copia en los datos de AdminOps), solo si
/// están de verdad en el Escritorio público. Queda en el Historial con su «Deshacer».
#[tauri::command(async)]
pub fn shortcuts_retarget(app: tauri::AppHandle, idx: Vec<usize>, to: String) -> Result<RetargetResult, String> {
    let (r, undo) = match retarget(&idx, &to) {
        Ok((r, undo)) => (Ok(r), undo),
        Err(e) => (Err(e), Vec::new()),
    };
    let backups = if undo.is_empty() { Vec::new() } else { vec![crate::tweaks::journal::Backup::Shortcuts { items: undo }] };
    crate::tweaks::record_undoable(&app, TITLE, backups, &r);
    r
}

/// Lo que resulta de cambiar una tanda: hechos, fallos y cómo deshacer los hechos.
#[derive(Default)]
struct Tally {
    done: usize,
    failed: Vec<String>,
    undo: Vec<ShortcutUndo>,
}

impl Tally {
    /// `list`: (nombre, ruta del .lnk) de cada uno, en el orden en que se mandaron.
    fn add(&mut self, list: &[(String, String)], shared: bool, out: Result<String, String>) {
        match out {
            Ok(o) => {
                let v = outcomes(&o);
                for (k, (name, lnk)) in list.iter().enumerate() {
                    match v.get(k) {
                        Some(r) if r.ok => {
                            self.done += 1;
                            self.undo.push(ShortcutUndo { lnk: lnk.clone(), target: r.t.clone(), workdir: r.w.clone(), shared });
                        }
                        Some(r) => self.failed.push(format!("{name}: {}", display(&r.e))),
                        None => self.failed.push(format!("{name}: sin respuesta")),
                    }
                }
            }
            Err(e) => self.failed.extend(list.iter().map(|(name, _)| format!("{name}: {}", display(&e)))),
        }
    }
}

fn retarget(idx: &[usize], to: &str) -> Result<(RetargetResult, Vec<ShortcutUndo>), String> {
    if !valid_root(to) {
        return Err("Escribe el sitio nuevo como \\\\servidor\\carpeta o como una letra de unidad (Z:).".into());
    }
    let (items, root) = picked(idx)?;
    let to = to.trim().trim_end_matches('\\');
    let stamp = chrono::Local::now().format("%Y%m%d-%H%M%S").to_string();
    let mut t = Tally::default();
    let mut copies = Vec::new();
    let job = |copias: &str, list: &[(String, String, String)]| {
        serde_json::json!({
            "de": root,
            "a": to,
            "copias": copias,
            "fecha": stamp,
            "items": list.iter().map(|(_, lnk, copia)| serde_json::json!({ "lnk": lnk, "copia": copia })).collect::<Vec<_>>(),
        })
        .to_string()
    };
    // Los del usuario: los cambia el usuario, con la copia en su propia carpeta.
    let own: Vec<(String, String, String)> = items.iter().enumerate().filter(|(_, it)| !it.shared).map(|(n, it)| (it.name.clone(), it.lnk.clone(), copy_name(n, &it.name))).collect();
    if !own.is_empty() {
        let before = t.done;
        let out = crate::shellopen::run_script_as_user_with_data(RETARGET_PS, &job("usuario", &own), WAIT);
        t.add(&own.iter().map(|(n, l, _)| (n.clone(), l.clone())).collect::<Vec<_>>(), false, out);
        if t.done > before {
            copies.push(format!(r"los del usuario, en su carpeta %LOCALAPPDATA%\AdminOps\copias-accesos\{stamp}"));
        }
    }
    // Los del Escritorio público: este proceso, solo los que están de verdad allí (lo comprueba él, no el script).
    let shared: Vec<&RawItem> = items.iter().filter(|it| it.shared).collect();
    if !shared.is_empty() {
        if !crate::elevation::is_elevated() {
            t.failed.extend(shared.iter().map(|it| format!("{}: los del Escritorio público se cambian en modo técnico", it.name)));
        } else {
            let mut list = Vec::new();
            for (n, it) in items.iter().enumerate().filter(|(_, it)| it.shared) {
                match checked_shared(&it.lnk) {
                    Ok(p) => list.push((it.name.clone(), p.display().to_string(), copy_name(n, &it.name))),
                    Err(e) => t.failed.push(format!("{}: {e}", it.name)),
                }
            }
            if !list.is_empty() {
                let dir = crate::paths::shared_data_dir_early().unwrap_or_else(std::env::temp_dir).join("copias-accesos").join(&stamp);
                let before = t.done;
                let out = crate::ps::powershell(&format!("{}{RETARGET_PS}", crate::ps::text_var("datos", &job(&dir.display().to_string(), &list))));
                t.add(&list.iter().map(|(n, l, _)| (n.clone(), l.clone())).collect::<Vec<_>>(), true, out);
                if t.done > before {
                    copies.push(format!(r"los del Escritorio público, en los datos de AdminOps (copias-accesos\{stamp})"));
                }
            }
        }
    }
    if t.done == 0 && !t.failed.is_empty() {
        return Err(format!("No se pudo arreglar ninguno. {}", t.failed.join(" · ")));
    }
    Ok((RetargetResult { done: t.done, failed: t.failed, copies }, t.undo))
}

/// «Deshacer» del Historial: deja los accesos como estaban. Los del usuario, como el usuario; los del Escritorio
/// público, este proceso (modo técnico) y solo si siguen de verdad en el Escritorio público.
pub(crate) fn undo_shortcuts(items: &[ShortcutUndo]) -> Result<(), String> {
    let mut t = Tally::default();
    let data = |list: &[&ShortcutUndo], lnks: &[String]| {
        serde_json::to_string(&list.iter().zip(lnks).map(|(u, l)| serde_json::json!({ "lnk": l, "target": u.target, "workdir": u.workdir })).collect::<Vec<_>>()).unwrap_or_else(|_| "[]".into())
    };
    let name = |l: &str| Path::new(l).file_stem().map(|s| s.to_string_lossy().into_owned()).unwrap_or_default();
    let own: Vec<&ShortcutUndo> = items.iter().filter(|u| !u.shared).collect();
    if !own.is_empty() {
        let lnks: Vec<String> = own.iter().map(|u| u.lnk.clone()).collect();
        let out = crate::shellopen::run_script_as_user_with_data(RESTORE_PS, &data(&own, &lnks), WAIT);
        t.add(&lnks.iter().map(|l| (name(l), l.clone())).collect::<Vec<_>>(), false, out);
    }
    let shared: Vec<&ShortcutUndo> = items.iter().filter(|u| u.shared).collect();
    if !shared.is_empty() {
        if !crate::elevation::is_elevated() {
            t.failed.push("los del Escritorio público se deshacen en modo técnico".into());
        } else {
            let mut ok_list = Vec::new();
            let mut lnks = Vec::new();
            for u in shared {
                match checked_shared(&u.lnk) {
                    Ok(p) => {
                        ok_list.push(u);
                        lnks.push(p.display().to_string());
                    }
                    Err(e) => t.failed.push(format!("{}: {e}", name(&u.lnk))),
                }
            }
            if !ok_list.is_empty() {
                let out = crate::ps::powershell(&format!("{}{RESTORE_PS}", crate::ps::text_var("datos", &data(&ok_list, &lnks))));
                t.add(&lnks.iter().map(|l| (name(l), l.clone())).collect::<Vec<_>>(), true, out);
            }
        }
    }
    if t.failed.is_empty() { Ok(()) } else { Err(t.failed.join(" · ")) }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn raiz_de_cada_ruta() {
        assert_eq!(root_of(r"\\srv-viejo\conta\2026\libro.xlsx"), r"\\srv-viejo\conta");
        assert_eq!(root_of(r"\\srv-viejo"), "");
        assert_eq!(root_of(r"z:\escaneos"), "Z:");
        assert_eq!(root_of(r"C:\Program Files\x.exe"), "C:");
        assert_eq!(root_of("notepad.exe"), "");
    }

    #[test]
    fn cambiar_el_principio() {
        assert_eq!(swap_root(r"\\SRV-VIEJO\conta\a.xlsx", r"\\srv-viejo\conta", r"\\srv-nuevo\conta").as_deref(), Some(r"\\srv-nuevo\conta\a.xlsx"));
        assert_eq!(swap_root(r"\\srv-viejo\conta", r"\\srv-viejo\conta", r"Z:\").as_deref(), Some("Z:"));
        assert_eq!(swap_root(r"Z:\escaneos", "Z:", "Y:").as_deref(), Some(r"Y:\escaneos"));
        // \\srv\conta no es el principio de \\srv\contabilidad.
        assert_eq!(swap_root(r"\\srv\contabilidad\a", r"\\srv\conta", r"\\nuevo\conta"), None);
        assert_eq!(swap_root(r"D:\x", "Z:", "Y:"), None);
        assert_eq!(swap_root(r"Z:\x", "Z:", ""), None);
    }

    #[test]
    fn sitios_validos() {
        assert!(valid_root(r"\\srv-nuevo\conta"));
        assert!(valid_root(r"\\srv-nuevo\conta\2026\"));
        assert!(valid_root("Z:"));
        assert!(valid_root(r"Z:\Datos"));
        assert!(!valid_root(r"\\srv-nuevo"));
        assert!(!valid_root("srv-nuevo"));
        assert!(!valid_root(r"Z:\a:b"));
        assert!(!valid_root(r"\\srv\c*"));
        assert!(!valid_root(""));
    }

    /// El proceso elevado solo toca un .lnk que esté directamente en el Escritorio público que lee él mismo.
    #[test]
    fn solo_lnk_del_escritorio_publico() {
        let desk = Path::new(r"C:\Users\Public\Desktop");
        assert_eq!(shared_lnk_path(r"C:\Users\Public\Desktop\Conta.lnk", desk), Some(desk.join("Conta.lnk")));
        assert_eq!(shared_lnk_path(r"c:\users\public\desktop\CONTA.LNK", desk), Some(desk.join("CONTA.LNK")));
        assert_eq!(shared_lnk_path(r"\\?\C:\Users\Public\Desktop\Conta.lnk", desk), Some(desk.join("Conta.lnk")));
        // Otra carpeta (el Inicio de todos los usuarios), una subcarpeta, `..`, otra extensión, un flujo o sin nombre.
        assert_eq!(shared_lnk_path(r"C:\ProgramData\Microsoft\Windows\Start Menu\Programs\StartUp\x.lnk", desk), None);
        assert_eq!(shared_lnk_path(r"C:\Users\Public\Desktop\sub\x.lnk", desk), None);
        assert_eq!(shared_lnk_path(r"C:\Users\Public\Desktop\..\Desktop\x.lnk", desk), None);
        assert_eq!(shared_lnk_path(r"C:\Users\Public\Desktop\..\..\..\ProgramData\x.lnk", desk), None);
        assert_eq!(shared_lnk_path(r"C:\Users\Public\Desktop\x.lnk.bat", desk), None);
        assert_eq!(shared_lnk_path(r"C:\Users\Public\Desktop\x.bat", desk), None);
        assert_eq!(shared_lnk_path(r"C:\Users\Public\Desktop\x.lnk:flujo", desk), None);
        assert_eq!(shared_lnk_path(r"C:\Users\Public\Desktop\.lnk", desk), None);
        assert_eq!(shared_lnk_path(r"C:\Users\Public\Desktop", desk), None);
        assert_eq!(shared_lnk_path("Conta.lnk", desk), None);
        assert_eq!(shared_lnk_path(r"C:\Users\Public\Desktop\Conta.lnk", Path::new("")), None);
    }

    #[test]
    fn sin_enlaces() {
        let dir = std::env::temp_dir().join(format!("adminops-lnk-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let f = dir.join("a.lnk");
        std::fs::write(&f, "x").unwrap();
        assert!(no_link(&dir, true));
        assert!(no_link(&f, false));
        assert!(!no_link(&f, true));
        assert!(!no_link(&dir.join("no.lnk"), false));
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn rotos_solo_si_no_existen_o_no_responden() {
        assert!(is_dead("missing") && is_dead("down"));
        assert!(!is_dead("ok") && !is_dead("denied") && !is_dead("unknown"));
    }

    #[test]
    fn respuestas_de_los_cambios() {
        let v = outcomes(r#"[{"ok":true,"t":"\\\\viejo\\c\\a.xlsx","w":"","e":""},{"ok":false,"t":"","w":"","e":"Acceso denegado"}]"#);
        assert_eq!(v.len(), 2);
        assert!(v[0].ok && v[0].t == r"\\viejo\c\a.xlsx");
        assert!(!v[1].ok);
        assert_eq!(outcomes(r#"{"ok":true,"t":"Z:\\a","w":"Z:\\","e":""}"#).len(), 1);
        assert!(outcomes("basura").is_empty());
        let mut t = Tally::default();
        t.add(&[("A".into(), r"C:\a.lnk".into()), ("B".into(), r"C:\b.lnk".into()), ("C".into(), r"C:\c.lnk".into())], false, Ok(r#"[{"ok":true,"t":"Z:\\x","w":"Z:\\","e":""},{"ok":false,"e":"no"}]"#.into()));
        assert_eq!(t.done, 1);
        assert_eq!(t.undo, vec![ShortcutUndo { lnk: r"C:\a.lnk".into(), target: r"Z:\x".into(), workdir: r"Z:\".into(), shared: false }]);
        assert_eq!(t.failed, vec!["B: no".to_string(), "C: sin respuesta".to_string()]);
    }

    /// La comprobación «shortcuts» existe para la solución guiada (no es «Síntoma desconocido»).
    #[test]
    fn comprobacion_para_la_solucion_guiada() {
        let ok = findings_of(&BrokenScan { scanned: 7, groups: vec![] });
        assert_eq!(ok[0].level, "ok");
        assert!(ok[0].detail.starts_with("Los 7 "));
        let g = BrokenGroup { root: r"\\srv-viejo\conta".into(), items: vec![BrokenItem { idx: 0, name: "a".into(), place: "desktop".into(), shared: false, target: r"\\srv-viejo\conta\a".into(), state: "down".into() }], suggestion: None, suggestion_ok: 0, sample: 1 };
        let bad = findings_of(&BrokenScan { scanned: 7, groups: vec![g] });
        assert_eq!(bad[0].level, "bad");
        assert_eq!(bad[0].title, "1 acceso directo no abre");
        assert!(bad[0].detail.contains(r"\\srv-viejo\conta"));
    }

    #[test]
    fn nombre_de_la_copia() {
        assert_eq!(copy_name(3, r#"Conta: "2026"/a"#), "003-Conta 2026a.lnk");
    }

    fn item(target: &str, state: &str) -> RawItem {
        RawItem { lnk: format!(r"C:\x\{target}.lnk").replace(['\\', ':'], "_"), name: "a".into(), place: "desktop".into(), shared: false, target: target.into(), workdir: String::new(), state: state.into() }
    }

    #[test]
    fn grupos_y_candidatos() {
        let scan = RawScan {
            scanned: 12,
            broken: vec![item(r"\\srv-viejo\conta\a.xlsx", "down"), item(r"\\SRV-VIEJO\conta\b.xlsx", "down"), item(r"Z:\esc", "missing"), item(r"C:\borrado.txt", "missing")],
            roots: vec![r"\\srv-nuevo\rrhh".into(), r"\\srv-nuevo\conta".into()],
            mapped: vec![Mapped { letter: "Y:".into(), remote: r"\\srv-nuevo\escaneos".into() }],
            drives: vec!["C:".into(), "Y:".into()],
        };
        let g = group(&scan);
        assert_eq!(g[0].0, r"\\SRV-VIEJO\CONTA");
        assert_eq!(g[0].1, vec![0, 1]);
        // El archivo borrado de C: (que existe) va al grupo sin arreglo, el último.
        assert_eq!(g.last().unwrap().0, "");
        let c = candidates(r"\\SRV-VIEJO\CONTA", &scan);
        // La misma carpeta en otro servidor, primero.
        assert_eq!(c[0], r"\\srv-nuevo\conta");
        assert!(c.iter().any(|x| x == "Y:"));
        let z = candidates("Z:", &scan);
        assert_eq!(z[0], "Y:");
        assert!(!z.iter().any(|x| x == "Z:"));
    }

    #[test]
    fn json_de_uno_o_de_varios() {
        let one: RawScan = serde_json::from_str(r#"{"scanned":3,"broken":{"lnk":"a","name":"A","where":"desktop","shared":false,"target":"Z:\\x","workdir":"","state":"missing"},"roots":"\\\\s\\c","mapped":null,"drives":["C:"]}"#).unwrap();
        assert_eq!(one.broken.len(), 1);
        assert_eq!(one.broken[0].place, "desktop");
        assert_eq!(one.roots, vec![r"\\s\c".to_string()]);
        assert!(one.mapped.is_empty());
    }

    #[test]
    fn scripts_parse() {
        for s in [SCAN_PS, PROBE_PS, RETARGET_PS, RESTORE_PS] {
            let e = crate::ps::parse_errors(&format!("{TEST_PATH_PS}{s}"));
            assert!(e.is_empty(), "{e}");
        }
    }

    /// La prueba de rutas, de verdad, en este equipo (sin red): un archivo que existe, uno que no, una dirección web y
    /// una ruta WebDAV. `cargo test --lib prueba_de_rutas -- --ignored`.
    #[test]
    #[ignore]
    fn prueba_de_rutas_en_vivo() {
        let dir = std::env::temp_dir();
        let script = format!(
            "{TEST_PATH_PS}@((Test-Ruta '{}'), (Test-Ruta '{}'), (Test-Ruta 'https://x.sharepoint.com/a'), (Test-Ruta '\\\\x.sharepoint.com@SSL\\DavWWWRoot\\a')) -join ','",
            dir.display(),
            dir.join("no-existe-adminops.txt").display()
        );
        assert_eq!(crate::ps::powershell(&script).unwrap().trim(), "ok,missing,unknown,unknown");
    }
}
