//! Outlook y Office a fondo: tamaño de los archivos de datos (OST/PST) frente a
//! su límite, perfiles de correo, complementos que retrasan el arranque (Outlook
//! apunta cuánto tarda cada uno), la licencia y las credenciales guardadas. Y la
//! reparación rápida u online de Office con un clic.

use super::{gb, parse};
use crate::troubleshoot::{finding, fix, fix_confirm, Finding};
use serde::Deserialize;
use std::time::Duration;

/// Outlook avisa y se vuelve lento al acercarse a los 50 GB (el límite de fábrica).
pub const DATA_LIMIT: u64 = 50 * 1024 * 1024 * 1024;
const DATA_WARN: u64 = 40 * 1024 * 1024 * 1024;
/// Un complemento que tarda más de esto en cargar se nota al abrir Outlook.
const SLOW_ADDIN_MS: u32 = 1000;
/// Cuántos botones «Desactivar» / «Activar» se ofrecen a la vez.
const FIX_BUTTONS: usize = 8;

const SAFE_CONFIRM: &str = "Si Outlook está abierto o colgado, se cerrará a la fuerza antes de abrirlo sin complementos. Guarda antes lo que tengas a medias.";
const OST_CONFIRM: &str = "Outlook se cerrará y su archivo .ost pasará a llamarse «.ost.viejo»: no se borra nada. Al abrir Outlook, vuelve a bajar todo el correo del servidor y puede tardar desde minutos hasta horas si el buzón es grande. Lo que solo estaba en el .ost y no en el servidor (por ejemplo, correos sin enviar) hay que recuperarlo del archivo «.ost.viejo» antes.";
const REPAIR_QUICK_CONFIRM: &str = "Office pedirá cerrar Word, Excel, PowerPoint y Outlook (y Teams, si usa su complemento de Outlook): guarda antes lo que tengas abierto. La reparación rápida tarda unos minutos y no necesita Internet.";
const REPAIR_ONLINE_CONFIRM: &str = "Office pedirá cerrar Word, Excel, PowerPoint y Outlook (y Teams, si usa su complemento de Outlook): guarda antes lo que tengas abierto. La reparación en línea reinstala Office entero, necesita Internet y tarda unos 20 minutos. Úsala si la rápida no bastó.";

#[derive(Deserialize, Default, Debug, Clone)]
#[serde(rename_all = "camelCase", default)]
pub struct DataFile {
    pub path: String,
    pub size: u64,
}

#[derive(Deserialize, Default, Debug, Clone)]
#[serde(rename_all = "camelCase", default)]
pub struct Addin {
    pub prog_id: String,
    pub name: String,
    /// Clave del registro (HKCU\… o HKLM\…).
    pub key: String,
    pub load_behavior: u32,
    /// Tiempos de carga que apunta Outlook (ms), si los hay.
    pub load_times: Vec<u32>,
}

#[derive(Deserialize, Default, Debug, Clone)]
#[serde(rename_all = "camelCase", default)]
pub struct OutlookRaw {
    pub installed: bool,
    pub version: String,
    pub products: String,
    pub platform: String,
    pub culture: String,
    pub install_path: String,
    pub data_files: Vec<DataFile>,
    pub max_large_file_gb: u32,
    pub profiles: Vec<String>,
    pub default_profile: String,
    pub addins: Vec<Addin>,
    pub disabled_items: u32,
    pub license_files: u32,
    pub license_status: String,
    pub office_creds: u32,
    pub outlook_running: bool,
}

