//! Copia de los drivers del equipo con pnputil: los que no vienen con Windows (los `oemNN.inf` del almacén de
//! drivers), para tenerlos a mano tras formatear.
//!
//! - `backup_drivers`: la copia de siempre, a la carpeta de AdminOps (Diagnóstico).
//! - `driver_copy_scan`: qué drivers se copiarían, con el dispositivo que usa cada uno y su tamaño.
//! - `driver_copy_save`: los copia uno a uno a la carpeta que elija el técnico (una memoria USB), con su avance.
//! - `driver_copy_install`: instala todos los de una copia (de AdminOps o de cualquier carpeta con .inf).

use crate::task::Task;
use crate::tweaks::journal::Op;
use crate::tweaks::TweakState;
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use std::time::Duration;
use tauri::State;

fn need_admin() -> Result<(), String> {
    if crate::elevation::is_elevated() {
        Ok(())
    } else {
        Err("Requiere ejecutar AdminOps como administrador.".into())
    }
}

#[tauri::command(async)]
pub fn backup_drivers(app: tauri::AppHandle, state: State<'_, TweakState>) -> Result<String, String> {
    need_admin()?;
    let host = sysinfo::System::host_name().unwrap_or_else(|| "equipo".into());
    let dest = crate::paths::drivers_backup_dir(&app).join(format!("{host}_{}", chrono::Local::now().format("%Y-%m-%d_%H%M")));
    std::fs::create_dir_all(&dest).map_err(|e| format!("No se pudo crear {}: {e}", dest.display()))?;

    let task = Task::new(&app, "drivers-backup");
    task.step("Exportando drivers de terceros (puede tardar un par de minutos)…");
    let result = crate::ps::exec_opts(
        "pnputil.exe",
        &["/export-driver", "*", &dest.display().to_string()],
        task.opts(Some(Duration::from_secs(15 * 60))),
    )
    .map(|_| {
        let count = std::fs::read_dir(&dest).map(|d| d.flatten().filter(|e| e.path().is_dir()).count()).unwrap_or(0);
        format!("{count} drivers copiados en {}", dest.display())
    });
    state.record(Op::Run, "Copia de seguridad de drivers", &result);
    if result.is_ok() {
        let _ = std::process::Command::new("explorer.exe").arg(&dest).spawn();
    } else {
        let _ = std::fs::remove_dir_all(&dest);
    }
    result
}

// ---------- Qué se copiaría ----------

/// Un driver que no viene con Windows.
#[derive(Serialize, Deserialize, Clone, Debug, Default, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct ThirdPartyDriver {
    /// `oem12.inf`: el nombre con que lo conoce pnputil.
    pub inf: String,
    /// El nombre original del paquete (`netrtwlane.inf`).
    pub original: String,
    pub provider: String,
    /// Los dispositivos de este equipo que lo usan ahora (vacío: está en el almacén pero no se usa).
    pub devices: Vec<String>,
    pub version: String,
    pub class: String,
    pub size: u64,
}

#[derive(Serialize, Debug, Default)]
#[serde(rename_all = "camelCase")]
pub struct DriverScan {
    /// «HP ProBook 450 G8»: para el nombre de la carpeta de la copia.
    pub model: String,
    pub drivers: Vec<ThirdPartyDriver>,
    pub total_size: u64,
    /// Cuántos dispositivos usan algún driver (de Windows o no).
    pub devices_in_use: u32,
}

/// `netrtwlane.inf_amd64_5d2a8f0c1e3b4a77` → `netrtwlane.inf`.
pub fn original_inf(package_id: &str) -> String {
    match package_id.to_ascii_lowercase().find(".inf_") {
        Some(i) => package_id[..i + 4].to_string(),
        None => package_id.to_string(),
    }
}

/// `oem12.inf`, y nada que pueda salirse del almacén (barras, `..`).
pub fn is_oem_inf(name: &str) -> bool {
    let l = name.to_ascii_lowercase();
    l.len() > 7 && l.starts_with("oem") && l.ends_with(".inf") && l[3..l.len() - 4].bytes().all(|b| b.is_ascii_digit())
}

