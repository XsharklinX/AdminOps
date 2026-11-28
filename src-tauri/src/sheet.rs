//! Ficha del equipo para el inventario de la empresa: modelo, número de serie,
//! hardware, Windows y licencia, red, usuario y enlace a la garantía del
//! fabricante. Rápida (una consulta), sin pasar por el diagnóstico completo.

use serde::{Deserialize, Serialize};
use std::time::Duration;

#[derive(Serialize, Deserialize, Clone, Debug, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct Sheet {
    pub host: String,
    pub user: String,
    pub domain: String,
    pub part_of_domain: bool,
    pub manufacturer: String,
    pub model: String,
    pub serial: String,
    /// Portátil | Sobremesa | Todo en uno | Mini PC | Servidor | Virtual
    pub chassis: String,
    pub cpu: String,
    pub cores: u32,
    pub ram_gb: f64,
    pub disks: String,
    pub gpu: String,
    pub os: String,
    pub os_version: String,
    pub installed: String,
    /// Activado | Sin activar | Desconocido
    pub license: String,
    pub bios: String,
    pub tpm: Option<bool>,
    pub secure_boot: Option<bool>,
    pub ip: String,
    pub mac: String,
    pub warranty_url: Option<String>,
}

const SCRIPT: &str = r#"
$cs = Get-CimInstance Win32_ComputerSystem -ErrorAction SilentlyContinue
$os = Get-CimInstance Win32_OperatingSystem -ErrorAction SilentlyContinue
$bios = Get-CimInstance Win32_BIOS -ErrorAction SilentlyContinue
$cpu = Get-CimInstance Win32_Processor -ErrorAction SilentlyContinue | Select-Object -First 1
$enc = Get-CimInstance Win32_SystemEnclosure -ErrorAction SilentlyContinue | Select-Object -First 1
$v = Get-ItemProperty 'HKLM:\SOFTWARE\Microsoft\Windows NT\CurrentVersion' -ErrorAction SilentlyContinue
$disks = @(Get-PhysicalDisk -ErrorAction SilentlyContinue | Sort-Object DeviceId | ForEach-Object { $t = if ("$($_.MediaType)" -eq 'SSD') { if ("$($_.BusType)" -eq 'NVMe') { 'SSD NVMe' } else { 'SSD' } } elseif ("$($_.MediaType)" -eq 'HDD') { 'HDD' } else { 'Disco' }; "$t $([math]::Round($_.Size / 1GB)) GB" }) -join ' + '
$lic = $null
try { $lic = Get-CimInstance SoftwareLicensingProduct -Filter "ApplicationID='55c92734-d682-4d71-983e-d6ec3f16059f' and PartialProductKey is not null" -ErrorAction Stop | Select-Object -First 1 } catch { }
$tpm = $null; try { $t = Get-CimInstance -Namespace 'root\cimv2\Security\MicrosoftTpm' -ClassName Win32_Tpm -ErrorAction Stop; $tpm = [bool]$t.IsEnabled_InitialValue } catch { }
$sb = $null; try { $sb = [bool](Confirm-SecureBootUEFI -ErrorAction Stop) } catch { }
$ipc = Get-NetIPConfiguration -ErrorAction SilentlyContinue | Where-Object { $_.IPv4DefaultGateway -and $_.NetAdapter.Status -eq 'Up' } | Select-Object -First 1
[pscustomobject]@{
  host = "$env:COMPUTERNAME"; user = "$($cs.UserName)"; domain = "$($cs.Domain)"; partOfDomain = [bool]$cs.PartOfDomain
  manufacturer = "$($cs.Manufacturer)".Trim(); model = "$($cs.Model)".Trim(); serial = "$($bios.SerialNumber)".Trim()
  chassis = "$(@($enc.ChassisTypes)[0])"; cpu = "$($cpu.Name)".Trim(); cores = [int]$cpu.NumberOfCores
  ramGb = [math]::Round($cs.TotalPhysicalMemory / 1GB, 1); disks = $disks
  gpu = (@(Get-CimInstance Win32_VideoController -ErrorAction SilentlyContinue | ForEach-Object { "$($_.Name)" }) -join ', ')
  os = "$($os.Caption)".Trim(); osVersion = "$($v.DisplayVersion) (compilación $($v.CurrentBuild).$($v.UBR))"
  installed = if ($os.InstallDate) { $os.InstallDate.ToString('yyyy-MM-dd') } else { '' }
  license = if (-not $lic) { 'Desconocido' } elseif ([int]$lic.LicenseStatus -eq 1) { 'Activado' } else { 'Sin activar' }
  bios = "$($bios.SMBIOSBIOSVersion) · $(if ($bios.ReleaseDate) { $bios.ReleaseDate.ToString('yyyy-MM-dd') })"
  tpm = $tpm; secureBoot = $sb
  ip = if ($ipc) { "$(@($ipc.IPv4Address)[0].IPAddress)" } else { '' }; mac = if ($ipc) { "$($ipc.NetAdapter.MacAddress)" } else { '' }
} | ConvertTo-Json -Compress
"#;