const SCRIPT: &str = r#"
$c2r = Get-ItemProperty 'HKLM:\SOFTWARE\Microsoft\Office\ClickToRun\Configuration' -ErrorAction SilentlyContinue
$files = @()
foreach ($d in @("$UserLocalAppData\Microsoft\Outlook", "$UserProfile\Documents\Outlook Files", "$UserProfile\Documents\Archivos de Outlook")) {
  if (Test-Path $d) { $files += @(Get-ChildItem $d -File -ErrorAction SilentlyContinue | Where-Object { $_.Extension -in '.ost', '.pst' } | ForEach-Object { [pscustomobject]@{ path = $_.FullName; size = [int64]$_.Length } }) }
}
$ol = "$UserHive\Software\Microsoft\Office\16.0\Outlook"
$profiles = @(Get-ChildItem "$ol\Profiles" -ErrorAction SilentlyContinue | ForEach-Object { $_.PSChildName })
$def = "$((Get-ItemProperty $ol -ErrorAction SilentlyContinue).DefaultProfile)"
$max = [int]((Get-ItemProperty "$ol\PST" -ErrorAction SilentlyContinue).MaxLargeFileSize / 1024)
$times = Get-ItemProperty "$ol\AddInLoadTimes" -ErrorAction SilentlyContinue
$addins = @()
foreach ($root in @("$UserHive\Software\Microsoft\Office\Outlook\Addins", 'HKLM:\Software\Microsoft\Office\Outlook\Addins', 'HKLM:\Software\WOW6432Node\Microsoft\Office\Outlook\Addins')) {
  Get-ChildItem $root -ErrorAction SilentlyContinue | ForEach-Object {
    $p = Get-ItemProperty $_.PSPath -ErrorAction SilentlyContinue
    $id = $_.PSChildName
    $t = @()
    if ($times -and $times.$id) { $b = [byte[]]$times.$id; for ($i = 0; $i + 3 -lt $b.Length; $i += 4) { $t += [BitConverter]::ToUInt32($b, $i) } }
    $addins += [pscustomobject]@{ progId = $id; name = "$($p.FriendlyName)"; key = ($_.Name -replace '^HKEY_CURRENT_USER', 'HKCU' -replace '^HKEY_USERS\\[^\\]+', 'HKCU' -replace '^HKEY_LOCAL_MACHINE', 'HKLM'); loadBehavior = [int]$p.LoadBehavior; loadTimes = $t }
  }
}
$dis = @((Get-Item "$ol\Resiliency\DisabledItems" -ErrorAction SilentlyContinue).Property).Count
$lic = @(Get-ChildItem "$UserLocalAppData\Microsoft\Office\Licenses" -Recurse -File -ErrorAction SilentlyContinue).Count
$status = ''
try { $p = Get-CimInstance SoftwareLicensingProduct -Filter "ApplicationId='0ff1ce15-a989-479d-af46-f275c6370663' AND PartialProductKey IS NOT NULL" -ErrorAction Stop | Select-Object -First 1; if ($p) { $status = "$($p.LicenseStatus)" } } catch { }
$creds = @((cmdkey.exe /list) -match 'MicrosoftOffice1').Count
[pscustomobject]@{
  installed = [bool]($c2r -or (Test-Path 'HKLM:\SOFTWARE\Microsoft\Office\16.0\Outlook'))
  version = "$($c2r.VersionToReport)"; products = "$($c2r.ProductReleaseIds)"; platform = "$($c2r.Platform)"; culture = "$($c2r.ClientCulture)"; installPath = "$($c2r.InstallationPath)"
  dataFiles = $files; maxLargeFileGb = $max; profiles = $profiles; defaultProfile = $def; addins = $addins; disabledItems = $dis
  licenseFiles = $lic; licenseStatus = $status; officeCreds = $creds
  outlookRunning = [bool](Get-Process OUTLOOK -ErrorAction SilentlyContinue)
} | ConvertTo-Json -Depth 4 -Compress
"#;

/// Tiempo de carga típico de un complemento: Outlook guarda los de los últimos
/// arranques; a veces el primer número es cuántos hay.
pub fn typical_load_ms(times: &[u32]) -> Option<u32> {
    let list = match times {
        [n, rest @ ..] if *n as usize == rest.len() && !rest.is_empty() => rest,
        all => all,
    };
    let valid: Vec<u32> = list.iter().copied().filter(|t| *t > 0 && *t < 120_000).collect();
    if valid.is_empty() {
        return None;
    }
    Some(valid.iter().sum::<u32>() / valid.len() as u32)
}

/// ¿El complemento está activo (se carga al abrir Outlook)?
pub fn addin_active(load_behavior: u32) -> bool {
    load_behavior & 1 == 1
}

/// Nombre que se enseña de un complemento.
fn addin_name(a: &Addin) -> String {
    if a.name.trim().is_empty() {
        a.prog_id.clone()
    } else {
        a.name.trim().to_string()
    }
}