/// «HP ProBook 450 G8» sin lo que no vale en un nombre de carpeta; sin modelo, «este equipo».
pub fn folder_label(maker: &str, model: &str) -> String {
    let maker = maker.trim();
    let model = model.trim();
    let generic = |s: &str| {
        let l = s.to_ascii_lowercase();
        l.is_empty() || l.contains("to be filled") || l.contains("system product name") || l.contains("default string") || l == "system manufacturer"
    };
    let mut label = match (generic(maker), generic(model)) {
        (_, true) => "este equipo".to_string(),
        (true, false) => model.to_string(),
        // «HP HP ProBook»: si el modelo ya lleva la marca, no se repite.
        (false, false) if model.to_ascii_lowercase().starts_with(&maker.to_ascii_lowercase()) => model.to_string(),
        (false, false) => format!("{} {model}", maker.split_whitespace().next().unwrap_or(maker)),
    };
    label.retain(|c| !matches!(c, '\\' | '/' | ':' | '*' | '?' | '"' | '<' | '>' | '|') && !c.is_control());
    let label = label.trim().trim_end_matches('.').chars().take(60).collect::<String>();
    if label.is_empty() {
        "este equipo".into()
    } else {
        label
    }
}

/// Los paquetes `oemNN.inf` del almacén: su id en `DriverDatabase` (el activo) y su proveedor.
#[cfg(windows)]
fn oem_packages() -> Vec<(String, String, String)> {
    use winreg::enums::HKEY_LOCAL_MACHINE;
    use winreg::RegKey;
    let windir = std::env::var_os("WINDIR").map_or_else(|| PathBuf::from(r"C:\Windows"), PathBuf::from);
    let hklm = RegKey::predef(HKEY_LOCAL_MACHINE);
    let mut infs: Vec<String> = std::fs::read_dir(windir.join("INF"))
        .into_iter()
        .flatten()
        .flatten()
        .map(|e| e.file_name().to_string_lossy().into_owned())
        .filter(|n| is_oem_inf(n))
        .collect();
    infs.sort_by_key(|n| n[3..n.len() - 4].parse::<u32>().unwrap_or(u32::MAX));
    infs.into_iter()
        .map(|inf| {
            let key = hklm.open_subkey(format!(r"SYSTEM\DriverDatabase\DriverInfFiles\{inf}")).ok();
            let id = key
                .as_ref()
                .and_then(|k| k.get_value::<String, _>("Active").ok().filter(|s| !s.is_empty()).or_else(|| k.get_value::<Vec<String>, _>("").ok().and_then(|v| v.last().cloned())))
                .unwrap_or_default();
            let provider = if id.is_empty() { String::new() } else { hklm.open_subkey(format!(r"SYSTEM\DriverDatabase\DriverPackages\{id}")).and_then(|k| k.get_value::<String, _>("Provider")).unwrap_or_default() };
            (inf, id, provider)
        })
        .collect()
}

#[cfg(not(windows))]
fn oem_packages() -> Vec<(String, String, String)> {
    Vec::new()
}

#[derive(Deserialize, Default)]
#[serde(default)]
struct PsScan {
    maker: String,
    model: String,
    total: u32,
    used: Vec<PsDevice>,
}

#[derive(Deserialize, Default)]
#[serde(default)]
struct PsDevice {
    device: String,
    inf: String,
    version: String,
    class: String,
}

const SCAN_SCRIPT: &str = r#"
$ErrorActionPreference = 'SilentlyContinue'
$cs = Get-CimInstance Win32_ComputerSystem
$all = @(Get-CimInstance Win32_PnPSignedDriver | Where-Object { $_.InfName })
$used = @($all | Where-Object { $_.InfName -like 'oem*.inf' } | ForEach-Object {
  [pscustomobject]@{ device = [string]$_.DeviceName; inf = [string]$_.InfName; version = [string]$_.DriverVersion; class = [string]$_.DeviceClass }
})
[pscustomobject]@{ maker = [string]$cs.Manufacturer; model = [string]$cs.Model; total = $all.Count; used = $used } | ConvertTo-Json -Depth 4 -Compress
"#;

