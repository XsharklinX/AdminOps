//! OneDrive y Teams que no sincronizan. Lo que suele romper OneDrive: rutas
//! demasiado largas, nombres que SharePoint no admite, archivos abiertos, copias
//! en conflicto y las carpetas protegidas (Escritorio, Documentos) a medias. De
//! Teams, la caché dañada y la versión clásica conviviendo con la nueva.

use crate::troubleshoot::{finding, fix, fix_confirm, Finding};
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};

/// SharePoint y OneDrive no admiten rutas de más de 400 caracteres.
pub const MAX_PATH: usize = 400;
/// No se recorre más que esto (una carpeta de OneDrive puede tener millones de archivos).
const MAX_FILES: usize = 200_000;
const MAX_TIME: Duration = Duration::from_secs(25);
/// OneDrive no sube archivos de más de 250 GB.
pub const MAX_FILE_BYTES: u64 = 250 * 1024 * 1024 * 1024;
/// Cuántos elementos renombra «Renombrarlos todos» como mucho de una vez.
const MAX_RENAMES: usize = 500;

/// Por qué OneDrive no subirá un archivo con ese nombre, si no lo hará.
pub fn bad_name(name: &str) -> Option<&'static str> {
    if name.starts_with("~$") || name.eq_ignore_ascii_case("desktop.ini") {
        return None; // temporales de Office y archivos de Windows: OneDrive los ignora
    }
    if name.chars().any(|c| "\"*:<>?/\\|".contains(c)) {
        return Some("lleva un carácter no permitido");
    }
    if name != name.trim_start() || name.ends_with(' ') {
        return Some("empieza o termina con un espacio");
    }
    if name.ends_with('.') {
        return Some("termina en punto");
    }
    let stem = name.split('.').next().unwrap_or(name).to_ascii_uppercase();
    let reserved = ["CON", "PRN", "AUX", "NUL"].contains(&stem.as_str()) || ((stem.starts_with("COM") || stem.starts_with("LPT")) && stem.len() == 4 && stem.as_bytes()[3].is_ascii_digit());
    if reserved {
        return Some("es un nombre reservado de Windows");
    }
    if name.to_ascii_lowercase().contains("_vti_") {
        return Some("contiene «_vti_», que SharePoint reserva");
    }
    if name.eq_ignore_ascii_case(".lock") || name.eq_ignore_ascii_case("forms") {
        return Some("es un nombre que SharePoint reserva");
    }
    None
}

/// Un nombre que OneDrive sí admite, lo más parecido al original.
pub fn safe_name(name: &str) -> String {
    let mut s: String = name.chars().map(|c| if "\"*:<>?/\\|".contains(c) { '_' } else { c }).collect();
    s = s.trim().trim_end_matches('.').trim().to_string();
    s = s.replace("_vti_", "_vti-");
    if s.is_empty() {
        s = "archivo".into();
    }
    if bad_name(&s).is_some() {
        // Nombres reservados: se les añade algo delante de la extensión.
        match s.split_once('.') {
            Some((a, b)) => s = format!("{a}_.{b}"),
            None => s.push('_'),
        }
    }
    s
}

/// ¿Es una copia en conflicto que OneDrive crea con el nombre del equipo («Informe-PC-01.docx»)?
pub fn conflict_copy(name: &str, computer: &str) -> bool {
    if computer.is_empty() {
        return false;
    }
    let stem = name.rsplit_once('.').map(|(a, _)| a).unwrap_or(name);
    stem.to_ascii_lowercase().ends_with(&format!("-{}", computer.to_ascii_lowercase()))
}

/// Qué impide subir un elemento.
#[derive(Debug, Clone, Copy, PartialEq)]
pub enum Cause {
    /// El nombre no vale (carácter no permitido, nombre reservado…): se renombra.
    Name,
    /// La ruta completa es demasiado larga: hay que acortarla a mano.
    LongPath,
    /// Pesa más de lo que admite OneDrive.
    TooBig,
}