fn chassis(code: &str, model: &str) -> String {
    let m = model.to_lowercase();
    if m.contains("virtual") || m.contains("vmware") || m.contains("kvm") {
        return "Virtual".into();
    }
    match code.parse::<u32>().unwrap_or(0) {
        8..=10 | 14 | 30..=32 => "Portátil",
        3..=7 | 15 | 16 => "Sobremesa",
        13 => "Todo en uno",
        35 | 36 => "Mini PC",
        17 | 23 | 28 => "Servidor",
        _ => "Equipo",
    }
    .into()
}

/// Número de serie de relleno (placas base genéricas o montadas por piezas).
pub fn generic_serial(serial: &str) -> bool {
    let s: String = serial.chars().filter(|c| c.is_ascii_alphanumeric()).collect::<String>().to_lowercase();
    s.len() < 4 || ["tobefilled", "defaultstring", "systemserialnumber", "0123456789", "none", "notapplicable", "chassisserial"].iter().any(|g| s.contains(g)) || s.chars().all(|c| c == '0')
}

/// Página de garantía del fabricante (con el número de serie cuando la web lo admite).
pub fn warranty_url(manufacturer: &str, serial: &str) -> Option<String> {
    let m = manufacturer.to_lowercase();
    let s: String = serial.chars().filter(|c| c.is_ascii_alphanumeric()).collect();
    if generic_serial(serial) {
        return None;
    }
    Some(if m.contains("dell") {
        format!("https://www.dell.com/support/home/es-es/product-support/servicetag/{s}/overview")
    } else if m.contains("lenovo") {
        format!("https://pcsupport.lenovo.com/es/es/products/{s}/warranty")
    } else if m.contains("hp") || m.contains("hewlett") {
        "https://support.hp.com/es-es/check-warranty".into()
    } else if m.contains("asus") {
        "https://www.asus.com/es/support/warranty-status-inquiry/".into()
    } else if m.contains("acer") {
        format!("https://www.acer.com/es-es/support/product-support/{s}")
    } else if m.contains("microsoft") {
        "https://mybusinessservice.surface.com/".into()
    } else {
        return None;
    })
}

/// Lee la ficha del equipo ahora mismo (tarda unos segundos).
pub fn read_sheet() -> Result<Sheet, String> {
    let out = crate::pspool::query(SCRIPT, Some(Duration::from_secs(60)), "Ficha del equipo")?;
    let mut s: Sheet = serde_json::from_str(out.trim()).map_err(|e| format!("Respuesta inesperada: {e}"))?;
    s.chassis = chassis(&s.chassis, &s.model);
    s.warranty_url = warranty_url(&s.manufacturer, &s.serial);
    if generic_serial(&s.serial) {
        s.serial = "No disponible (el fabricante no lo grabó)".into();
    }
    s.mac = s.mac.replace('-', ":");
    Ok(s)
}