/// Lo que se puede decir de Outlook con lo leído (sin tocar nada).
pub fn findings(raw: &OutlookRaw) -> Vec<Finding> {
    let mut out = Vec::new();
    if !raw.installed {
        out.push(finding("info", "No se encuentra Office en este equipo", "Si se usa Outlook en la web o la aplicación «Outlook (nuevo)», estas comprobaciones no aplican."));
        return out;
    }
    let limit = if raw.max_large_file_gb > 0 { raw.max_large_file_gb as u64 * 1024 * 1024 * 1024 } else { DATA_LIMIT };
    let warn_at = if raw.max_large_file_gb > 0 { limit * 8 / 10 } else { DATA_WARN };
    for f in &raw.data_files {
        let name = f.path.rsplit('\\').next().unwrap_or(&f.path);
        if f.size >= limit {
            out.push(finding("bad", format!("{name} ha llegado al límite ({})", gb(f.size)), format!("Outlook deja de guardar correo nuevo en ese archivo. Archiva lo antiguo o reduce el tiempo que se descarga sin conexión (Cuenta → Configuración → «Correo para mantener sin conexión»). Límite: {}.", gb(limit))).fixes(vec![fix(format!("reveal:{}", f.path), "Abrir la carpeta", false)]));
        } else if f.size >= warn_at {
            out.push(finding("warn", format!("{name} se acerca al límite ({})", gb(f.size)), format!("Con más de 40 GB Outlook va lento al abrir y buscar. Límite: {}.", gb(limit))).fixes(vec![fix(format!("reveal:{}", f.path), "Abrir la carpeta", false)]));
        }
    }
    let mut slow: Vec<(&Addin, u32)> = raw.addins.iter().filter(|a| addin_active(a.load_behavior)).filter_map(|a| typical_load_ms(&a.load_times).map(|t| (a, t))).filter(|(_, t)| *t >= SLOW_ADDIN_MS).collect();
    slow.sort_by_key(|(_, t)| std::cmp::Reverse(*t));
    for (a, t) in slow.iter().take(4) {
        out.push(
            finding("warn", format!("El complemento «{}» tarda {:.1} s al abrir Outlook", addin_name(a), *t as f64 / 1000.0).replace('.', ","), "Cada vez que se abre Outlook espera a que cargue. Si no se usa, desactívalo: se puede volver a activar aquí mismo.")
                .fixes(vec![fix(format!("ol.addin.off:{}", a.key), "Desactivar el complemento", a.key.starts_with("HKLM"))]),
        );
    }
    // Todos los complementos activos, para probarlos de uno en uno (los lentos, primero).
    let mut active: Vec<(&Addin, u32)> = raw.addins.iter().filter(|a| addin_active(a.load_behavior) && !a.prog_id.is_empty()).map(|a| (a, typical_load_ms(&a.load_times).unwrap_or(0))).collect();
    active.sort_by_key(|(_, t)| std::cmp::Reverse(*t));
    if !active.is_empty() {
        let names: Vec<String> = active.iter().take(5).map(|(a, _)| addin_name(a)).collect();
        let more = if active.len() > FIX_BUTTONS { format!(" Solo se ofrecen los {FIX_BUTTONS} primeros: el resto se ve en Archivo → Opciones → Complementos.") } else { String::new() };
        out.push(
            finding(
                "info",
                format!("{} complemento(s) de Outlook activos", active.len()),
                format!("{}. Si Outlook no abre o se queda «Procesando», desactiva uno, ábrelo y repite hasta dar con el culpable. Desactivar no desinstala nada y se puede deshacer.{more}", names.join(", ")),
            )
            .fixes(active.iter().take(FIX_BUTTONS).map(|(a, _)| fix(format!("ol.addin.off:{}", a.key), &format!("Desactivar «{}»", addin_name(a)), a.key.starts_with("HKLM"))).collect()),
        );
    }
    let off: Vec<&Addin> = raw.addins.iter().filter(|a| !addin_active(a.load_behavior) && !a.prog_id.is_empty()).collect();
    if !off.is_empty() {
        let names: Vec<String> = off.iter().take(5).map(|a| addin_name(a)).collect();
        out.push(
            finding("info", format!("{} complemento(s) desactivados", off.len()), format!("{}. Si alguno hace falta (firma, CRM…), actívalo de nuevo.", names.join(", ")))
                .fixes(off.iter().take(FIX_BUTTONS).map(|a| fix(format!("ol.addin.on:{}", a.key), &format!("Activar «{}»", addin_name(a)), a.key.starts_with("HKLM"))).collect()),
        );
    }
    if raw.disabled_items > 0 {
        out.push(finding("warn", "Outlook desactivó complementos por fallar", format!("{} elemento(s) en la lista negra de Outlook: dejaron de cargarse tras un cierre inesperado. Se ven en Archivo → Opciones → Complementos → «Elementos deshabilitados».", raw.disabled_items)));
    }
    out.push(
        finding(
            "info",
            "Si Outlook no abre o se queda en «Procesando»",
            "Se prueba en orden, de lo más suave a lo más pesado: abrirlo sin complementos, desactivar el que falle, rehacer el archivo .ost (el correo se vuelve a bajar del servidor) y, al final, crear un perfil nuevo. No se borra nada: solo se renombra o se desactiva.",
        )
        .fixes(vec![fix_confirm("ol.safe:outlook", "Abrir Outlook sin complementos", false, SAFE_CONFIRM), fix_confirm("ol.ost", "Rehacer el archivo .ost", false, OST_CONFIRM)]),
    );
    if raw.profiles.len() > 1 {
        out.push(finding("info", format!("{} perfiles de correo", raw.profiles.len()), format!("Predeterminado: «{}». Si Outlook no abre o pide la contraseña sin parar, crear un perfil nuevo (conservando el antiguo) suele arreglarlo.", raw.default_profile)).fixes(vec![fix("ol.profiles", "Abrir los perfiles de correo", false)]));
    } else {
        out.push(finding("info", "Perfil de correo", "Si Outlook no abre, se queda «Procesando» o pide la contraseña sin parar, crear un perfil nuevo suele arreglarlo (el antiguo se conserva).").fixes(vec![fix("ol.profiles", "Abrir los perfiles de correo", false)]));
    }
    if raw.office_creds > 3 {
        out.push(
            finding("warn", format!("{} credenciales de Office guardadas", raw.office_creds), "Muchas credenciales viejas hacen que Outlook y Teams pidan la contraseña una y otra vez. Borrarlas obliga a iniciar sesión una vez y suele cortar el bucle.")
                .fixes(vec![fix_confirm("ol.creds", "Borrar las credenciales de Office", false, "Se borran las contraseñas de Office guardadas en Windows. Outlook, Teams y OneDrive pedirán iniciar sesión una vez.")]),
        );
    }
    let licensed = raw.license_files > 0 || raw.license_status == "1";
    if !licensed && !raw.products.is_empty() {
        out.push(finding("warn", "No se ve una licencia de Office activa", format!("Productos instalados: {}. Si Office dice «Producto sin licencia», inicia sesión con la cuenta que tiene la licencia (Archivo → Cuenta).", raw.products)));
    }
    let safe = vec![fix("ol.safe:word", "Abrir Word en modo seguro", false), fix("ol.safe:excel", "Abrir Excel en modo seguro", false)];
    if !raw.install_path.is_empty() {
        let quick = fix_confirm("ol.repair:quick", "Reparación rápida de Office", false, REPAIR_QUICK_CONFIRM);
        let online = fix_confirm("ol.repair:online", "Reparación en línea", false, REPAIR_ONLINE_CONFIRM);
        let mut fixes = safe;
        fixes.extend([quick, online]);
        out.push(finding("info", format!("Office {}", raw.version), "Si Word o Excel se cierran solos o no abren: primero en modo seguro (sin complementos); si abren así, el culpable es un complemento. Si no, la reparación rápida suele bastar y la reparación en línea reinstala Office.").fixes(fixes));
    } else {
        out.push(
            finding("info", "Office instalado con Windows Installer (MSI)", "Esta versión no tiene reparación rápida ni en línea desde aquí. Se repara en Programas: elige Microsoft Office y pulsa «Reparar». Antes puedes probar el modo seguro (sin complementos).")
                .fixes(safe)
                .page("uninstall"),
        );
    }
    if !out.iter().any(|f| f.level == "bad" || f.level == "warn") {
        out.insert(0, finding("ok", "Outlook y Office no muestran problemas", format!("{} archivo(s) de datos, {} complemento(s) activos.", raw.data_files.len(), raw.addins.iter().filter(|a| addin_active(a.load_behavior)).count())));
    }
    out
}

