//! El antivirus caducó y Defender está apagado: con el Centro de seguridad de Windows (SecurityCenter2,
//! `AntiVirusProduct.productState`) se detecta un antivirus de terceros caducado o desactivado cuando Defender
//! tampoco protege. Se ofrece quitar el caducado (con su desinstalador, el de `programs.rs`) y comprobar que
//! Defender se enciende solo; si no, activarlo.
//!
//! Nunca se desinstala un antivirus vigente: si algún antivirus de terceros está activo (o en pausa), o
//! Defender ya protege, no hay nada que ofrecer, y al quitar se vuelve a comprobar todo antes de tocar nada.

use crate::tweaks::journal::Op;
use crate::tweaks::TweakState;
use serde::{Deserialize, Serialize};
use std::time::{Duration, Instant};
use tauri::State;

/// Lo que da `Get-CimInstance root/SecurityCenter2 AntiVirusProduct` de cada producto.
const AV_SCRIPT: &str = r#"
$av = @(Get-CimInstance -Namespace root/SecurityCenter2 -ClassName AntiVirusProduct -ErrorAction Stop | ForEach-Object { [pscustomobject]@{ name = "$($_.displayName)"; state = [int64]$_.productState; exe = "$($_.pathToSignedProductExe)" } })
ConvertTo-Json -InputObject ([pscustomobject]@{ products = $av }) -Depth 4 -Compress
"#;

#[derive(Deserialize, Clone, Debug, Default)]
#[serde(default)]
struct Raw {
    name: String,
    state: i64,
    exe: String,
}

#[derive(Deserialize, Default)]
#[serde(default)]
struct RawList {
    products: Vec<Raw>,
}

/// Cómo está un producto según su `productState` (lo que decodifica Windows en Seguridad de Windows):
/// el cuarto dígito hexadecimal por la derecha. Ej.: Defender activo y al día = 0x061100.
#[derive(Serialize, Clone, Copy, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum ProductState {
    Off,
    On,
    Snoozed,
    Expired,
}

fn state_of(product_state: i64) -> ProductState {
    match (product_state >> 12) & 0xF {
        1 => ProductState::On,
        2 => ProductState::Snoozed,
        3 => ProductState::Expired,
        _ => ProductState::Off,
    }
}

/// Defender es el que tiene la ruta `windowsdefender://` o el nombre exacto; «Bitdefender» y compañía no.
fn is_defender(name: &str, exe: &str) -> bool {
    if exe.trim().to_lowercase().starts_with("windowsdefender://") {
        return true;
    }
    matches!(name.trim().to_lowercase().as_str(), "windows defender" | "microsoft defender antivirus")
}

/// Un antivirus de terceros que ya no protege.
#[derive(Clone, Debug, PartialEq)]
struct Stale {
    name: String,
    exe: String,
    state: ProductState,
}

/// El resultado de mirar los productos.
#[derive(Clone, Debug, PartialEq)]
struct Verdict {
    stale: Vec<Stale>,
    defender_on: bool,
    /// Algún antivirus de terceros activo o en pausa: nada que quitar.
    third_party_active: bool,
}

impl Verdict {
    /// Hay un problema que ofrecer: nadie protege y hay un antivirus de terceros caducado o apagado.
    fn issue(&self) -> bool {
        !self.defender_on && !self.third_party_active && !self.stale.is_empty()
    }
}

fn judge(products: &[Raw]) -> Verdict {
    let mut stale = Vec::new();
    let mut defender_on = false;
    let mut third_party_active = false;
    for p in products {
        let st = state_of(p.state);
        if is_defender(&p.name, &p.exe) {
            defender_on |= st == ProductState::On;
        } else if matches!(st, ProductState::On | ProductState::Snoozed) {
            third_party_active = true;
        } else {
            stale.push(Stale { name: p.name.clone(), exe: p.exe.clone(), state: st });
        }
    }
    Verdict { stale, defender_on, third_party_active }
}

fn read_products() -> Result<Vec<Raw>, String> {
    let out = crate::pspool::query(AV_SCRIPT, Some(Duration::from_secs(30)), "Antivirus registrados")?;
    serde_json::from_str::<RawList>(out.trim()).map(|l| l.products).map_err(|e| format!("Respuesta inesperada: {e}"))
}

