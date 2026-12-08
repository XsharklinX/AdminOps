//! «Dejar este equipo listo» para que el técnico lo administre desde otro equipo de la oficina (Equipos de la red),
//! sin instalar nada más: administración remota de Windows (WinRM), su regla del cortafuegos solo para redes
//! privadas o de dominio, y Escritorio remoto. Antes de tocar nada se guarda cómo estaba, para «Volver a como estaba».
//!
//! Se hace una vez por equipo, con administrador. La foto de «cómo estaba» vive en ProgramData (es del equipo, no de
//! quien lo hizo) y no se pisa al repetir: volver atrás siempre lleva al estado de antes de la PRIMERA vez.

use crate::tweaks::journal::Op;
use crate::tweaks::TweakState;
use serde::Serialize;
use std::time::Duration;
use tauri::State;

#[derive(Serialize, Default, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct ReadyStatus {
    /// El servicio de administración remota está en marcha y escucha.
    pub winrm: bool,
    /// El cortafuegos deja entrar a la administración remota desde redes privadas o de dominio.
    pub firewall: bool,
    /// El Escritorio remoto está activado.
    pub rdp: bool,
    /// Windows Home no puede recibir Escritorio remoto.
    pub rdp_supported: bool,
    /// La red a la que está conectado está marcada como pública: Windows no deja entrar aunque todo esté activado.
    pub public_network: bool,
    /// Hay una foto de cómo estaba: se puede volver atrás.
    pub can_revert: bool,
}

fn state_file() -> Option<std::path::PathBuf> {
    std::env::var_os("ProgramData").map(|p| std::path::PathBuf::from(p).join("AdminOps").join("equipo-listo.json"))
}