/// Une los paquetes del almacén con los dispositivos que los usan.
fn merge(packages: Vec<(String, String, String)>, used: &[PsDevice], size_of: &dyn Fn(&str) -> u64) -> Vec<ThirdPartyDriver> {
    packages
        .into_iter()
        .map(|(inf, id, provider)| {
            let mine: Vec<&PsDevice> = used.iter().filter(|d| d.inf.eq_ignore_ascii_case(&inf)).collect();
            let mut devices: Vec<String> = mine.iter().map(|d| d.device.trim().to_string()).filter(|d| !d.is_empty()).collect();
            devices.sort();
            devices.dedup();
            ThirdPartyDriver {
                original: if id.is_empty() { inf.clone() } else { original_inf(&id) },
                size: if id.is_empty() { 0 } else { size_of(&id) },
                provider,
                devices,
                version: mine.first().map(|d| d.version.clone()).unwrap_or_default(),
                class: mine.first().map(|d| d.class.clone()).unwrap_or_default(),
                inf,
            }
        })
        .collect()
}

/// Los que usa algún dispositivo primero (por el nombre del dispositivo); los que no usa nadie, al final.
fn sort_drivers(drivers: &mut [ThirdPartyDriver]) {
    drivers.sort_by(|a, b| a.devices.is_empty().cmp(&b.devices.is_empty()).then_with(|| a.devices.first().cmp(&b.devices.first())));
}

/// Qué drivers no vienen con Windows y se copiarían: los que usa algún dispositivo primero. No pide administrador.
#[tauri::command(async)]
pub fn driver_copy_scan() -> Result<DriverScan, String> {
    let out = crate::ps::powershell_opts(SCAN_SCRIPT, crate::ps::Opts { timeout: Some(Duration::from_secs(90)), task: None })?;
    let ps: PsScan = serde_json::from_str(out.trim()).unwrap_or_default();
    let windir = std::env::var_os("WINDIR").map_or_else(|| PathBuf::from(r"C:\Windows"), PathBuf::from);
    let repo = windir.join(r"System32\DriverStore\FileRepository");
    let size_of = |id: &str| crate::space::folder_size(&repo.join(id)).0;
    let mut drivers = merge(oem_packages(), &ps.used, &size_of);
    sort_drivers(&mut drivers);
    let total_size = drivers.iter().map(|d| d.size).sum();
    Ok(DriverScan { model: folder_label(&ps.maker, &ps.model), drivers, total_size, devices_in_use: ps.total })
}

// ---------- Guardar en una carpeta ----------

#[derive(Serialize, Debug, Default)]
#[serde(rename_all = "camelCase")]
pub struct DriverCopyResult {
    /// La carpeta de la copia (para «Abrir la carpeta»).
    pub dir: String,
    /// Cómo enseñarla sin la ruta entera: «E:\…\Drivers HP ProBook 450 G8».
    pub shown: String,
    pub copied: u32,
    pub total: u32,
    /// Los que no se pudieron copiar (su nombre, sin la ruta).
    pub failed: Vec<String>,
    pub cancelled: bool,
}

/// «E:\…\Drivers HP ProBook 450 G8 (2026-12-05)»: la unidad y la carpeta, sin lo de en medio (puede llevar el nombre
/// de la cuenta).
pub fn short_path(p: &Path) -> String {
    let s = p.display().to_string();
    let name = p.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
    let drive: String = s.chars().take(2).collect();
    if drive.ends_with(':') && p.parent().and_then(|x| x.parent()).is_some() {
        format!("{drive}\\…\\{name}")
    } else if drive.ends_with(':') {
        format!("{drive}\\{name}")
    } else {
        name
    }
}

/// Una carpeta nueva dentro de `parent`: «Drivers <modelo> (fecha)», y si ya existe, con «(2)», «(3)»…
fn new_copy_dir(parent: &Path, label: &str, day: &str) -> PathBuf {
    let base = format!("Drivers {label} ({day})");
    let mut dir = parent.join(&base);
    let mut n = 2;
    while dir.exists() {
        dir = parent.join(format!("{base} ({n})"));
        n += 1;
    }
    dir
}