fn verdict() -> Result<Verdict, String> {
    read_products().map(|p| judge(&p))
}

// ---------- A qué programa instalado corresponde ----------

fn squash(s: &str) -> String {
    s.chars().filter(|c| c.is_alphanumeric()).flat_map(char::to_lowercase).collect()
}

/// ¿Es este programa instalado el del antivirus? Por la carpeta de su ejecutable, o por el nombre (uno contiene
/// al otro, o comparten la primera palabra de marca).
fn same_product(av_name: &str, av_exe: &str, prog_name: &str, install_location: &str) -> bool {
    let loc = install_location.trim().trim_end_matches('\\').to_lowercase();
    if loc.len() > 12 && av_exe.to_lowercase().starts_with(&format!("{loc}\\")) {
        return true;
    }
    let (a, b) = (squash(av_name), squash(prog_name));
    if a.len() >= 5 && b.len() >= 5 && (a.contains(&b) || b.contains(&a)) {
        return true;
    }
    let first = |s: &str| s.split_whitespace().next().map(squash).unwrap_or_default();
    let (fa, fb) = (first(av_name), first(prog_name));
    fa.len() >= 4 && fa == fb && !matches!(fa.as_str(), "microsoft" | "windows" | "security" | "antivirus" | "internet")
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct ProgramRef {
    pub id: String,
    pub name: String,
}

/// Los programas instalados que corresponden a un antivirus.
fn programs_of(av: &Stale) -> Vec<ProgramRef> {
    crate::programs::list()
        .iter()
        .filter_map(|p| {
            // `Program` no deja leer su id ni su carpeta desde fuera: se lee su forma serializada.
            let v = serde_json::to_value(p).ok()?;
            let id = v["id"].as_str()?.to_string();
            let name = v["name"].as_str()?.to_string();
            let loc = v["installLocation"].as_str().unwrap_or("");
            let orphan = v["orphan"].as_bool().unwrap_or(false);
            (!orphan && same_product(&av.name, &av.exe, &name, loc)).then_some(ProgramRef { id, name })
        })
        .collect()
}

// ---------- Comandos ----------

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct StaleAv {
    pub name: String,
    pub state: ProductState,
    /// Con qué se desinstala (vacío: hay que buscarlo en Programas).
    pub programs: Vec<ProgramRef>,
}

#[derive(Serialize, Clone, Debug, Default)]
#[serde(rename_all = "camelCase")]
pub struct AvStaleInfo {
    /// Hay un antivirus de terceros caducado o apagado y nadie protege.
    pub issue: bool,
    pub stale: Vec<StaleAv>,
    pub defender_on: bool,
}

fn info_from(v: &Verdict) -> AvStaleInfo {
    if !v.issue() {
        return AvStaleInfo { issue: false, stale: Vec::new(), defender_on: v.defender_on };
    }
    AvStaleInfo {
        issue: true,
        stale: v.stale.iter().map(|s| StaleAv { name: s.name.clone(), state: s.state, programs: programs_of(s) }).collect(),
        defender_on: false,
    }
}

/// ¿Hay un antivirus caducado o apagado con Defender sin proteger? Solo lee.
#[tauri::command(async)]
pub fn av_stale_check() -> Result<AvStaleInfo, String> {
    verdict().map(|v| info_from(&v))
}

/// Para el aviso de Inicio: el texto de lo que pasa, si pasa. Solo lee.
pub fn problem_text() -> Option<String> {
    let v = verdict().ok()?;
    v.issue().then(|| v.stale.iter().map(|s| s.name.as_str()).collect::<Vec<_>>().join(", "))
}

#[derive(Serialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct AvRemoveResult {
    pub removed: bool,
    pub message: String,
    pub reboot: bool,
    /// Defender protege ya (se encendió solo al quitar el otro).
    pub defender_on: bool,
}

