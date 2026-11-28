//! «¿Qué está llenando el disco?»: un mapa rápido de las carpetas grandes del usuario de la sesión y del
//! sistema, y lo que se puede borrar de ellas (Descargas viejas, instaladores, Windows.old, caché de Teams,
//! papelera).
//!
//! * El mapa se mide en segundo plano, en paralelo, sin entrar en enlaces ni uniones (reparse points) ni
//!   contar lo que solo está en la nube, y con un tope de tiempo: lo que no da tiempo a medir se marca
//!   «al menos».
//! * Lo borrable lo decide el Rust: la interfaz solo puede pedir rutas que este módulo vuelve a encontrar
//!   como candidatas (nunca una ruta cualquiera), y lo de Descargas va a la papelera (solo lo que cabe en ella; si
//!   Descargas es un enlace, no se mira).

use super::recycle::{is_reparse, link_state, send_to_recycle_bin, ToRecycle};
use super::{list_dir, now, RawEntry};
use rayon::prelude::*;
use serde::Serialize;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, Instant};

/// Lo máximo que se tarda en medir el mapa entero.
const MAP_BUDGET: Duration = Duration::from_secs(40);
/// Lo máximo que se tarda en mirar Descargas.
const DOWNLOADS_BUDGET: Duration = Duration::from_secs(20);
/// Descargas sin tocar desde hace más de estos días.
const OLD_DAYS: u64 = 90;
/// Lo que se enseña en el mapa de cada grupo antes de juntar el resto en «Otros».
const MAP_KEEP: usize = 10;
/// Por debajo de esta parte del grupo, una carpeta se junta en «Otros».
const MAP_MIN_SHARE: f64 = 0.01;
/// Archivos y carpetas que se pueden borrar de una vez.
const MAX_DELETE: usize = 500;

/// Tope de tiempo compartido y aviso de que algo se quedó a medias.
struct Budget {
    deadline: Instant,
    cut: AtomicBool,
}

impl Budget {
    fn new(span: Duration) -> Self {
        Budget { deadline: Instant::now() + span, cut: AtomicBool::new(false) }
    }

    /// ¿Se acabó el tiempo? Si sí, lo que se esté midiendo queda marcado como incompleto.
    fn expired(&self) -> bool {
        if Instant::now() >= self.deadline {
            self.cut.store(true, Ordering::Relaxed);
            true
        } else {
            false
        }
    }

    /// ¿Ya pasó el tiempo? Lo que acabó antes de esto está medido entero.
    fn past(&self) -> bool {
        Instant::now() >= self.deadline
    }

    fn was_cut(&self) -> bool {
        self.cut.load(Ordering::Relaxed)
    }
}

/// ¿Se debe contar este elemento? No: enlaces, uniones y lo que solo está en la nube (leerlo lo descargaría).
fn counts(e: &RawEntry) -> bool {
    !e.is_reparse && !e.is_cloud
}

/// Tamaño de una carpeta en disco y el cambio más reciente de lo que hay dentro (segundos desde 1970).
fn size_and_newest(path: &Path, b: &Budget) -> (u64, u64) {
    if b.expired() {
        return (0, 0);
    }
    let Some(entries) = list_dir(path) else { return (0, 0) };
    let mut size = 0u64;
    let mut newest = 0u64;
    let mut dirs = Vec::new();
    for e in entries {
        if !counts(&e) {
            continue;
        }
        if e.is_dir {
            dirs.push(path.join(&e.name));
        } else {
            size += e.size;
            newest = newest.max(e.modified);
        }
    }
    let inner: Vec<(u64, u64)> = dirs.par_iter().map(|d| size_and_newest(d, b)).collect();
    for (s, n) in inner {
        size += s;
        newest = newest.max(n);
    }
    (size, newest)
}

fn dir_size(path: &Path, b: &Budget) -> u64 {
    size_and_newest(path, b).0
}