// ---------- Caché: la ficha al instante ----------

/// Lo guardado en disco: la ficha, cuándo se leyó y de qué equipo y de qué arranque de Windows era.
#[derive(Serialize, Deserialize, Clone, Debug, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct SheetCache {
    pub sheet: Sheet,
    /// Segundos epoch de la lectura.
    pub at: u64,
    pub host: String,
    /// Segundos epoch del arranque de Windows al leerla.
    pub boot: u64,
}

/// Lo que recibe la pantalla: la última ficha y cuándo se leyó.
#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct CachedSheet {
    pub sheet: Sheet,
    pub at: u64,
    /// Lo fijo (modelo, serie, procesador, memoria, Windows…) se descartó porque el equipo cambió de nombre o Windows arrancó de nuevo.
    pub fixed_dropped: bool,
}

/// Un arranque «distinto» si difiere más de esto (la hora de arranque calculada baila un poco).
const BOOT_TOLERANCE_SECS: u64 = 120;

fn cache_file(app: &tauri::AppHandle) -> std::path::PathBuf {
    crate::paths::machine_data_dir(app).join("ficha-equipo.json")
}

fn now_secs() -> u64 {
    std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0)
}

/// Deja vacío lo que no cambia mientras el equipo es el mismo y no se reinicia.
fn clear_fixed(s: &mut Sheet) {
    s.manufacturer.clear();
    s.model.clear();
    s.serial.clear();
    s.chassis.clear();
    s.cpu.clear();
    s.cores = 0;
    s.ram_gb = 0.0;
    s.os.clear();
    s.os_version.clear();
    s.installed.clear();
    s.bios.clear();
    s.warranty_url = None;
}

/// Lo guardado visto desde el equipo y el arranque de ahora: lo fijo se descarta si cambió el nombre o Windows arrancó de nuevo;
/// lo demás se enseña tal cual, con la hora en que se leyó.
pub fn view_cache(cache: SheetCache, host: &str, boot: u64) -> CachedSheet {
    let renamed = !cache.host.eq_ignore_ascii_case(host);
    let rebooted = cache.boot.abs_diff(boot) > BOOT_TOLERANCE_SECS;
    let mut sheet = cache.sheet;
    let fixed_dropped = renamed || rebooted;
    if fixed_dropped {
        clear_fixed(&mut sheet);
    }
    if renamed {
        sheet.host = host.to_string();
    }
    CachedSheet { sheet, at: cache.at, fixed_dropped }
}

fn this_host() -> String {
    std::env::var("COMPUTERNAME").unwrap_or_default()
}

fn save_cache(app: &tauri::AppHandle, sheet: &Sheet) {
    let cache = SheetCache { sheet: sheet.clone(), at: now_secs(), host: this_host(), boot: sysinfo::System::boot_time() };
    // Sin caché no pasa nada: la próxima vez se lee entera.
    let _ = crate::paths::write_json(&cache_file(app), &cache);
}

/// La ficha leída ahora (y guardada para la próxima vez).
#[tauri::command(async)]
pub fn machine_sheet(app: tauri::AppHandle) -> Result<Sheet, String> {
    let s = read_sheet()?;
    save_cache(&app, &s);
    Ok(s)
}

/// La última ficha guardada, al instante; `None` si nunca se leyó.
#[tauri::command(async)]
pub fn machine_sheet_cached(app: tauri::AppHandle) -> Option<CachedSheet> {
    let cache: SheetCache = crate::paths::read_json(&cache_file(&app));
    if cache.at == 0 || cache.host.is_empty() {
        return None;
    }
    Some(view_cache(cache, &this_host(), sysinfo::System::boot_time()))
}