#[derive(Debug, Clone, PartialEq)]
pub struct Problem {
    pub path: String,
    pub why: String,
    pub cause: Cause,
    /// Se puede renombrar solo (si no, hay que acortar a mano).
    pub renamable: bool,
}

#[derive(Debug, Default)]
pub struct Scan {
    pub roots: Vec<String>,
    pub files: usize,
    pub problems: Vec<Problem>,
    /// Archivos abiertos en Office ahora mismo.
    pub open: Vec<String>,
    pub conflicts: Vec<String>,
    pub truncated: bool,
}

/// Carpetas de OneDrive del usuario (personal y de empresa).
pub fn roots() -> Vec<PathBuf> {
    let mut out = Vec::new();
    let base = r"HKCU\Software\Microsoft\OneDrive\Accounts";
    for account in ["Personal", "Business1", "Business2", "Business3"] {
        if let Some(p) = crate::tweaks::registry::read_string(&format!(r"{base}\{account}"), "UserFolder") {
            let p = PathBuf::from(p);
            if p.is_dir() && !out.contains(&p) {
                out.push(p);
            }
        }
    }
    out
}

/// Recorre las carpetas de OneDrive buscando lo que no se subirá.
pub fn scan(roots: &[PathBuf], computer: &str) -> Scan {
    let started = Instant::now();
    let mut s = Scan { roots: roots.iter().map(|r| r.display().to_string()).collect(), ..Default::default() };
    let mut stack: Vec<PathBuf> = roots.to_vec();
    while let Some(dir) = stack.pop() {
        if s.files >= MAX_FILES || started.elapsed() > MAX_TIME {
            s.truncated = true;
            break;
        }
        let Ok(rd) = std::fs::read_dir(&dir) else { continue };
        for e in rd.flatten() {
            let path = e.path();
            let name = e.file_name().to_string_lossy().into_owned();
            let full = path.display().to_string();
            let is_dir = e.file_type().map(|t| t.is_dir()).unwrap_or(false);
            if is_dir {
                stack.push(path.clone());
            } else {
                s.files += 1;
            }
            if let Some(owner) = name.strip_prefix("~$") {
                // «~$forme.docx» al lado de «Informe.docx»: está abierto en Office.
                if let Some(real) = std::fs::read_dir(&dir).ok().and_then(|rd| rd.flatten().map(|x| x.file_name().to_string_lossy().into_owned()).find(|n| n.len() > 2 && n.ends_with(owner) && !n.starts_with("~$"))) {
                    s.open.push(dir.join(real).display().to_string());
                }
                continue;
            }
            if let Some(why) = bad_name(&name) {
                s.problems.push(Problem { path: full.clone(), why: why.into(), cause: Cause::Name, renamable: true });
            } else if full.chars().count() > MAX_PATH {
                s.problems.push(Problem { path: full.clone(), why: format!("ruta de {} caracteres (máximo {MAX_PATH})", full.chars().count()), cause: Cause::LongPath, renamable: false });
            } else if !is_dir && e.metadata().is_ok_and(|m| m.len() > MAX_FILE_BYTES) {
                let size = e.metadata().map(|m| m.len()).unwrap_or(0);
                s.problems.push(Problem { path: full.clone(), why: format!("pesa {} (OneDrive no sube archivos de más de 250 GB)", super::gb(size)), cause: Cause::TooBig, renamable: false });
            }
            if !is_dir && conflict_copy(&name, computer) {
                s.conflicts.push(full);
            }
        }
    }
    s
}

/// «Renombrar «a*b.txt»» con la confirmación que dice a qué nombre pasa.
fn rename_fix(p: &Problem) -> crate::troubleshoot::Fix {
    let name = Path::new(&p.path).file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
    let new = safe_name(&name);
    fix_confirm(format!("od.rename:{}", p.path), &format!("Renombrar «{name}»"), false, &format!("«{name}» ({}) pasará a llamarse «{new}». Queda en el Historial y se puede deshacer.", p.why))
}