/// Tamaño de una ruta: carpeta entera (sin enlaces) o archivo suelto. 0 si no existe o es un enlace.
fn path_size(path: &Path, b: &Budget) -> u64 {
    let Ok(meta) = std::fs::symlink_metadata(path) else { return 0 };
    if is_reparse(&meta) {
        return 0;
    }
    if meta.is_dir() {
        dir_size(path, b)
    } else {
        meta.len()
    }
}

// ---------- El mapa ----------

#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct FillItem {
    pub name: String,
    pub size: u64,
    /// No dio tiempo a medirlo entero: es «al menos» esto.
    pub partial: bool,
    /// Es la suma de las carpetas pequeñas.
    pub other: bool,
}

#[derive(Serialize, Default, Debug)]
#[serde(rename_all = "camelCase")]
pub struct FillGroup {
    pub total: u64,
    pub items: Vec<FillItem>,
}

#[derive(Serialize, Default, Debug)]
#[serde(rename_all = "camelCase")]
pub struct FillMap {
    pub user: FillGroup,
    pub system: FillGroup,
    pub seconds: f64,
    /// Algo no se midió entero por el tope de tiempo.
    pub partial: bool,
}

/// Lo que se mide de cada cosa del mapa: una o varias rutas que suman un solo nombre.
struct Task {
    system: bool,
    name: String,
    paths: Vec<PathBuf>,
}

fn profile_friendly(name: &str) -> String {
    match name.to_ascii_lowercase().as_str() {
        "documents" => "Documentos".into(),
        "desktop" => "Escritorio".into(),
        "downloads" => "Descargas".into(),
        "pictures" => "Imágenes".into(),
        "videos" => "Vídeos".into(),
        "music" => "Música".into(),
        n if n.starts_with("onedrive") => "OneDrive (lo que está en el disco)".into(),
        _ => name.to_string(),
    }
}

/// Carpetas del perfil del usuario: cada una por separado, y AppData abierta en Local y Roaming.
fn user_tasks(profile: &Path) -> Vec<Task> {
    let mut tasks = Vec::new();
    let mut loose = Vec::new();
    for e in list_dir(profile).unwrap_or_default() {
        if !counts(&e) {
            continue;
        }
        let p = profile.join(&e.name);
        if !e.is_dir {
            loose.push(p);
        } else if e.name.eq_ignore_ascii_case("AppData") {
            for sub in list_dir(&p).unwrap_or_default().into_iter().filter(|s| counts(s) && s.is_dir) {
                let label = format!("AppData\\{}", sub.name);
                tasks.push(Task { system: false, name: label, paths: vec![p.join(&sub.name)] });
            }
            // Archivos sueltos dentro de AppData: casi nada, se ignoran.
        } else {
            tasks.push(Task { system: false, name: profile_friendly(&e.name), paths: vec![p] });
        }
    }
    if !loose.is_empty() {
        tasks.push(Task { system: false, name: "Archivos sueltos del perfil".into(), paths: loose });
    }
    tasks
}