pub fn check() -> Result<Vec<Finding>, String> {
    let script = format!("{}{SCRIPT}", crate::target_user::script_prelude());
    let out = crate::pspool::query(&script, Some(Duration::from_secs(60)), "Solucionar: Outlook y Office")?;
    Ok(findings(&parse::<OutlookRaw>(&out)?))
}

/// La clave del registro es la de un complemento de Outlook (no se toca otra cosa).
pub fn valid_addin_key(key: &str) -> bool {
    let k = key.to_ascii_lowercase();
    (k.starts_with("hkcu\\") || k.starts_with("hklm\\"))
        && (k.contains("\\software\\microsoft\\office\\outlook\\addins\\") || k.contains("\\software\\wow6432node\\microsoft\\office\\outlook\\addins\\"))
        && !k.contains("..")
}

fn set_addin(key: &str, on: bool) -> Result<String, String> {
    if !valid_addin_key(key) {
        return Err("Esa clave no es de un complemento de Outlook.".into());
    }
    // Por el módulo del registro de AdminOps: HKCU es el del usuario con la sesión abierta.
    use crate::tweaks::model::{RegData, RegKind};
    let previous = crate::tweaks::registry::read_raw(key, "LoadBehavior");
    crate::tweaks::registry::write(key, "LoadBehavior", RegKind::Dword, &RegData::Int(if on { 3 } else { 0 }))?;
    // Con cómo estaba, sale en el Historial con su «Deshacer».
    super::note_backup(crate::tweaks::journal::Backup::Registry { path: key.to_string(), name: "LoadBehavior".into(), previous });
    Ok(if on { "Complemento activado: se cargará la próxima vez que se abra Outlook." } else { "Complemento desactivado. Cierra y abre Outlook para notarlo." }.into())
}