fn short(path: &str, roots: &[String]) -> String {
    for r in roots {
        if let Some(rest) = path.strip_prefix(r.as_str()) {
            let name = Path::new(r).file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
            return format!("{name}{rest}");
        }
    }
    path.to_string()
}

/// Hallazgos a partir del recorrido y del estado de OneDrive y Teams.
pub fn findings(s: &Scan, running: bool, kfm_mixed: Option<String>, teams: &TeamsState) -> Vec<Finding> {
    let mut out = Vec::new();
    if s.roots.is_empty() {
        out.push(finding("info", "OneDrive no está configurado en este usuario", "No hay ninguna carpeta de OneDrive. Si se usa, inicia sesión desde el icono de la nube junto al reloj."));
    } else {
        if !running {
            out.push(finding("warn", "OneDrive no está abierto", "Sin OneDrive en marcha no se sincroniza nada. Ábrelo desde el menú Inicio o reinícialo.").fixes(vec![fix("od.start", "Abrir OneDrive", false)]));
        }
        if !s.problems.is_empty() {
            let mut detail = format!("{} archivo(s) o carpeta(s) que OneDrive no subirá:", s.problems.len());
            for p in s.problems.iter().take(6) {
                detail.push_str(&format!("\n· {} — {}", short(&p.path, &s.roots), p.why));
            }
            if s.problems.len() > 6 {
                detail.push_str(&format!("\n· y {} más", s.problems.len() - 6));
            }
            if s.problems.iter().any(|p| p.cause == Cause::LongPath) {
                detail.push_str(&format!("\nLas rutas de más de {MAX_PATH} caracteres no se renombran solas: hay que acortarlas. Dale un nombre más corto a alguna de las carpetas que la forman o sube el archivo a una carpeta de menos nivel."));
            }
            let renamable: Vec<&Problem> = s.problems.iter().filter(|p| p.renamable).collect();
            let mut fixes: Vec<_> = renamable.iter().take(3).map(|p| rename_fix(p)).collect();
            if renamable.len() > 3 {
                fixes.push(fix_confirm("od.rename.all", &format!("Renombrar los {}", renamable.len().min(MAX_RENAMES)), false, "Se renombrará cada elemento con el nombre corregido que se propone (los caracteres no permitidos pasan a «_»). Cada cambio queda en el Historial y se puede deshacer."));
            }
            if let Some(p) = s.problems.iter().find(|p| p.cause == Cause::LongPath) {
                fixes.push(fix(format!("reveal:{}", p.path), "Acortar la ruta: abrir su carpeta", false));
            }
            if let Some(p) = s.problems.iter().find(|p| p.cause == Cause::TooBig) {
                fixes.push(fix(format!("reveal:{}", p.path), "Abrir la carpeta del archivo grande", false));
            }
            out.push(finding("bad", format!("{} elemento(s) no se sincronizan", s.problems.len()), detail).fixes(fixes));
        }
        if !s.open.is_empty() {
            let names: Vec<String> = s.open.iter().take(4).map(|p| short(p, &s.roots)).collect();
            out.push(finding("info", format!("{} archivo(s) abiertos en Office", s.open.len()), format!("Se suben al cerrarlos: {}.", names.join(", "))));
        }
        if !s.conflicts.is_empty() {
            let names: Vec<String> = s.conflicts.iter().take(4).map(|p| short(p, &s.roots)).collect();
            out.push(finding("warn", format!("{} copia(s) en conflicto", s.conflicts.len()), format!("OneDrive guardó dos versiones del mismo archivo (la copia lleva el nombre del equipo): {}. Compáralas y quédate con una.", names.join(", "))).fixes(vec![fix(format!("reveal:{}", s.conflicts[0]), "Abrir la carpeta", false)]));
        }
        if let Some(m) = kfm_mixed {
            out.push(finding("warn", "Las carpetas protegidas están a medias", m));
        }
        if s.truncated {
            out.push(finding("info", "Revisión parcial", format!("Hay muchísimos archivos: se revisaron {} y se paró para no tardar. Lo encontrado es lo que hay en esos.", s.files)));
        }
        out.push(
            finding("info", "Si sigue sin sincronizar", "Primero, reiniciar OneDrive: se cierra y se abre de nuevo. Si no basta, restablecerlo no borra archivos, pero vuelve a comprobar todo desde cero (tarda un rato con muchas carpetas).").fixes(vec![
                fix("od.restart", "Reiniciar OneDrive", false),
                fix_confirm("od.reset", "Restablecer OneDrive", false, "OneDrive se cerrará, se restablecerá y volverá a abrirse. Los archivos no se borran, pero vuelve a sincronizar todo desde cero: tardará más y usará la red mientras compara cada carpeta."),
            ]),
        );
    }
    if teams.classic && teams.new_app {
        out.push(finding("warn", "Conviven Teams clásico y el nuevo", "El clásico ya no tiene soporte y a veces abre el que no toca o duplica avisos. Desinstala «Microsoft Teams (clásico)» desde Programas.").page("uninstall"));
    }
    if teams.classic || teams.new_app {
        out.push(
            finding("info", "Teams: caché", format!("Caché de Teams: {}. Si Teams no carga, se queda en blanco o no muestra mensajes nuevos, vaciarla lo arregla (se cierra Teams y se vuelve a abrir; no se pierden chats).", super::gb(teams.cache_bytes)))
                .fixes(vec![fix_confirm("teams.cache", "Reiniciar Teams vaciando su caché", false, "Teams se cerrará, se vaciará su caché y se volverá a abrir. Tardará un poco más en cargar esta vez y puede pedir iniciar sesión. No se pierden chats ni archivos.")]),
        );
    }
    if !out.iter().any(|f| f.level == "bad" || f.level == "warn") {
        out.insert(0, finding("ok", "OneDrive y Teams no muestran problemas", format!("{} archivo(s) revisados en {} carpeta(s) de OneDrive.", s.files, s.roots.len())));
    }
    out
}