/// El sistema: Windows, programas, datos de programas, Windows.old, papelera, otros perfiles y archivos de
/// sistema; y lo demás que cuelga de la raíz de la unidad.
fn system_tasks(profile: &Path) -> Vec<Task> {
    let var = |name: &str, default: &str| PathBuf::from(std::env::var(name).unwrap_or_else(|_| default.into()));
    let drive = std::env::var("SystemDrive").unwrap_or_else(|_| "C:".into());
    let root = PathBuf::from(format!("{drive}\\"));
    let windows = var("SystemRoot", r"C:\Windows");
    let programs = var("ProgramFiles", r"C:\Program Files");
    let programs86 = var("ProgramFiles(x86)", r"C:\Program Files (x86)");
    let data = var("ProgramData", r"C:\ProgramData");
    let users = root.join("Users");
    let mut tasks = vec![
        Task { system: true, name: "Windows".into(), paths: vec![windows.clone()] },
        Task { system: true, name: "Archivos de programa".into(), paths: vec![programs.clone(), programs86.clone()] },
        Task { system: true, name: "Datos de programas (ProgramData)".into(), paths: vec![data.clone()] },
        Task { system: true, name: "Windows.old".into(), paths: vec![root.join("Windows.old")] },
        Task { system: true, name: "Papelera de reciclaje".into(), paths: vec![root.join("$Recycle.Bin")] },
        Task {
            system: true,
            name: "Archivos de hibernación y paginación".into(),
            paths: ["hiberfil.sys", "pagefile.sys", "swapfile.sys"].iter().map(|f| root.join(f)).collect(),
        },
    ];
    // Los demás perfiles de usuario (el de la sesión ya está en su grupo).
    let mine = profile.file_name().map(|n| n.to_string_lossy().to_ascii_lowercase());
    let others: Vec<PathBuf> = list_dir(&users)
        .unwrap_or_default()
        .into_iter()
        .filter(|e| counts(e) && e.is_dir && Some(e.name.to_ascii_lowercase()) != mine)
        .map(|e| users.join(&e.name))
        .collect();
    if !others.is_empty() {
        tasks.push(Task { system: true, name: "Otros perfiles de usuario".into(), paths: others });
    }
    // El resto de la raíz.
    let known: Vec<String> = [&windows, &programs, &programs86, &data]
        .iter()
        .filter_map(|p| p.file_name().map(|n| n.to_string_lossy().to_ascii_lowercase()))
        .chain(["users", "$recycle.bin", "windows.old", "system volume information", "recovery"].iter().map(|s| s.to_string()))
        .collect();
    for e in list_dir(&root).unwrap_or_default() {
        if counts(&e) && e.is_dir && !known.contains(&e.name.to_ascii_lowercase()) {
            tasks.push(Task { system: true, name: format!("{drive}\\{}", e.name), paths: vec![root.join(&e.name)] });
        }
    }
    tasks
}

/// Ordena de mayor a menor y junta las carpetas pequeñas en «Otros».
fn fold(mut items: Vec<FillItem>) -> FillGroup {
    items.retain(|i| i.size > 0);
    items.sort_by(|a, b| b.size.cmp(&a.size).then_with(|| a.name.cmp(&b.name)));
    let total: u64 = items.iter().map(|i| i.size).sum();
    if total == 0 {
        return FillGroup::default();
    }
    let mut keep = Vec::new();
    let mut rest = FillItem { name: "Otros".into(), size: 0, partial: false, other: true };
    for i in items {
        if keep.len() < MAP_KEEP && (i.size as f64) / (total as f64) >= MAP_MIN_SHARE {
            keep.push(i);
        } else {
            rest.size += i.size;
            rest.partial |= i.partial;
        }
    }
    if rest.size > 0 {
        keep.push(rest);
    }
    FillGroup { total, items: keep }
}

fn build_map(tasks: Vec<Task>, budget: &Budget) -> (FillGroup, FillGroup) {
    let measured: Vec<(bool, FillItem)> = tasks
        .par_iter()
        .map(|t| {
            let size: u64 = t.paths.iter().map(|p| path_size(p, budget)).sum();
            (t.system, FillItem { name: t.name.clone(), size, partial: budget.past() && size > 0, other: false })
        })
        .collect();
    let (system, user): (Vec<_>, Vec<_>) = measured.into_iter().partition(|(s, _)| *s);
    (fold(user.into_iter().map(|(_, i)| i).collect()), fold(system.into_iter().map(|(_, i)| i).collect()))
}

/// El mapa del disco: lo del usuario de la sesión y lo del sistema. Va en un hilo aparte (no bloquea la
/// interfaz) y para a los 40 s con lo que haya medido.
#[tauri::command(async)]
pub fn space_fill_map() -> FillMap {
    let start = Instant::now();
    let budget = Budget::new(MAP_BUDGET);
    let user = crate::target_user::user_dirs();
    let profile = user.as_ref().map(|u| u.profile.clone()).unwrap_or_default();
    let mut tasks = if profile.as_os_str().is_empty() { Vec::new() } else { user_tasks(&profile) };
    tasks.extend(system_tasks(&profile));
    let (user, system) = build_map(tasks, &budget);
    FillMap { user, system, seconds: start.elapsed().as_secs_f64(), partial: budget.was_cut() }
}