/// Lo que se deja junto a la copia: qué hay dentro y cómo instalarlo sin AdminOps.
fn readme(label: &str, drivers: &[ThirdPartyDriver], copied: &[String]) -> String {
    let mut s = format!(
        "Drivers de {label}, copiados con AdminOps el {}.\r\n\r\nPara instalarlos: AdminOps → Drivers → «Instalar desde una copia», o en una consola de administrador:\r\n  pnputil /add-driver \"<esta carpeta>\\*.inf\" /subdirs /install\r\n\r\n",
        chrono::Local::now().format("%d/%m/%Y")
    );
    for d in drivers.iter().filter(|d| copied.contains(&d.inf)) {
        let what = if d.devices.is_empty() { "(no lo usa ningún dispositivo ahora)".to_string() } else { d.devices.join(", ") };
        s.push_str(&format!("- {} · {} {} · {what}\r\n", d.original, d.provider, d.version));
    }
    s
}

/// Copia, uno a uno, los drivers que no vienen con Windows a una carpeta nueva dentro de `parent` (una memoria USB).
/// Uno que falla no para los demás. Pide administrador (pnputil).
#[tauri::command(async)]
pub fn driver_copy_save(app: tauri::AppHandle, parent: String, state: State<'_, TweakState>) -> Result<DriverCopyResult, String> {
    need_admin()?;
    let parent = PathBuf::from(parent.trim());
    if !parent.is_dir() {
        return Err("Esa carpeta no existe o no está conectada.".into());
    }
    let task = Task::new(&app, "drivers-copy").named("Guardar los drivers");
    task.step("Mirando qué drivers no vienen con Windows…");
    let scan = driver_copy_scan()?;
    if scan.drivers.is_empty() {
        return Err("Este equipo no tiene drivers que no vengan con Windows: no hay nada que copiar.".into());
    }
    let dir = new_copy_dir(&parent, &scan.model, &chrono::Local::now().format("%Y-%m-%d").to_string());
    std::fs::create_dir_all(&dir).map_err(|e| format!("No se pudo crear la carpeta de la copia: {e}"))?;
    let total = scan.drivers.len() as u32;
    let mut copied: Vec<String> = Vec::new();
    let mut failed = Vec::new();
    let mut cancelled = false;
    for (i, d) in scan.drivers.iter().enumerate() {
        if task.cancelled() {
            cancelled = true;
            break;
        }
        let what = d.devices.first().cloned().unwrap_or_else(|| d.original.clone());
        task.step(format!("Copiando {} de {total}: {what}", i + 1));
        // Cada paquete en su carpeta, como hace pnputil con «*» (dos con el mismo .inf no se pisan).
        let sub = dir.join(d.inf.trim_end_matches(".inf"));
        let r = std::fs::create_dir_all(&sub)
            .map_err(|e| e.to_string())
            .and_then(|_| crate::ps::exec_opts("pnputil.exe", &["/export-driver", &d.inf, &sub.display().to_string()], task.opts(Some(Duration::from_secs(5 * 60)))));
        match r {
            Ok(_) => copied.push(d.inf.clone()),
            Err(e) => {
                let _ = std::fs::remove_dir_all(&sub);
                // Parado a mitad de este: no es un fallo del driver.
                if task.cancelled() {
                    cancelled = true;
                    break;
                }
                log::warn!("drivers: no se pudo copiar {}: {e}", d.inf);
                failed.push(what);
            }
        }
    }
    let shown = short_path(&dir);
    let summary = copy_summary(copied.len() as u32, total, cancelled, &shown);
    state.record(Op::Run, "Guardar los drivers del equipo", &summary);
    if copied.is_empty() {
        // Nada copiado: la carpeta vacía no sirve de nada.
        let _ = std::fs::remove_dir_all(&dir);
    } else {
        let _ = std::fs::write(dir.join("LEEME - drivers.txt"), readme(&scan.model, &scan.drivers, &copied));
    }
    summary?;
    Ok(DriverCopyResult { dir: dir.display().to_string(), shown, copied: copied.len() as u32, total, failed, cancelled })
}