fn office_paths() -> (String, String, String) {
    let get = |name: &str| crate::tweaks::registry::read_string(r"HKLM\SOFTWARE\Microsoft\Office\ClickToRun\Configuration", name).unwrap_or_default();
    (get("InstallationPath"), get("Platform"), get("ClientCulture"))
}

/// Argumentos de `OfficeClickToRun.exe` para reparar. La plataforma y el idioma salen del registro: solo se
/// aceptan valores con la forma esperada (`x64`/`x86`, `es-es`), por si el registro trae otra cosa.
pub fn repair_args(platform: &str, culture: &str, online: bool) -> Vec<String> {
    let platform = if platform.eq_ignore_ascii_case("x86") { "x86" } else { "x64" };
    let culture_ok = !culture.is_empty() && culture.len() <= 12 && culture.chars().all(|c| c.is_ascii_alphanumeric() || c == '-');
    let culture = if culture_ok { culture } else { "es-es" };
    vec!["scenario=Repair".into(), format!("platform={platform}"), format!("culture={culture}"), format!("RepairType={}", if online { "FullRepair" } else { "QuickRepair" }), "DisplayLevel=True".into()]
}

/// `OfficeClickToRun.exe`, en la carpeta común de 64 o de 32 bits.
fn click_to_run_exe() -> Option<std::path::PathBuf> {
    ["CommonProgramFiles", "CommonProgramFiles(x86)"]
        .iter()
        .filter_map(std::env::var_os)
        .map(|d| std::path::PathBuf::from(d).join(r"Microsoft Shared\ClickToRun\OfficeClickToRun.exe"))
        .find(|p| p.is_file())
}

fn repair(online: bool) -> Result<String, String> {
    let (install, platform, culture) = office_paths();
    if install.is_empty() {
        return Err("No se encuentra Office «Hacer clic y ejecutar». Si es una instalación MSI, se repara desde Programas: Microsoft Office → «Reparar».".into());
    }
    let exe = click_to_run_exe().ok_or("No se encuentra el reparador de Office (OfficeClickToRun.exe).")?;
    std::process::Command::new(exe).args(repair_args(&platform, &culture, online)).spawn().map_err(|e| format!("No se pudo abrir el reparador de Office: {e}"))?;
    Ok(if online {
        "Reparación en línea iniciada: Office pedirá cerrar sus programas y tardará unos 20 minutos. Sigue los pasos de su ventana."
    } else {
        "Reparación rápida iniciada: Office pedirá cerrar sus programas. Sigue los pasos de su ventana."
    }
    .into())
}

/// Programa de Office y su nombre: `(archivo, nombre)`.
fn office_app(app: &str) -> Result<(&'static str, &'static str), String> {
    match app {
        "outlook" => Ok(("OUTLOOK.EXE", "Outlook")),
        "word" => Ok(("WINWORD.EXE", "Word")),
        "excel" => Ok(("EXCEL.EXE", "Excel")),
        _ => Err("Programa de Office desconocido.".into()),
    }
}

/// Ruta del programa de Office: junto al reparador de «Hacer clic y ejecutar» o, si es MSI, en «App Paths».
fn office_exe(file: &str) -> Option<std::path::PathBuf> {
    let (install, _, _) = office_paths();
    if !install.is_empty() {
        let p = std::path::Path::new(&install).join(r"root\Office16").join(file);
        if p.is_file() {
            return Some(p);
        }
    }
    let key = format!(r"HKLM\SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\{file}");
    let p = std::path::PathBuf::from(crate::tweaks::registry::read_string(&key, "")?.trim_matches('"'));
    p.is_file().then_some(p)
}