// ---------- Lo que se puede borrar ----------

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Candidate {
    /// Clave estable para la interfaz.
    pub key: &'static str,
    pub name: String,
    pub detail: String,
    pub size: u64,
    /// Limpieza del catálogo que lo vacía (`cleanup.toml`); sin ella es una lista para revisar antes.
    pub tweak: Option<&'static str>,
    /// Cuántos elementos hay (solo en las listas para revisar).
    pub count: u64,
    pub partial: bool,
}

#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ReviewItem {
    pub path: String,
    pub name: String,
    pub size: u64,
    /// Último cambio (segundos desde 1970).
    pub modified: u64,
    pub dir: bool,
}

/// Las extensiones de instaladores que se ofrecen aparte.
fn is_installer(name: &str) -> bool {
    matches!(name.rsplit_once('.').map(|(_, e)| e.to_ascii_lowercase()).as_deref(), Some("msi" | "exe" | "msix" | "msp" | "appx"))
}

/// Lo de `downloads` sin tocar en más de 90 días: `(instaladores, el resto)`. Sin enlaces ni lo que solo está
/// en la nube. Una carpeta cuenta por su cambio más reciente de dentro.
fn old_downloads(downloads: &Path, now_secs: u64, b: &Budget) -> (Vec<ReviewItem>, Vec<ReviewItem>) {
    let cutoff = now_secs.saturating_sub(OLD_DAYS * 24 * 3600);
    let mut installers = Vec::new();
    let mut rest = Vec::new();
    for e in list_dir(downloads).unwrap_or_default() {
        if !counts(&e) || e.name.eq_ignore_ascii_case("desktop.ini") {
            continue;
        }
        let path = downloads.join(&e.name);
        let (size, modified) = if e.is_dir { size_and_newest(&path, b) } else { (e.size, e.modified) };
        if modified == 0 || modified >= cutoff {
            continue;
        }
        let item = ReviewItem { path: path.display().to_string(), name: e.name.clone(), size, modified, dir: e.is_dir };
        if !e.is_dir && is_installer(&e.name) {
            installers.push(item);
        } else {
            rest.push(item);
        }
    }
    let by_size = |v: &mut Vec<ReviewItem>| v.sort_by(|a, b| b.size.cmp(&a.size).then_with(|| a.name.cmp(&b.name)));
    by_size(&mut installers);
    by_size(&mut rest);
    (installers, rest)
}

/// Por qué no se mira Descargas cuando es un enlace o una unión.
const DOWNLOADS_LINK: &str = "La carpeta Descargas de este usuario es un enlace a otro sitio: desde aquí no se lista ni se borra nada de ella.";

/// La carpeta Descargas del usuario de la sesión. `Ok(None)`: no hay. `Err`: es un enlace o una unión (no se sigue).
fn downloads_at(profile: &Path) -> Result<Option<PathBuf>, String> {
    let p = profile.join("Downloads");
    match link_state(&p) {
        None => Ok(None),
        Some(true) => Err(DOWNLOADS_LINK.into()),
        Some(false) => Ok(p.is_dir().then_some(p)),
    }
}

fn downloads_dir() -> Result<Option<PathBuf>, String> {
    match crate::target_user::user_dirs() {
        Some(u) => downloads_at(&u.profile),
        None => Ok(None),
    }
}

/// La caché de Teams (el nuevo y el clásico) del usuario de la sesión.
fn teams_paths() -> Vec<PathBuf> {
    let Some(u) = crate::target_user::user_dirs() else { return Vec::new() };
    let mut out = vec![u.local_app_data.join(r"Packages\MSTeams_8wekyb3d8bbwe\LocalCache")];
    let classic = u.app_data.join(r"Microsoft\Teams");
    for s in ["Cache", "blob_storage", "Code Cache", "GPUCache", "databases", "IndexedDB", "Local Storage", "tmp", r"Service Worker\CacheStorage"] {
        out.push(classic.join(s));
    }
    out.retain(|p| p.is_dir());
    out
}