/// Lo que se apunta en el Historial. Parar no es un error: se dice cuántos se copiaron hasta entonces.
fn copy_summary(copied: u32, total: u32, cancelled: bool, shown: &str) -> Result<String, String> {
    match (cancelled, copied) {
        (true, 0) => Ok("Copia parada antes de copiar ningún driver.".into()),
        (true, n) => Ok(format!("Copia parada: {n} de {total} drivers copiados en {shown}")),
        (false, 0) => Err("No se pudo copiar ningún driver.".into()),
        (false, n) => Ok(format!("{n} de {total} drivers copiados en {shown}")),
    }
}

// ---------- Instalar desde una copia ----------

/// Cuántos .inf hay en la carpeta y sus subcarpetas (hasta 4 niveles).
fn count_infs(dir: &Path, depth: u32) -> u32 {
    let Ok(rd) = std::fs::read_dir(dir) else { return 0 };
    rd.flatten()
        .map(|e| {
            let p = e.path();
            if p.is_dir() {
                if depth < 4 {
                    count_infs(&p, depth + 1)
                } else {
                    0
                }
            } else {
                u32::from(p.extension().is_some_and(|x| x.eq_ignore_ascii_case("inf")))
            }
        })
        .sum()
}

/// Instala todos los drivers de una carpeta (`pnputil /add-driver /subdirs /install`). pnputil da error si alguno
/// ya estaba o no aplica a este equipo: se cuenta como bien si terminó.
pub fn install_from_dir(dir: &Path, task: &Task) -> Result<String, String> {
    let n = count_infs(dir, 0);
    if n == 0 {
        return Err("En esa carpeta no hay drivers (archivos .inf). Elige la carpeta de la copia.".into());
    }
    task.step(format!("Instalando {n} drivers de la copia (puede tardar varios minutos)…"));
    let pattern = dir.join("*.inf").display().to_string();
    match crate::ps::exec_opts("pnputil.exe", &["/add-driver", &pattern, "/subdirs", "/install"], task.opts(Some(Duration::from_secs(30 * 60)))) {
        Ok(_) => Ok(format!("{n} drivers de la copia instalados.")),
        Err(e) if e.contains("3010") => Ok(format!("{n} drivers instalados. Reinicia el equipo para terminar.")),
        Err(e) if e.contains("259") => Ok("Todos los drivers de la copia ya estaban instalados o no aplican a este equipo.".to_string()),
        Err(e) => Err(e),
    }
}