/// Quita el antivirus caducado (su desinstalador, con asistente) y mira si Defender se enciende solo.
#[tauri::command(async)]
pub fn av_remove_stale(app: tauri::AppHandle, program_id: String, tweaks: State<'_, TweakState>) -> Result<AvRemoveResult, String> {
    // Se vuelve a comprobar todo: nunca se quita un antivirus vigente ni un programa que no sea el del aviso.
    let v = verdict()?;
    if !v.issue() {
        return Err("Ya no hay un antivirus caducado con Defender apagado: no se quita nada.".into());
    }
    let allowed = v.stale.iter().flat_map(programs_of).any(|p| p.id == program_id);
    if !allowed {
        return Err("Ese programa no es el antivirus caducado del aviso.".into());
    }
    let r = crate::programs::uninstall_program(app, program_id, false, tweaks)?;
    let r = serde_json::to_value(&r).map_err(|e| e.to_string())?;
    let removed = r["removed"].as_bool().unwrap_or(false);
    let message = r["message"].as_str().unwrap_or("").to_string();
    let reboot = r["reboot"].as_bool().unwrap_or(false);
    // Windows tarda unos segundos en dar de baja al antivirus y encender Defender.
    let mut defender_on = false;
    if removed {
        let start = Instant::now();
        while start.elapsed() < Duration::from_secs(60) {
            if verdict().map(|v| v.defender_on).unwrap_or(false) {
                defender_on = true;
                break;
            }
            std::thread::sleep(Duration::from_secs(4));
        }
    }
    Ok(AvRemoveResult { removed, message, reboot, defender_on })
}

const ENABLE_SCRIPT: &str = r#"
$notes = @()
try { Set-MpPreference -DisableRealtimeMonitoring $false -ErrorAction Stop } catch { $notes += 'Set-MpPreference: ' + $_.Exception.Message }
try {
  $svc = Get-Service -Name WinDefend -ErrorAction Stop
  if ($svc.StartType -eq 'Disabled') { & sc.exe config WinDefend start= auto | Out-Null }
  if ($svc.Status -ne 'Running') { & sc.exe start WinDefend | Out-Null }
} catch { $notes += 'Servicio WinDefend: ' + $_.Exception.Message }
$pol = $null
try { $pol = (Get-ItemProperty -LiteralPath 'HKLM:\SOFTWARE\Policies\Microsoft\Windows Defender' -Name DisableAntiSpyware -ErrorAction Stop).DisableAntiSpyware } catch {}
ConvertTo-Json -InputObject ([pscustomobject]@{ notes = $notes; policy = ($pol -eq 1) }) -Compress
"#;

#[derive(Deserialize, Default)]
#[serde(default)]
struct EnableOut {
    notes: Vec<String>,
    policy: bool,
}

/// Enciende Defender (protección en tiempo real y servicio). Pide administrador (Modo técnico).
#[tauri::command(async)]
pub fn av_enable_defender(tweaks: State<'_, TweakState>) -> Result<String, String> {
    if !crate::elevation::is_elevated() {
        return Err("Para activar Defender hay que pasar a Modo técnico.".into());
    }
    let v = verdict()?;
    if v.third_party_active {
        return Err("Hay otro antivirus activo: Defender se queda en segundo plano y no se toca.".into());
    }
    let result = crate::pspool::query(ENABLE_SCRIPT, Some(Duration::from_secs(60)), "Activar Defender")
        .and_then(|o| serde_json::from_str::<EnableOut>(o.trim()).map_err(|e| format!("Respuesta inesperada: {e}")));
    // Windows tarda un momento en reflejarlo.
    let on = result.is_ok() && {
        let start = Instant::now();
        loop {
            if verdict().map(|v| v.defender_on).unwrap_or(false) {
                break true;
            }
            if start.elapsed() > Duration::from_secs(20) {
                break false;
            }
            std::thread::sleep(Duration::from_secs(2));
        }
    };
    let outcome: Result<String, String> = match result {
        Err(e) => Err(e),
        Ok(_) if on => Ok("Defender está activado y protege el equipo.".into()),
        Ok(o) if o.policy => Err("Una directiva del equipo mantiene Defender apagado (DisableAntiSpyware). Hay que quitarla desde las directivas de grupo o el registro.".into()),
        Ok(o) => Err(format!("Defender no se encendió. {}", o.notes.join(" · ")).trim().to_string()),
    };
    tweaks.record(Op::Run, "Activar Microsoft Defender", &outcome);
    outcome
}