/// Qué se puede borrar y cuánto libera cada cosa. Mide de verdad (no estima).
#[tauri::command(async)]
pub fn space_fill_candidates() -> Vec<Candidate> {
    let drive = std::env::var("SystemDrive").unwrap_or_else(|_| "C:".into());
    let budget = Budget::new(MAP_BUDGET);
    let mut out = Vec::new();

    let dl = match downloads_dir() {
        Ok(dl) => dl,
        Err(why) => {
            // Ni se lista ni se borra: se explica en su lugar.
            out.push(Candidate { key: "downloads-link", name: "Descargas".into(), detail: why, size: 0, tweak: None, count: 0, partial: false });
            None
        }
    };
    if let Some(dl) = dl {
        let (installers, rest) = old_downloads(&dl, now(), &Budget::new(DOWNLOADS_BUDGET));
        let sum = |v: &[ReviewItem]| v.iter().map(|i| i.size).sum::<u64>();
        if !rest.is_empty() {
            out.push(Candidate {
                key: "old-downloads",
                name: "Descargas de más de 90 días".into(),
                detail: "Lo que no se ha tocado en tres meses. Se enseña la lista para revisar antes de borrar nada; va a la papelera.".into(),
                size: sum(&rest),
                tweak: None,
                count: rest.len() as u64,
                partial: false,
            });
        }
        if !installers.is_empty() {
            out.push(Candidate {
                key: "old-installers",
                name: "Instaladores viejos de Descargas".into(),
                detail: "Programas de instalación (.msi, .exe) de hace más de 90 días. Se enseña la lista antes de borrar; va a la papelera.".into(),
                size: sum(&installers),
                tweak: None,
                count: installers.len() as u64,
                partial: false,
            });
        }
    }

    let teams: u64 = teams_paths().iter().map(|p| dir_size(p, &budget)).sum();
    if teams > 0 {
        out.push(Candidate {
            key: "teams-cache",
            name: "Caché de Teams (nuevo y clásico)".into(),
            detail: "Lo que Teams vuelve a descargar solo. Teams tiene que estar cerrado; puede pedir iniciar sesión otra vez.".into(),
            size: teams,
            tweak: Some("cleanup.teams-cache"),
            count: 0,
            partial: false,
        });
    }

    let old = dir_size(&PathBuf::from(format!("{drive}\\Windows.old")), &budget);
    if old > 0 {
        out.push(Candidate {
            key: "windows-old",
            name: "Windows.old".into(),
            detail: "La versión anterior de Windows. Al quitarla ya no se puede volver a ella. Pide administrador y tarda unos minutos.".into(),
            size: old,
            tweak: Some("cleanup.windows-old"),
            count: 0,
            partial: false,
        });
    }

    // Solo la papelera del usuario de la sesión (`$Recycle.Bin\<SID>`): es la que vacía `cleanup.recycle-bin`.
    let sid = crate::target_user::get().map(|t| t.sid.as_str()).or_else(crate::target_user::own_sid);
    let bin = sid.map(|sid| dir_size(&PathBuf::from(format!("{drive}\\$Recycle.Bin\\{sid}")), &budget)).unwrap_or(0);
    if bin > 0 {
        out.push(Candidate {
            key: "recycle-bin",
            name: "Papelera de reciclaje".into(),
            detail: "Lo que se borró y aún se podía recuperar. Al vaciarla no hay vuelta atrás.".into(),
            size: bin,
            tweak: Some("cleanup.recycle-bin"),
            count: 0,
            partial: false,
        });
    }
    let cut = budget.was_cut();
    for c in &mut out {
        c.partial = cut && c.tweak.is_some();
    }
    out.sort_by(|a, b| b.size.cmp(&a.size));
    out
}