#[derive(Debug, Default)]
pub struct TeamsState {
    pub classic: bool,
    pub new_app: bool,
    pub cache_bytes: u64,
}

fn dir_size(p: &Path, budget: &mut usize) -> u64 {
    let Ok(rd) = std::fs::read_dir(p) else { return 0 };
    let mut total = 0;
    for e in rd.flatten() {
        if *budget == 0 {
            break;
        }
        *budget -= 1;
        match e.file_type() {
            Ok(t) if t.is_dir() => total += dir_size(&e.path(), budget),
            Ok(_) => total += e.metadata().map(|m| m.len()).unwrap_or(0),
            Err(_) => {}
        }
    }
    total
}

/// Carpetas de caché de Teams (clásico y nuevo) del usuario.
fn teams_cache_dirs() -> Vec<PathBuf> {
    let Some(d) = crate::target_user::user_dirs() else { return vec![] };
    let classic = d.app_data.join(r"Microsoft\Teams");
    let mut out: Vec<PathBuf> = ["Cache", "blob_storage", "databases", "GPUCache", "IndexedDB", "Local Storage", "tmp", "Code Cache"].iter().map(|s| classic.join(s)).collect();
    out.push(d.local_app_data.join(r"Packages\MSTeams_8wekyb3d8bbwe\LocalCache\Microsoft\MSTeams"));
    out
}

fn teams_state() -> TeamsState {
    let Some(d) = crate::target_user::user_dirs() else { return TeamsState::default() };
    let mut budget = 50_000;
    TeamsState {
        classic: d.app_data.join(r"Microsoft\Teams").is_dir(),
        new_app: d.local_app_data.join(r"Packages\MSTeams_8wekyb3d8bbwe").is_dir(),
        cache_bytes: teams_cache_dirs().iter().map(|p| dir_size(p, &mut budget)).sum(),
    }
}