/// Abre la web de garantía (solo las de fabricantes conocidos).
#[tauri::command]
pub fn open_warranty(url: String) -> Result<(), String> {
    const ALLOWED: &[&str] = &[
        "https://www.dell.com/",
        "https://pcsupport.lenovo.com/",
        "https://support.hp.com/",
        "https://www.asus.com/",
        "https://www.acer.com/",
        "https://mybusinessservice.surface.com/",
    ];
    if !ALLOWED.iter().any(|a| url.starts_with(a)) || url.contains(['"', ' ', '\n']) {
        return Err("Dirección no permitida.".into());
    }
    crate::shellopen::open(&url)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn script_parses() {
        let e = crate::ps::parse_errors(SCRIPT);
        assert!(e.is_empty(), "{e}");
    }

    #[test]
    fn warranty_links() {
        assert!(warranty_url("Dell Inc.", "ABC1234").unwrap().contains("ABC1234"));
        assert!(warranty_url("LENOVO", "PF12AB34").unwrap().contains("PF12AB34"));
        assert!(warranty_url("Dell Inc.", "To be filled by O.E.M.").is_none());
        assert!(warranty_url("Genérico", "XYZ12345").is_none());
        assert!(generic_serial("Default string"));
        assert!(generic_serial("00000000"));
        assert!(!generic_serial("PF12AB34"));
        assert!(open_warranty("https://evil.com/x".into()).is_err());
    }

    fn cached(host: &str, boot: u64) -> SheetCache {
        SheetCache {
            sheet: Sheet { host: host.into(), manufacturer: "Dell".into(), model: "OptiPlex".into(), serial: "ABC1234".into(), cpu: "i5".into(), cores: 4, ram_gb: 16.0, os: "Windows 11".into(), ip: "10.0.0.5".into(), user: "ana".into(), ..Default::default() },
            at: 1000,
            host: host.into(),
            boot,
        }
    }

    #[test]
    fn cache_keeps_everything_on_the_same_machine_and_boot() {
        let v = view_cache(cached("EQ-01", 5000), "eq-01", 5030);
        assert!(!v.fixed_dropped);
        assert_eq!(v.sheet.serial, "ABC1234");
        assert_eq!(v.sheet.ram_gb, 16.0);
        assert_eq!(v.at, 1000);
    }

    #[test]
    fn cache_drops_the_fixed_part_after_a_reboot_but_keeps_the_rest() {
        let v = view_cache(cached("EQ-01", 5000), "EQ-01", 90_000);
        assert!(v.fixed_dropped);
        assert!(v.sheet.serial.is_empty() && v.sheet.model.is_empty() && v.sheet.cpu.is_empty() && v.sheet.cores == 0 && v.sheet.ram_gb == 0.0);
        assert_eq!(v.sheet.ip, "10.0.0.5");
        assert_eq!(v.sheet.user, "ana");
    }

    #[test]
    fn cache_drops_the_fixed_part_when_the_machine_is_renamed() {
        let v = view_cache(cached("EQ-01", 5000), "EQ-02", 5000);
        assert!(v.fixed_dropped);
        assert_eq!(v.sheet.host, "EQ-02");
        assert!(v.sheet.manufacturer.is_empty());
    }

    #[test]
    fn cache_survives_a_json_round_trip() {
        let c = cached("EQ-01", 5000);
        let back: SheetCache = serde_json::from_str(&serde_json::to_string(&c).unwrap()).unwrap();
        assert_eq!(back.host, "EQ-01");
        assert_eq!(back.sheet.model, "OptiPlex");
        assert_eq!(back.boot, 5000);
    }

    #[test]
    fn chassis_names() {
        assert_eq!(chassis("10", "Latitude"), "Portátil");
        assert_eq!(chassis("3", "OptiPlex"), "Sobremesa");
        assert_eq!(chassis("1", "VMware Virtual Platform"), "Virtual");
    }

    /// Equipo real: `cargo test sheet_real -- --ignored --nocapture`
    #[test]
    #[ignore]
    fn sheet_real() {
        println!("{:#?}", read_sheet().unwrap());
    }
}