/// La lista para revisar de «old-downloads» o «old-installers», de mayor a menor.
#[tauri::command(async)]
pub fn space_fill_review(key: String) -> Result<Vec<ReviewItem>, String> {
    let dl = downloads_dir()?.ok_or("No se encontró la carpeta Descargas.")?;
    let (installers, rest) = old_downloads(&dl, now(), &Budget::new(DOWNLOADS_BUDGET));
    match key.as_str() {
        "old-downloads" => Ok(rest),
        "old-installers" => Ok(installers),
        _ => Err("Lista desconocida.".into()),
    }
}

/// Lo que se fue a la papelera y lo que se dejó porque no cabía en ella.
#[derive(Serialize, Debug, Default, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct DeleteOutcome {
    /// Bytes de lo que ya no está en Descargas.
    pub freed: u64,
    /// Cuántos elementos se mandaron a la papelera.
    pub sent: u64,
    /// Nombres de lo que no se mandó porque no cabe en la papelera (se borraría para siempre).
    pub too_big: Vec<String>,
    /// El envío falló (a medias o del todo): por qué. Lo contado en `sent` y `freed` sí se fue.
    pub error: Option<String>,
}

/// Manda a la papelera lo marcado de la lista de Descargas. Solo lo que este módulo vuelve a encontrar como
/// candidato (más de 90 días, directamente en Descargas, sin enlaces): ninguna otra ruta. Lo que no cabe en la
/// papelera de esa unidad no se manda (se borraría para siempre) y se devuelve aparte. Con la cuenta de otro (modo
/// técnico), se manda como el usuario de la sesión: a su papelera, no a la del técnico.
#[tauri::command(async)]
pub fn space_fill_delete(paths: Vec<String>, state: tauri::State<'_, crate::tweaks::TweakState>) -> Result<DeleteOutcome, String> {
    if paths.is_empty() {
        return Ok(DeleteOutcome::default());
    }
    if paths.len() > MAX_DELETE {
        return Err(format!("Como mucho {MAX_DELETE} elementos a la vez."));
    }
    let dl = downloads_dir()?.ok_or("No se encontró la carpeta Descargas.")?;
    let (installers, rest) = old_downloads(&dl, now(), &Budget::new(DOWNLOADS_BUDGET));
    let allowed: Vec<ReviewItem> = installers.into_iter().chain(rest).collect();
    let mut chosen: Vec<&ReviewItem> = Vec::new();
    for p in &paths {
        let Some(item) = allowed.iter().find(|i| i.path.eq_ignore_ascii_case(p)) else {
            return Err("Algo de la lista ya no está entre lo que se puede borrar (se tocó hace poco o ya no existe). Vuelve a abrir la lista.".into());
        };
        // Otra vez, justo antes de borrar: directamente en Descargas y sin ser un enlace.
        let path = Path::new(&item.path);
        if path.parent() != Some(dl.as_path()) || link_state(path) != Some(false) {
            return Err("Algo de la lista es un enlace o ya no está en Descargas: no se borra nada. Vuelve a abrir la lista.".into());
        }
        if !chosen.iter().any(|c| c.path == item.path) {
            chosen.push(item);
        }
    }
    let items: Vec<ToRecycle> = chosen.iter().map(|i| ToRecycle { path: i.path.clone(), name: i.name.clone(), size: i.size }).collect();
    let sending = send_to_recycle_bin(
        &items,
        "Espacio: Descargas viejas a la papelera",
        &|n| format!("Espacio: {n} elemento(s) de Descargas con más de 90 días a la papelera"),
        &state,
    )?;
    let too_big_names: Vec<String> = sending.too_big.iter().map(|i| i.name.clone()).collect();
    // Si el envío falla a medias, lo que ya se fue también cuenta: se devuelve junto con el error.
    let gone: Vec<&&ToRecycle> = sending.fits.iter().filter(|i| !Path::new(&i.path).exists()).collect();
    Ok(DeleteOutcome { freed: gone.iter().map(|i| i.size).sum(), sent: gone.len() as u64, too_big: too_big_names, error: sending.result.err() })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::SystemTime;

    fn item(name: &str, size: u64) -> FillItem {
        FillItem { name: name.into(), size, partial: false, other: false }
    }

    #[test]
    fn small_folders_join_the_rest() {
        let g = fold(vec![item("A", 900), item("B", 90), item("C", 5), item("D", 4), item("E", 0)]);
        assert_eq!(g.total, 999);
        let names: Vec<&str> = g.items.iter().map(|i| i.name.as_str()).collect();
        assert_eq!(names, ["A", "B", "Otros"]);
        assert_eq!(g.items[2].size, 9);
        assert!(g.items[2].other);
        // La suma se conserva.
        assert_eq!(g.items.iter().map(|i| i.size).sum::<u64>(), g.total);
    }

    #[test]
    fn empty_group_has_no_items() {
        let g = fold(vec![item("A", 0)]);
        assert_eq!(g.total, 0);
        assert!(g.items.is_empty());
    }

    #[test]
    fn installers_are_told_apart() {
        assert!(is_installer("Setup.EXE"));
        assert!(is_installer("a.msi"));
        assert!(!is_installer("foto.png"));
        assert!(!is_installer("exe"));
    }

    #[test]
    fn budget_marks_cut_work() {
        let b = Budget::new(Duration::from_secs(0));
        assert!(b.expired());
        assert!(b.was_cut());
        let dir = std::env::temp_dir();
        assert_eq!(size_and_newest(&dir, &b), (0, 0));
    }

    /// Si Descargas es una unión, no se lista ni se borra nada (y se explica).
    #[cfg(windows)]
    #[test]
    fn descargas_que_es_un_enlace_no_se_mira() {
        let root = std::env::temp_dir().join(format!("adminops-fill-link-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&root);
        let fuera = root.join("fuera");
        std::fs::create_dir_all(&fuera).unwrap();
        std::fs::create_dir_all(root.join("perfil")).unwrap();
        assert_eq!(downloads_at(&root.join("perfil")), Ok(None));
        let dl = root.join("perfil").join("Downloads");
        let ok = std::process::Command::new("cmd").args(["/c", "mklink", "/J"]).arg(&dl).arg(&fuera).output().is_ok_and(|o| o.status.success());
        if ok {
            assert_eq!(downloads_at(&root.join("perfil")), Err(DOWNLOADS_LINK.to_string()));
            let _ = std::fs::remove_dir(&dl);
        } else {
            eprintln!("no se pudo crear la unión de prueba; se salta esa parte");
        }
        std::fs::create_dir_all(&dl).unwrap();
        assert_eq!(downloads_at(&root.join("perfil")), Ok(Some(dl.clone())));
        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn old_downloads_skips_recent_and_links() {
        let root = std::env::temp_dir().join(format!("adminops-fill-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&root);
        std::fs::create_dir_all(root.join("carpeta vieja")).unwrap();
        std::fs::create_dir_all(root.join("carpeta nueva")).unwrap();
        let old = SystemTime::now() - Duration::from_secs(120 * 24 * 3600);
        let write = |p: PathBuf, len: usize, when: SystemTime| {
            let f = std::fs::File::create(&p).unwrap();
            f.set_len(len as u64).unwrap();
            f.set_modified(when).unwrap();
        };
        write(root.join("instalar.exe"), 2000, old);
        write(root.join("viejo.zip"), 1000, old);
        write(root.join("nuevo.zip"), 500, SystemTime::now());
        write(root.join("carpeta vieja").join("a.bin"), 300, old);
        write(root.join("carpeta nueva").join("a.bin"), 300, old);
        write(root.join("carpeta nueva").join("b.bin"), 300, SystemTime::now());
        let (installers, rest) = old_downloads(&root, now(), &Budget::new(Duration::from_secs(30)));
        assert_eq!(installers.iter().map(|i| i.name.as_str()).collect::<Vec<_>>(), ["instalar.exe"]);
        assert_eq!(rest.iter().map(|i| i.name.as_str()).collect::<Vec<_>>(), ["viejo.zip", "carpeta vieja"]);
        assert_eq!(rest[1].size, 300);
        assert!(rest[1].dir);
        let _ = std::fs::remove_dir_all(&root);
    }
}