/// Escritorio y Documentos: si uno está en OneDrive y el otro no, la protección quedó a medias.
fn kfm_mixed(roots: &[PathBuf]) -> Option<String> {
    if roots.is_empty() {
        return None;
    }
    let key = r"HKCU\Software\Microsoft\Windows\CurrentVersion\Explorer\User Shell Folders";
    let names = [("Desktop", "Escritorio"), ("Personal", "Documentos"), ("My Pictures", "Imágenes")];
    let inside: Vec<(&str, bool)> = names
        .iter()
        .filter_map(|(v, label)| {
            let p = crate::tweaks::registry::read_string(key, v)?;
            Some((*label, roots.iter().any(|r| p.to_ascii_lowercase().starts_with(&r.display().to_string().to_ascii_lowercase()))))
        })
        .collect();
    let yes: Vec<&str> = inside.iter().filter(|(_, i)| *i).map(|(l, _)| *l).collect();
    let no: Vec<&str> = inside.iter().filter(|(_, i)| !*i).map(|(l, _)| *l).collect();
    (!yes.is_empty() && !no.is_empty()).then(|| format!("{} se guarda(n) en OneDrive y {} no. Lo que no está en OneDrive no tiene copia en la nube. Termina la protección desde OneDrive → Configuración → Sincronización y copia de seguridad.", yes.join(" y "), no.join(" y ")))
}

fn onedrive_running() -> bool {
    use sysinfo::{ProcessRefreshKind, ProcessesToUpdate, System};
    let mut sys = System::new();
    sys.refresh_processes_specifics(ProcessesToUpdate::All, true, ProcessRefreshKind::nothing());
    sys.processes().values().any(|p| p.name().to_string_lossy().eq_ignore_ascii_case("OneDrive.exe"))
}

pub fn check() -> Result<Vec<Finding>, String> {
    let roots = roots();
    let computer = std::env::var("COMPUTERNAME").unwrap_or_default();
    let s = scan(&roots, &computer);
    Ok(findings(&s, onedrive_running(), kfm_mixed(&roots), &teams_state()))
}

fn onedrive_exe() -> Option<PathBuf> {
    let d = crate::target_user::user_dirs()?;
    [d.local_app_data.join(r"Microsoft\OneDrive\OneDrive.exe"), PathBuf::from(r"C:\Program Files\Microsoft OneDrive\OneDrive.exe"), PathBuf::from(r"C:\Program Files (x86)\Microsoft OneDrive\OneDrive.exe")].into_iter().find(|p| p.is_file())
}

/// Renombra un elemento de OneDrive al nombre corregido. Solo si está dentro de una carpeta de OneDrive y su
/// nombre sigue sin valer: no se renombra nada que no sea lo que se mostró.
fn rename_in(roots: &[PathBuf], path: &str) -> Result<String, String> {
    let p = Path::new(path);
    let inside = roots.iter().any(|r| p.starts_with(r) && p != r.as_path()) && !p.components().any(|c| matches!(c, std::path::Component::ParentDir));
    if !inside || !p.exists() {
        return Err("Solo se renombra lo que está dentro de OneDrive.".into());
    }
    let name = p.file_name().map(|n| n.to_string_lossy().into_owned()).ok_or("Ruta sin nombre.")?;
    if bad_name(&name).is_none() {
        return Err(format!("«{name}» ya no tiene problema con el nombre."));
    }
    let new = safe_name(&name);
    let target = p.with_file_name(&new);
    if target.exists() {
        return Err(format!("Ya existe «{new}» en esa carpeta: renómbralo a mano."));
    }
    super::rename_noted(p, &target)?;
    Ok(format!("«{name}» ahora se llama «{new}»."))
}

fn rename(path: &str) -> Result<String, String> {
    rename_in(&roots(), path)
}