#[cfg(test)]
mod tests {
    use super::*;

    fn raw(name: &str, state: i64) -> Raw {
        Raw { name: name.into(), state, exe: String::new() }
    }

    #[test]
    fn decodes_product_state() {
        assert_eq!(state_of(397_568), ProductState::On); // 0x061100: Defender activo y al día
        assert_eq!(state_of(393_472), ProductState::Off); // 0x060100: Defender apagado
        assert_eq!(state_of(266_240), ProductState::On); // 0x041000
        assert_eq!(state_of(262_144), ProductState::Off); // 0x040000
        assert_eq!(state_of(0x062000), ProductState::Snoozed);
        assert_eq!(state_of(0x063000), ProductState::Expired);
    }

    #[test]
    fn expired_third_party_with_defender_off_is_an_issue() {
        let v = judge(&[raw("Windows Defender", 0x060100), raw("Avast Antivirus", 0x063000)]);
        assert!(v.issue());
        assert_eq!(v.stale.len(), 1);
        assert_eq!(v.stale[0].name, "Avast Antivirus");
        assert_eq!(v.stale[0].state, ProductState::Expired);
    }

    #[test]
    fn never_flags_an_active_third_party() {
        // Defender apagado porque otro antivirus vigente protege: es lo normal.
        assert!(!judge(&[raw("Windows Defender", 0x060100), raw("Kaspersky", 0x041000)]).issue());
        // Uno caducado y otro activo: nada que quitar.
        assert!(!judge(&[raw("Windows Defender", 0x060100), raw("Avast", 0x063000), raw("ESET", 0x051000)]).issue());
        // En pausa cuenta como vigente.
        assert!(!judge(&[raw("Windows Defender", 0x060100), raw("Norton", 0x062000)]).issue());
    }

    #[test]
    fn bitdefender_no_es_defender() {
        // Bitdefender caducado + Defender apagado: hay que avisar.
        let v = judge(&[raw("Windows Defender", 0x060100), raw("Bitdefender Antivirus Free", 0x063000)]);
        assert!(v.issue());
        assert_eq!(v.stale[0].name, "Bitdefender Antivirus Free");
        // Bitdefender activo: no es Defender, y es un tercero vigente.
        let v = judge(&[raw("Bitdefender Antivirus Free", 0x061000)]);
        assert!(!v.defender_on);
        assert!(v.third_party_active);
        // Defender se reconoce por su ruta aunque el nombre salga localizado.
        let d = Raw { name: "Seguridad de Windows".into(), state: 0x061100, exe: "windowsdefender://".into() };
        assert!(judge(&[d]).defender_on);
        assert!(is_defender("Microsoft Defender Antivirus", ""));
    }

    #[test]
    fn defender_on_means_no_issue() {
        assert!(!judge(&[raw("Windows Defender", 0x061100), raw("Avast", 0x063000)]).issue());
        assert!(!judge(&[raw("Windows Defender", 0x061100)]).issue());
        assert!(!judge(&[]).issue());
    }

    #[test]
    fn defender_alone_off_is_not_a_third_party_issue() {
        // Sin antivirus de terceros no hay nada que desinstalar: eso lo cubre la auditoría de seguridad.
        assert!(!judge(&[raw("Windows Defender", 0x060100)]).issue());
    }

    #[test]
    fn matches_installed_program() {
        assert!(same_product("Avast Antivirus", "", "Avast Free Antivirus", ""));
        assert!(same_product("McAfee Antivirus", "", "McAfee LiveSafe", ""));
        assert!(same_product("ESET Security", r"C:\Program Files\ESET\ESET Security\ecmd.exe", "Programa raro", r"C:\Program Files\ESET\ESET Security"));
        assert!(!same_product("Avast Antivirus", "", "Mozilla Firefox", ""));
        assert!(!same_product("Windows Antivirus X", "", "Windows Terminal", ""));
        assert!(!same_product("Norton", "", "Notepad++", ""));
    }

    #[test]
    fn scripts_parse() {
        for s in [AV_SCRIPT, ENABLE_SCRIPT] {
            let e = crate::ps::parse_errors(s);
            assert!(e.is_empty(), "{e}");
        }
    }
}