/// Cómo está ahora, en JSON. No necesita administrador (lee el registro y el cortafuegos).
const SNAPSHOT: &str = r#"
$ErrorActionPreference = 'SilentlyContinue'
$svc = Get-CimInstance Win32_Service -Filter "Name='WinRM'"
$sys = 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Policies\System'
$ts = 'HKLM:\SYSTEM\CurrentControlSet\Control\Terminal Server'
$fw = { param($r) [pscustomobject]@{ name = "$($r.Name)"; enabled = ("$($r.Enabled)" -eq 'True'); profile = "$($r.Profile)"; remote = @(($r | Get-NetFirewallAddressFilter).RemoteAddress | ForEach-Object { "$_" }) } }
[pscustomobject]@{
  startType = "$($svc.StartMode)"
  running = ("$($svc.State)" -eq 'Running')
  listener = [bool]@(Get-ChildItem 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\WSMAN\Listener').Count
  token = (Get-ItemProperty $sys -Name LocalAccountTokenFilterPolicy).LocalAccountTokenFilterPolicy
  rules = @(Get-NetFirewallRule -Name 'WINRM-HTTP-In-TCP*' | ForEach-Object { & $fw $_ })
  rdpDeny = (Get-ItemProperty $ts -Name fDenyTSConnections).fDenyTSConnections
  rdpRules = @(Get-NetFirewallRule -Group '@FirewallAPI.dll,-28752' | ForEach-Object { [pscustomobject]@{ name = "$($_.Name)"; enabled = ("$($_.Enabled)" -eq 'True') } })
  public = [bool]@(Get-NetConnectionProfile | Where-Object { "$($_.NetworkCategory)" -eq 'Public' }).Count
} | ConvertTo-Json -Depth 5 -Compress
"#;

/// Activa lo necesario. `Enable-PSRemoting` es el camino de Windows (servicio, escucha, reglas y permiso para cuentas
/// locales); después se cierra la regla de redes públicas y, sin dominio, se limita la privada a la red local.
const APPLY: &str = r#"
$ErrorActionPreference = 'Stop'
Enable-PSRemoting -Force -SkipNetworkProfileCheck | Out-Null
Get-NetFirewallRule -Name 'WINRM-HTTP-In-TCP*' -ErrorAction SilentlyContinue | ForEach-Object {
  if ("$($_.Profile)" -match 'Public' -and "$($_.Profile)" -notmatch 'Private|Domain') { $_ | Disable-NetFirewallRule }
  else { $_ | Enable-NetFirewallRule }
}
if (-not (Get-CimInstance Win32_ComputerSystem).PartOfDomain) {
  Get-NetFirewallRule -Name 'WINRM-HTTP-In-TCP' -ErrorAction SilentlyContinue | Set-NetFirewallRule -RemoteAddress LocalSubnet
}
if ($rdp) {
  $ts = 'HKLM:\SYSTEM\CurrentControlSet\Control\Terminal Server'
  Set-ItemProperty -Path $ts -Name fDenyTSConnections -Value 0 -Type DWord
  Set-ItemProperty -Path "$ts\WinStations\RDP-Tcp" -Name UserAuthentication -Value 1 -Type DWord
  Enable-NetFirewallRule -Group '@FirewallAPI.dll,-28752' -ErrorAction SilentlyContinue
}
'ok'
"#;

/// Devuelve cada cosa a como decía la foto (`$before`, en JSON).
const REVERT: &str = r#"
$ErrorActionPreference = 'Stop'
$b = $before | ConvertFrom-Json
$sys = 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Policies\System'
if ($null -eq $b.token) { Remove-ItemProperty -Path $sys -Name LocalAccountTokenFilterPolicy -ErrorAction SilentlyContinue }
else { Set-ItemProperty -Path $sys -Name LocalAccountTokenFilterPolicy -Value ([int]$b.token) -Type DWord }
foreach ($r in @($b.rules)) {
  $addr = @($r.remote | Where-Object { $_ }); if (-not $addr.Count) { $addr = @('Any') }
  Set-NetFirewallRule -Name $r.name -Enabled $(if ($r.enabled) { 'True' } else { 'False' }) -RemoteAddress $addr -ErrorAction SilentlyContinue
}
if (-not $b.listener) { Remove-Item -Path 'WSMan:\localhost\Listener\*' -Recurse -Force -ErrorAction SilentlyContinue }
$type = switch ("$($b.startType)") { 'Auto' { 'Automatic' } 'Disabled' { 'Disabled' } default { 'Manual' } }
if (-not $b.running) { Stop-Service WinRM -Force -ErrorAction SilentlyContinue }
Set-Service WinRM -StartupType $type
if ($null -ne $b.rdpDeny) { Set-ItemProperty -Path 'HKLM:\SYSTEM\CurrentControlSet\Control\Terminal Server' -Name fDenyTSConnections -Value ([int]$b.rdpDeny) -Type DWord }
foreach ($r in @($b.rdpRules)) { Set-NetFirewallRule -Name $r.name -Enabled $(if ($r.enabled) { 'True' } else { 'False' }) -ErrorAction SilentlyContinue }
'ok'
"#;

fn snapshot() -> Result<serde_json::Value, String> {
    let out = crate::ps::powershell_opts(SNAPSHOT, crate::ps::Opts { timeout: Some(Duration::from_secs(60)), task: None })?;
    serde_json::from_str(out.trim()).map_err(|e| format!("Respuesta inesperada de Windows: {e}"))
}

/// De la foto al estado que se enseña.
pub fn status_from(v: &serde_json::Value, rdp_supported: bool, can_revert: bool) -> ReadyStatus {
    let b = |k: &str| v.get(k).and_then(|x| x.as_bool()).unwrap_or(false);
    // Vale una regla encendida que cubra redes privadas o de dominio («Any» las cubre todas).
    let firewall = v.get("rules").and_then(|r| r.as_array()).is_some_and(|rules| {
        rules.iter().any(|r| {
            let profile = r.get("profile").and_then(|p| p.as_str()).unwrap_or("");
            r.get("enabled").and_then(|e| e.as_bool()).unwrap_or(false) && (profile.contains("Private") || profile.contains("Domain") || profile.contains("Any"))
        })
    });
    ReadyStatus {
        winrm: b("running") && b("listener"),
        firewall,
        rdp: v.get("rdpDeny").and_then(|x| x.as_i64()) == Some(0),
        rdp_supported,
        public_network: b("public"),
        can_revert,
    }
}

fn read() -> Result<ReadyStatus, String> {
    Ok(status_from(&snapshot()?, crate::vault::vault_support().bitlocker, state_file().is_some_and(|f| f.exists())))
}

#[tauri::command(async)]
pub fn remote_ready_status() -> Result<ReadyStatus, String> {
    read()
}

fn elevated() -> Result<(), String> {
    if crate::elevation::is_elevated() {
        Ok(())
    } else {
        Err("Hace falta modo técnico (administrador) para esto.".into())
    }
}

/// Deja este equipo listo para administrarlo a distancia desde la red de la oficina.
#[tauri::command(async)]
pub fn remote_ready_apply(tweaks: State<'_, TweakState>) -> Result<ReadyStatus, String> {
    elevated()?;
    let file = state_file().ok_or("No se encuentra la carpeta de datos de programas (ProgramData).")?;
    // La foto solo se hace la primera vez: repetir no puede pisar el «antes» de verdad. Sin foto no se toca nada.
    if !file.exists() {
        let before = snapshot()?;
        if let Some(dir) = file.parent() {
            std::fs::create_dir_all(dir).map_err(|e| format!("No se pudo guardar cómo estaba el equipo: {e}"))?;
        }
        std::fs::write(&file, serde_json::to_vec(&before).map_err(|e| e.to_string())?).map_err(|e| format!("No se pudo guardar cómo estaba el equipo: {e}"))?;
    }
    let script = format!("$rdp = ${}\n{APPLY}", crate::vault::vault_support().bitlocker);
    let r = crate::ps::powershell_opts(&script, crate::ps::Opts { timeout: Some(Duration::from_secs(180)), task: None }).map(|_| ()).map_err(|e| crate::ps::clean_error(&e));
    tweaks.record(Op::Run, "Dejar este equipo listo para administrarlo a distancia", &r);
    r?;
    read()
}

/// Devuelve la administración remota, el cortafuegos y el Escritorio remoto a como estaban antes de «Dejar listo».
#[tauri::command(async)]
pub fn remote_ready_revert(tweaks: State<'_, TweakState>) -> Result<ReadyStatus, String> {
    elevated()?;
    let file = state_file().filter(|f| f.exists()).ok_or("No hay nada que deshacer: este equipo no se preparó desde AdminOps.")?;
    let before = std::fs::read_to_string(&file).map_err(|e| format!("No se pudo leer cómo estaba el equipo: {e}"))?;
    // Solo se acepta lo que AdminOps guardó: un objeto JSON.
    if !serde_json::from_str::<serde_json::Value>(&before).is_ok_and(|v| v.is_object()) {
        return Err("La copia de cómo estaba el equipo está dañada: no se cambia nada.".into());
    }
    let script = format!("{}{REVERT}", crate::ps::text_var("before", &before));
    let r = crate::ps::powershell_opts(&script, crate::ps::Opts { timeout: Some(Duration::from_secs(180)), task: None }).map(|_| ()).map_err(|e| crate::ps::clean_error(&e));
    tweaks.record(Op::Run, "Administración remota: volver a como estaba", &r);
    r?;
    let _ = std::fs::remove_file(&file);
    read()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn lee_un_equipo_sin_preparar() {
        let v = serde_json::json!({ "startType": "Manual", "running": false, "listener": false, "token": null, "rules": [{ "name": "WINRM-HTTP-In-TCP", "enabled": false, "profile": "Domain, Private", "remote": ["Any"] }], "rdpDeny": 1, "rdpRules": [], "public": false });
        let s = status_from(&v, true, false);
        assert!(!s.winrm && !s.firewall && !s.rdp && !s.can_revert && !s.public_network);
    }

    #[test]
    fn lee_un_equipo_listo() {
        let v = serde_json::json!({ "startType": "Auto", "running": true, "listener": true, "token": 1, "rules": [{ "name": "WINRM-HTTP-In-TCP", "enabled": true, "profile": "Domain, Private", "remote": ["LocalSubnet"] }, { "name": "WINRM-HTTP-In-TCP-PUBLIC", "enabled": false, "profile": "Public", "remote": ["LocalSubnet"] }], "rdpDeny": 0, "rdpRules": [], "public": true });
        let s = status_from(&v, true, true);
        assert!(s.winrm && s.firewall && s.rdp && s.can_revert && s.public_network);
    }

    #[test]
    fn solo_la_regla_de_redes_publicas_no_cuenta() {
        let v = serde_json::json!({ "running": true, "listener": true, "rules": [{ "name": "WINRM-HTTP-In-TCP-PUBLIC", "enabled": true, "profile": "Public", "remote": [] }] });
        assert!(!status_from(&v, false, false).firewall);
    }

    /// Los tres guiones son PowerShell válido (un error de sintaxis solo se vería en el equipo del cliente).
    #[test]
    #[cfg(windows)]
    fn los_guiones_son_powershell_valido() {
        for (name, script) in [("foto", SNAPSHOT), ("activar", APPLY), ("volver", REVERT)] {
            let check = format!("{}$e = $null; [void][System.Management.Automation.Language.Parser]::ParseInput($code, [ref]$null, [ref]$e); @($e).Count", crate::ps::text_var("code", script));
            assert_eq!(crate::ps::powershell(&check).unwrap().trim(), "0", "{name}");
        }
    }

    /// La foto se lee de verdad en este equipo (no cambia nada).
    #[test]
    #[cfg(windows)]
    fn la_foto_se_lee_en_este_equipo() {
        let v = snapshot().unwrap();
        assert!(v.get("startType").is_some() && v.get("rules").is_some_and(|r| r.is_array()));
    }
}