/// Renombra de una vez todo lo que se puede (lo más hondo primero: al renombrar una carpeta cambian las
/// rutas de lo que lleva dentro). Si algo falla, el resto sigue.
fn rename_all() -> Result<String, String> {
    let roots = roots();
    let s = scan(&roots, "");
    let mut todo: Vec<String> = s.problems.iter().filter(|p| p.renamable).map(|p| p.path.clone()).collect();
    todo.sort_by_key(|p| std::cmp::Reverse(Path::new(p).components().count()));
    let more = todo.len().saturating_sub(MAX_RENAMES);
    todo.truncate(MAX_RENAMES);
    if todo.is_empty() {
        return Err("No hay nada que renombrar: ya no se encuentra ningún nombre con problema.".into());
    }
    let (mut done, mut failed) = (0, Vec::new());
    for p in &todo {
        match rename_in(&roots, p) {
            Ok(_) => done += 1,
            Err(e) => failed.push(e),
        }
    }
    if done == 0 {
        return Err(failed.into_iter().next().unwrap_or_default());
    }
    let mut msg = format!("{done} elemento(s) renombrados. Se pueden deshacer desde el Historial.");
    if !failed.is_empty() {
        msg.push_str(&format!(" {} no se pudieron renombrar (primero: {}).", failed.len(), failed[0]));
    }
    if more > 0 {
        msg.push_str(&format!(" Quedan {more} más: vuelve a pulsar para seguir."));
    }
    if s.truncated {
        msg.push_str(" La revisión quedó a medias por el tamaño de la carpeta: puede haber más.");
    }
    Ok(msg)
}

/// Qué Teams hay que volver a abrir.
#[derive(Debug, PartialEq)]
enum TeamsApp {
    New,
    Classic,
}

/// El nuevo si está instalado (y su acceso directo existe); si no, el clásico.
fn teams_to_open(new_installed: bool, new_alias: bool, classic_exe: bool) -> Option<TeamsApp> {
    if new_installed && new_alias {
        Some(TeamsApp::New)
    } else if classic_exe {
        Some(TeamsApp::Classic)
    } else {
        None
    }
}

/// Vuelve a abrir Teams como el usuario con la sesión abierta (no como administrador: así ni arranca).
fn reopen_teams() -> bool {
    let Some(d) = crate::target_user::user_dirs() else { return false };
    let alias = d.local_app_data.join(r"Microsoft\WindowsApps\ms-teams.exe");
    let classic = d.local_app_data.join(r"Microsoft\Teams\Update.exe");
    let pick = teams_to_open(d.local_app_data.join(r"Packages\MSTeams_8wekyb3d8bbwe").is_dir(), alias.is_file(), classic.is_file());
    match pick {
        Some(TeamsApp::New) => crate::shellopen::run_as_user_visible(&alias.display().to_string(), "").is_ok(),
        Some(TeamsApp::Classic) => crate::shellopen::run_as_user_visible(&classic.display().to_string(), "--processStart Teams.exe").is_ok(),
        None => false,
    }
}

/// Cierra OneDrive y lo vuelve a abrir (sin restablecer nada).
fn restart_onedrive() -> Result<String, String> {
    let exe = onedrive_exe().ok_or("No se encuentra OneDrive.")?.display().to_string();
    crate::shellopen::run_as_user(&exe, "/shutdown")?;
    for _ in 0..30 {
        std::thread::sleep(Duration::from_millis(500));
        if !onedrive_running() {
            break;
        }
    }
    crate::shellopen::run_as_user(&exe, "/background")?;
    Ok("OneDrive reiniciado: en unos segundos vuelve a comprobar lo pendiente.".into())
}