/// Abre Outlook, Word o Excel en modo seguro (`/safe`): sin complementos ni personalizaciones.
fn open_safe(app: &str) -> Result<String, String> {
    let (file, name) = office_app(app)?;
    let exe = office_exe(file).ok_or_else(|| format!("No se encuentra {name} en este equipo."))?;
    if super::running(file) {
        if app != "outlook" {
            return Err(format!("{name} está abierto: ciérralo (guardando antes) y vuelve a pulsar. Si ya está abierto, el modo seguro no se aplica."));
        }
        // Un Outlook colgado en «Procesando» sigue siendo el mismo proceso: si no se cierra, `/safe` no sirve.
        super::kill_and_wait(&[file]);
    }
    crate::shellopen::run_as_user_visible(&exe.display().to_string(), "/safe")?;
    Ok(match app {
        "outlook" => "Outlook se abre sin complementos. Si abre bien, el culpable es un complemento: desactívalos de uno en uno.".to_string(),
        _ => format!("{name} se abre en modo seguro (sin complementos). Si ya no falla, el culpable es un complemento o una plantilla."),
    })
}

/// Nombre al que pasa un archivo .ost que se aparta: «x.ost» → «x.ost.viejo» (y «.viejo2»… si ya hay uno).
pub fn old_ost_name(name: &str, taken: impl Fn(&str) -> bool) -> String {
    let base = format!("{name}.viejo");
    if !taken(&base) {
        return base;
    }
    (2u32..1000).map(|n| format!("{base}{n}")).find(|c| !taken(c)).unwrap_or_else(|| format!("{base}-{}", chrono::Local::now().format("%Y%m%d%H%M%S")))
}

/// Aparta los archivos .ost del usuario (se renombran a «.ost.viejo») para que Outlook los vuelva a bajar.
fn rebuild_ost() -> Result<String, String> {
    let dirs = crate::target_user::user_dirs().ok_or("No se encuentra la carpeta del usuario.")?;
    let dir = dirs.local_app_data.join(r"Microsoft\Outlook");
    let files: Vec<std::path::PathBuf> = std::fs::read_dir(&dir)
        .map_err(|_| "No hay carpeta de datos de Outlook en este usuario.".to_string())?
        .flatten()
        .filter(|e| e.file_type().is_ok_and(|t| t.is_file()))
        .map(|e| e.path())
        .filter(|p| p.extension().is_some_and(|x| x.eq_ignore_ascii_case("ost")))
        .collect();
    if files.is_empty() {
        return Err("No hay ningún archivo .ost: Outlook no guarda copia local del correo de este usuario (o usa solo archivos .pst, que no se tocan).".into());
    }
    super::kill_and_wait(&["OUTLOOK.EXE"]);
    let (mut done, mut failed) = (0, Vec::new());
    for f in &files {
        let name = f.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
        let new = old_ost_name(&name, |n| dir.join(n).exists());
        match super::rename_noted(f, &dir.join(&new)) {
            Ok(()) => done += 1,
            Err(e) => failed.push(format!("{name}: {e}")),
        }
    }
    if done == 0 {
        return Err(format!("{} ¿Sigue abierto Outlook? Ciérralo del todo y repite.", failed.join(" ")));
    }
    let mut msg = format!("{done} archivo(s) .ost apartados (ahora terminan en «.ost.viejo»; no se ha borrado nada). Abre Outlook: volverá a bajar el correo y puede tardar.");
    if !failed.is_empty() {
        msg.push_str(&format!(" No se pudo con: {}.", failed.join(" ")));
    }
    Ok(msg)
}

fn open_profiles() -> Result<String, String> {
    let (install, _, _) = office_paths();
    let cpl = format!(r"{install}\root\Office16\MLCFG32.CPL");
    if !install.is_empty() && std::path::Path::new(&cpl).exists() {
        std::process::Command::new("rundll32.exe").args(["shell32.dll,Control_RunDLL", &cpl]).spawn().map_err(|e| e.to_string())?;
    } else {
        std::process::Command::new("control.exe").arg("mlcfg32.cpl").spawn().map_err(|e| e.to_string())?;
    }
    Ok("En «Mostrar perfiles…» → «Agregar» se crea uno nuevo; marca «Solicitar un perfil» para poder volver al antiguo.".into())
}