/// «Instalar desde una copia»: cualquier carpeta con drivers (la de una memoria USB tras formatear).
#[tauri::command(async)]
pub fn driver_copy_install(app: tauri::AppHandle, dir: String, state: State<'_, TweakState>) -> Result<String, String> {
    need_admin()?;
    let dir = PathBuf::from(dir.trim());
    if !dir.is_dir() {
        return Err("Esa carpeta no existe o no está conectada.".into());
    }
    let task = Task::new(&app, "drivers-install").named("Instalar drivers desde una copia");
    let result = install_from_dir(&dir, &task);
    state.record(Op::Run, &format!("Instalar drivers desde una copia ({})", short_path(&dir)), &result);
    result
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn nombres_de_paquete_y_de_oem() {
        assert_eq!(original_inf("netrtwlane.inf_amd64_5d2a8f0c1e3b4a77"), "netrtwlane.inf");
        assert_eq!(original_inf("SynPD.INF_amd64_1"), "SynPD.INF");
        assert_eq!(original_inf("raro"), "raro");
        assert!(is_oem_inf("oem12.inf"));
        assert!(is_oem_inf("OEM3.INF"));
        for malo in ["oem.inf", "oemx.inf", "oem1.inf\\..\\x", "..\\oem1.inf", "net.inf", "oem12.inf2"] {
            assert!(!is_oem_inf(malo), "{malo}");
        }
    }

    #[test]
    fn la_carpeta_lleva_el_modelo_sin_caracteres_raros() {
        assert_eq!(folder_label("HP", "HP ProBook 450 G8 Notebook PC"), "HP ProBook 450 G8 Notebook PC");
        assert_eq!(folder_label("LENOVO", "ThinkPad T14"), "LENOVO ThinkPad T14");
        assert_eq!(folder_label("Dell Inc.", "Latitude 5420"), "Dell Latitude 5420");
        assert_eq!(folder_label("System manufacturer", "System Product Name"), "este equipo");
        assert_eq!(folder_label("To be filled by O.E.M.", "Modelo: X/Y"), "Modelo XY");
        assert_eq!(folder_label("", ""), "este equipo");
    }

    #[test]
    fn ruta_corta_sin_lo_de_en_medio() {
        assert_eq!(short_path(Path::new(r"E:\Drivers HP")), r"E:\Drivers HP");
        assert_eq!(short_path(Path::new(r"C:\Users\alguien\Desktop\Drivers HP")), r"C:\…\Drivers HP");
    }

    #[test]
    fn une_paquetes_y_dispositivos() {
        let used = vec![
            PsDevice { device: "Realtek PCIe GbE".into(), inf: "OEM3.inf".into(), version: "10.68".into(), class: "NET".into() },
            PsDevice { device: "Realtek PCIe GbE".into(), inf: "oem3.inf".into(), version: "10.68".into(), class: "NET".into() },
        ];
        let v = merge(
            vec![("oem3.inf".into(), "rt640x64.inf_amd64_aa".into(), "Realtek".into()), ("oem9.inf".into(), String::new(), String::new())],
            &used,
            &|id: &str| if id.starts_with("rt640") { 1234 } else { 9 },
        );
        assert_eq!(v[0].devices, vec!["Realtek PCIe GbE".to_string()], "sin repetir");
        assert_eq!((v[0].original.as_str(), v[0].size, v[0].version.as_str()), ("rt640x64.inf", 1234, "10.68"));
        assert_eq!((v[1].original.as_str(), v[1].size), ("oem9.inf", 0));
        assert!(v[1].devices.is_empty());
    }

    fn drv(inf: &str, devices: &[&str]) -> ThirdPartyDriver {
        merge(vec![(inf.into(), String::new(), String::new())], &devices.iter().map(|d| PsDevice { device: (*d).into(), inf: inf.into(), ..Default::default() }).collect::<Vec<_>>(), &|_| 0).remove(0)
    }

    /// Los que usa algún dispositivo primero; los que no usa nadie, al final.
    #[test]
    fn orden_los_usados_primero() {
        let mut v = vec![drv("oem1.inf", &[]), drv("oem2.inf", &["Wi-Fi"]), drv("oem3.inf", &[]), drv("oem4.inf", &["Audio"])];
        sort_drivers(&mut v);
        assert_eq!(v.iter().map(|d| d.inf.as_str()).collect::<Vec<_>>(), vec!["oem4.inf", "oem2.inf", "oem1.inf", "oem3.inf"]);
    }

    /// Parar no es un error; no copiar nada sin parar, sí.
    #[test]
    fn parar_no_es_un_error() {
        assert_eq!(copy_summary(0, 12, true, "E:\\x").unwrap(), "Copia parada antes de copiar ningún driver.");
        assert_eq!(copy_summary(3, 12, true, r"E:\x").unwrap(), r"Copia parada: 3 de 12 drivers copiados en E:\x");
        assert!(copy_summary(0, 12, false, "E:\\x").is_err());
        assert_eq!(copy_summary(12, 12, false, r"E:\x").unwrap(), r"12 de 12 drivers copiados en E:\x");
    }

    #[test]
    fn carpeta_nueva_sin_pisar_y_cuenta_de_inf() {
        let d = std::env::temp_dir().join(format!("adminops-drivers-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&d);
        std::fs::create_dir_all(d.join("Drivers PC (2026-12-05)").join("oem3")).unwrap();
        assert_eq!(new_copy_dir(&d, "PC", "2026-12-05"), d.join("Drivers PC (2026-12-05) (2)"));
        let copy = d.join("Drivers PC (2026-12-05)");
        assert_eq!(count_infs(&copy, 0), 0);
        std::fs::write(copy.join("oem3").join("rt640x64.INF"), "x").unwrap();
        std::fs::write(copy.join("LEEME - drivers.txt"), "x").unwrap();
        assert_eq!(count_infs(&copy, 0), 1);
        let _ = std::fs::remove_dir_all(&d);
    }
}