pub fn run(kind: &str, arg: &str) -> Option<Result<String, String>> {
    Some(match kind {
        "od.rename" => rename(arg),
        "od.rename.all" => rename_all(),
        "od.restart" => restart_onedrive(),
        "od.start" => onedrive_exe().ok_or_else(|| "No se encuentra OneDrive.".to_string()).and_then(|exe| crate::shellopen::run_as_user(&exe.display().to_string(), "/background")).map(|()| "OneDrive abierto.".into()),
        "od.reset" => (|| {
            let exe = onedrive_exe().ok_or("No se encuentra OneDrive.")?.display().to_string();
            crate::shellopen::run_as_user(&exe, "/reset")?;
            std::thread::sleep(Duration::from_secs(8));
            crate::shellopen::run_as_user(&exe, "")?;
            Ok("OneDrive restablecido: vuelve a comprobar los archivos (puede tardar).".into())
        })(),
        "teams.cache" => {
            super::kill_and_wait(&["ms-teams.exe", "Teams.exe"]);
            let mut freed = 0u64;
            for d in teams_cache_dirs() {
                let mut budget = 200_000;
                freed += dir_size(&d, &mut budget);
                let _ = std::fs::remove_dir_all(&d);
            }
            if reopen_teams() {
                Ok(format!("Caché de Teams vaciada ({}) y Teams vuelto a abrir: la primera carga tarda un poco.", super::gb(freed)))
            } else {
                Ok(format!("Caché de Teams vaciada ({}). No se pudo abrir Teams solo: ábrelo desde el menú Inicio.", super::gb(freed)))
            }
        }
        _ => return None,
    })
}