/// Credenciales de Office en la salida de `cmdkey /list`.
pub fn office_targets(cmdkey: &str) -> Vec<String> {
    cmdkey
        .lines()
        .filter_map(|l| l.split_once(':').map(|(_, v)| v.trim()))
        .filter(|v| v.contains("MicrosoftOffice1"))
        .map(|v| v.split_once("target=").map(|(_, r)| r).unwrap_or(v).to_string())
        .collect()
}

fn clear_creds() -> Result<String, String> {
    let list = crate::ps::exec("cmdkey.exe", &["/list"])?;
    let targets = office_targets(&list);
    let mut n = 0;
    for t in &targets {
        if crate::ps::exec("cmdkey.exe", &[&format!("/delete:{t}")]).is_ok() {
            n += 1;
        }
    }
    Ok(format!("{n} credencial(es) de Office borradas. Abre Outlook e inicia sesión una vez."))
}

pub fn run(kind: &str, arg: &str) -> Option<Result<String, String>> {
    Some(match kind {
        "ol.addin.off" => set_addin(arg, false),
        "ol.addin.on" => set_addin(arg, true),
        "ol.repair" => repair(arg == "online"),
        "ol.profiles" => open_profiles(),
        "ol.creds" => clear_creds(),
        "ol.safe" => open_safe(arg),
        "ol.ost" => rebuild_ost(),
        _ => return None,
    })
}

pub fn title(kind: &str) -> Option<&'static str> {
    Some(match kind {
        "ol.addin.off" => "Outlook: desactivar un complemento",
        "ol.addin.on" => "Outlook: activar un complemento",
        "ol.repair" => "Reparar Office",
        "ol.creds" => "Borrar las credenciales de Office",
        "ol.safe" => "Abrir Office en modo seguro",
        "ol.ost" => "Outlook: apartar el archivo .ost para rehacerlo",
        _ => return None,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn tiempos_de_carga() {
        assert_eq!(typical_load_ms(&[3, 1000, 2000, 3000]), Some(2000));
        assert_eq!(typical_load_ms(&[800, 1200]), Some(1000));
        assert_eq!(typical_load_ms(&[]), None);
        assert_eq!(typical_load_ms(&[0, 0]), None);
    }

    #[test]
    fn complementos_lentos_y_archivos_grandes() {
        let raw = OutlookRaw {
            installed: true,
            version: "16.0.17928".into(),
            products: "O365BusinessRetail".into(),
            install_path: r"C:\Program Files\Microsoft Office".into(),
            data_files: vec![DataFile { path: r"C:\Users\x\AppData\Local\Microsoft\Outlook\a@b.ost".into(), size: 47 * 1024 * 1024 * 1024 }],
            addins: vec![
                Addin { prog_id: "Firma.Connect".into(), name: "Firma Corporativa".into(), key: r"HKCU\Software\Microsoft\Office\Outlook\Addins\Firma.Connect".into(), load_behavior: 3, load_times: vec![3800, 3700] },
                Addin { prog_id: "Rapido".into(), name: String::new(), key: r"HKCU\Software\Microsoft\Office\Outlook\Addins\Rapido".into(), load_behavior: 3, load_times: vec![50] },
            ],
            license_files: 2,
            ..Default::default()
        };
        let f = findings(&raw);
        assert!(f.iter().any(|x| x.level == "warn" && x.title.contains("a@b.ost")), "{f:?}");
        let slow: Vec<_> = f.iter().filter(|x| x.title.contains("tarda")).collect();
        assert_eq!(slow.len(), 1);
        assert!(slow[0].title.contains("Firma Corporativa") && slow[0].title.contains("3,"), "{}", slow[0].title);
        assert!(slow[0].fixes[0].id.starts_with("ol.addin.off:HKCU"));
    }

    #[test]
    fn sin_office_no_hay_nada_que_mirar() {
        let f = findings(&OutlookRaw::default());
        assert_eq!(f.len(), 1);
        assert_eq!(f[0].level, "info");
    }

    #[test]
    fn solo_toca_claves_de_complementos() {
        assert!(valid_addin_key(r"HKCU\Software\Microsoft\Office\Outlook\Addins\Firma.Connect"));
        assert!(valid_addin_key(r"HKLM\Software\WOW6432Node\Microsoft\Office\Outlook\Addins\X"));
        assert!(!valid_addin_key(r"HKLM\SYSTEM\CurrentControlSet\Services\X"));
        assert!(!valid_addin_key(r"HKCU\Software\Microsoft\Office\Outlook\Addins\..\..\Run"));
    }

    #[test]
    fn credenciales_de_office() {
        let out = "Destino actual: MicrosoftOffice16_Data:SSPI:ana@empresa.com\n    Tipo: Genérico\nDestino actual: WindowsLive:target=virtualapp/didlogical\nTarget: LegacyGeneric:target=MicrosoftOffice15_Data:orgid:ana@empresa.com\n";
        assert_eq!(office_targets(out), vec!["MicrosoftOffice16_Data:SSPI:ana@empresa.com", "MicrosoftOffice15_Data:orgid:ana@empresa.com"]);
    }

    #[test]
    fn argumentos_de_reparacion() {
        assert_eq!(repair_args("x64", "es-es", false), vec!["scenario=Repair", "platform=x64", "culture=es-es", "RepairType=QuickRepair", "DisplayLevel=True"]);
        let online = repair_args("X86", "en-US", true);
        assert!(online.contains(&"platform=x86".to_string()) && online.contains(&"culture=en-US".to_string()) && online.contains(&"RepairType=FullRepair".to_string()));
        // Un registro raro no se cuela en la línea de comandos.
        let raro = repair_args("arm; calc", "es-es & calc", false);
        assert!(raro.contains(&"platform=x64".to_string()) && raro.contains(&"culture=es-es".to_string()), "{raro:?}");
        assert!(!repair_args("x64", "", false).iter().any(|a| a.is_empty()));
    }

    #[test]
    fn nombre_del_ost_apartado() {
        assert_eq!(old_ost_name("ana@empresa.com.ost", |_| false), "ana@empresa.com.ost.viejo");
        assert_eq!(old_ost_name("a.ost", |n| n == "a.ost.viejo"), "a.ost.viejo2");
        assert_eq!(old_ost_name("a.ost", |n| n == "a.ost.viejo" || n == "a.ost.viejo2"), "a.ost.viejo3");
    }

    #[test]
    fn outlook_que_no_abre_ofrece_los_pasos_en_orden() {
        let raw = OutlookRaw {
            installed: true,
            install_path: r"C:\Program Files\Microsoft Office".into(),
            addins: vec![
                Addin { prog_id: "A.Lento".into(), name: "Lento".into(), key: r"HKCU\Software\Microsoft\Office\Outlook\Addins\A.Lento".into(), load_behavior: 3, load_times: vec![100] },
                Addin { prog_id: "B.Ok".into(), name: "Rápido".into(), key: r"HKLM\Software\Microsoft\Office\Outlook\Addins\B.Ok".into(), load_behavior: 3, load_times: vec![50] },
                Addin { prog_id: "C.Off".into(), name: "Apagado".into(), key: r"HKCU\Software\Microsoft\Office\Outlook\Addins\C.Off".into(), load_behavior: 0, load_times: vec![] },
            ],
            ..Default::default()
        };
        let ids: Vec<String> = findings(&raw).into_iter().flat_map(|f| f.fixes).map(|f| f.id).collect();
        for want in ["ol.safe:outlook", "ol.ost", "ol.profiles", "ol.safe:word", "ol.safe:excel", "ol.repair:quick", "ol.repair:online"] {
            assert!(ids.iter().any(|i| i == want), "falta {want}: {ids:?}");
        }
        // Un botón «Desactivar» por complemento activo y «Activar» para el apagado.
        assert!(ids.iter().filter(|i| i.starts_with("ol.addin.off:")).count() >= 2);
        assert!(ids.iter().any(|i| i.starts_with("ol.addin.on:HKCU")));
        // El .ost pide confirmación: dice que se vuelve a bajar el correo.
        let ost = findings(&raw).into_iter().flat_map(|f| f.fixes).find(|f| f.id == "ol.ost").unwrap();
        assert!(ost.confirm.unwrap().contains("vuelve a bajar"));
    }

    #[test]
    fn office_msi_lleva_a_programas() {
        let raw = OutlookRaw { installed: true, ..Default::default() };
        let f = findings(&raw);
        let msi = f.iter().find(|x| x.title.contains("MSI")).expect("falta el aviso de MSI");
        assert_eq!(msi.page, Some("uninstall"));
        assert!(!f.iter().flat_map(|x| &x.fixes).any(|x| x.id.starts_with("ol.repair")));
    }

    #[test]
    fn script_parses() {
        let e = crate::ps::parse_errors(SCRIPT);
        assert!(e.is_empty(), "{e}");
    }
}