pub fn title(kind: &str) -> Option<&'static str> {
    Some(match kind {
        "od.rename" => "OneDrive: renombrar un archivo que no se subía",
        "od.rename.all" => "OneDrive: renombrar los archivos que no se subían",
        "od.restart" => "Reiniciar OneDrive",
        "od.reset" => "Restablecer OneDrive",
        "teams.cache" => "Reiniciar Teams vaciando su caché",
        _ => return None,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn nombres_que_onedrive_no_admite() {
        assert!(bad_name("Presupuesto*.xlsx").is_some());
        assert!(bad_name(" informe.docx").is_some());
        assert!(bad_name("informe.docx ").is_some());
        assert!(bad_name("notas.").is_some());
        assert!(bad_name("CON.txt").is_some());
        assert!(bad_name("com1").is_some());
        assert!(bad_name("_vti_cnf").is_some());
        assert!(bad_name("Informe final (copia) [2].docx").is_none());
        assert!(bad_name("~$forme.docx").is_none());
        assert!(bad_name("desktop.ini").is_none());
        assert!(bad_name("Comida.txt").is_none());
    }

    #[test]
    fn nombre_seguro() {
        assert_eq!(safe_name("Presupuesto*.xlsx"), "Presupuesto_.xlsx");
        assert_eq!(safe_name(" informe.docx  "), "informe.docx");
        assert_eq!(safe_name("notas..."), "notas");
        assert_eq!(safe_name("CON.txt"), "CON_.txt");
        assert!(bad_name(&safe_name("a<b>:c")).is_none());
    }

    #[test]
    fn copias_en_conflicto() {
        assert!(conflict_copy("Informe-PC-CONTA-01.docx", "PC-CONTA-01"));
        assert!(!conflict_copy("Informe.docx", "PC-CONTA-01"));
        assert!(!conflict_copy("Informe-PC.docx", ""));
    }

    #[test]
    fn recorre_y_encuentra_lo_que_no_sube() {
        let dir = std::env::temp_dir().join(format!("adminops-od-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(dir.join("sub")).unwrap();
        std::fs::write(dir.join("bien.txt"), "x").unwrap();
        // Windows no deja crear «CON.txt»: se prueba con otro nombre que SharePoint rechaza.
        std::fs::write(dir.join("sub").join("_vti_notas.txt"), "x").unwrap();
        std::fs::write(dir.join("Informe.docx"), "x").unwrap();
        std::fs::write(dir.join("~$forme.docx"), "x").unwrap();
        std::fs::write(dir.join("Plan-PC-01.xlsx"), "x").unwrap();
        let s = scan(std::slice::from_ref(&dir), "PC-01");
        assert_eq!(s.problems.len(), 1, "{:?}", s.problems);
        assert!(s.problems[0].path.ends_with("_vti_notas.txt"));
        assert_eq!(s.open.len(), 1);
        assert_eq!(s.conflicts.len(), 1);
        let f = findings(&s, true, None, &TeamsState::default());
        assert!(f.iter().any(|x| x.level == "bad" && x.fixes.iter().any(|y| y.id.starts_with("od.rename:"))));
        // Renombrar propone el nombre nuevo y pide confirmación.
        let rn = f.iter().flat_map(|x| &x.fixes).find(|y| y.id.starts_with("od.rename:")).unwrap();
        assert!(rn.confirm.as_deref().unwrap().contains("_vti-notas.txt"), "{:?}", rn.confirm);
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn renombrar_se_puede_deshacer_y_no_sale_de_onedrive() {
        let dir = std::env::temp_dir().join(format!("adminops-od-rn-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(dir.join("_vti_carpeta")).unwrap();
        std::fs::write(dir.join("_vti_carpeta").join("_vti_a.txt"), "x").unwrap();
        std::fs::write(dir.join("fuera.txt"), "x").unwrap();
        let roots = vec![dir.clone()];
        let _ = crate::fixes::take_backups();
        // Lo más hondo primero.
        let file = dir.join("_vti_carpeta").join("_vti_a.txt");
        rename_in(&roots, &file.display().to_string()).unwrap();
        rename_in(&roots, &dir.join("_vti_carpeta").display().to_string()).unwrap();
        assert!(dir.join("_vti-carpeta").join("_vti-a.txt").is_file());
        // Lo que no tiene problema, la propia carpeta de OneDrive y lo de fuera no se tocan.
        assert!(rename_in(&roots, &dir.join("fuera.txt").display().to_string()).is_err());
        assert!(rename_in(&roots, &dir.display().to_string()).is_err());
        assert!(rename_in(&[dir.join("otra")], &dir.join("fuera.txt").display().to_string()).is_err());
        assert!(rename_in(&roots, &format!(r"{}\_vti-carpeta\..\fuera.txt", dir.display())).is_err());
        // Deshacer en orden inverso devuelve los nombres.
        let backups = crate::fixes::take_backups();
        assert_eq!(backups.len(), 2);
        for b in backups.iter().rev() {
            if let crate::tweaks::journal::Backup::FileRename { from, to } = b {
                crate::fixes::undo_rename(from, to).unwrap();
            }
        }
        assert!(file.is_file());
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn muchos_nombres_ofrecen_renombrarlos_todos() {
        let problems = (0..5).map(|i| Problem { path: format!(r"C:\OneDrive\_vti_{i}.txt"), why: "x".into(), cause: Cause::Name, renamable: true }).collect();
        let s = Scan { roots: vec![r"C:\OneDrive".into()], problems, ..Default::default() };
        let f = findings(&s, true, None, &TeamsState::default());
        let ids: Vec<&str> = f.iter().flat_map(|x| &x.fixes).map(|y| y.id.as_str()).collect();
        assert!(ids.contains(&"od.rename.all") && ids.contains(&"od.restart") && ids.contains(&"od.reset"), "{ids:?}");
        let reset = f.iter().flat_map(|x| &x.fixes).find(|y| y.id == "od.reset").unwrap();
        assert!(reset.confirm.as_deref().unwrap().contains("sincronizar todo"));
    }

    #[test]
    fn que_teams_se_vuelve_a_abrir() {
        assert_eq!(teams_to_open(true, true, true), Some(TeamsApp::New));
        assert_eq!(teams_to_open(true, false, true), Some(TeamsApp::Classic));
        assert_eq!(teams_to_open(false, true, false), None);
        assert_eq!(teams_to_open(false, false, true), Some(TeamsApp::Classic));
    }
}
