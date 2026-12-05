//! «¿Qué está llenando el disco?»: un mapa rápido de las carpetas grandes del usuario de la sesión y del
//! sistema, y lo que se puede borrar de ellas (Descargas viejas, instaladores, Windows.old, caché de Teams,
//! papelera).
//!
//! * El mapa sale por defecto del último análisis (sin recorrer nada). Solo se mide si el técnico lo pide: en
//!   segundo plano, en paralelo y con un pool de hilos propio (la mitad de los núcleos), sin entrar en enlaces
//!   ni uniones (reparse points) ni contar lo que solo está en la nube, y con un tope de tiempo: lo que no da
//!   tiempo a medir se marca «al menos». Mientras corre un análisis completo no recorre nada.
//! * Los candidatos salen en cerca de 1 s: lo que no da tiempo a medir sale «sin medir» y se mide al marcarlo.
//! * Lo borrable lo decide el Rust: la interfaz solo puede pedir rutas que este módulo vuelve a encontrar
//!   como candidatas (nunca una ruta cualquiera), y lo de Descargas va a la papelera (solo lo que cabe en ella; si
//!   Descargas es un enlace, no se mira).

use super::recycle::{is_reparse, link_state, send_to_recycle_bin, ToRecycle};
use super::{freeable_cached, full_scan_running, list_dir, now, Counters, RawEntry, Scan, LAST, LAST_AT, MEASURE_LOCK};
use rayon::prelude::*;
use serde::Serialize;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{MutexGuard, OnceLock, TryLockError};
use std::time::{Duration, Instant};

/// Lo máximo que se tarda en medir el mapa entero.
const MAP_BUDGET: Duration = Duration::from_secs(40);
/// Lo máximo que se tarda en mirar Descargas al revisar su lista.
const DOWNLOADS_BUDGET: Duration = Duration::from_secs(20);
/// Lo que se dedica a cada candidato al abrir Espacio (después se afina al marcarlo).
const CAND_BUDGET: Duration = Duration::from_secs(1);
/// Descargas sin tocar desde hace más de estos días.
const OLD_DAYS: u64 = 90;
/// Lo que se enseña en el mapa de cada grupo antes de juntar el resto en «Otros».
const MAP_KEEP: usize = 10;
/// Por debajo de esta parte del grupo, una carpeta se junta en «Otros».
const MAP_MIN_SHARE: f64 = 0.01;
/// Archivos y carpetas que se pueden borrar de una vez.
const MAX_DELETE: usize = 500;

/// El pool de hilos de este módulo: la mitad de los núcleos (mínimo 2), para no quitarle el disco al análisis.
fn pool() -> &'static rayon::ThreadPool {
    static POOL: OnceLock<rayon::ThreadPool> = OnceLock::new();
    POOL.get_or_init(|| {
        let cores = std::thread::available_parallelism().map_or(2, |n| n.get());
        rayon::ThreadPoolBuilder::new()
            .num_threads((cores / 2).max(2))
            .thread_name(|i| format!("espacio-medir-{i}"))
            .build()
            .expect("no se pudo crear el pool de hilos de Espacio")
    })
}

/// Tope de tiempo compartido y aviso de que algo se quedó a medias.
struct Budget {
    deadline: Instant,
    cut: AtomicBool,
    /// Se aparta si empieza un análisis completo (lo que se mide no vale: se descarta).
    polite: bool,
    yielded: AtomicBool,
}

impl Budget {
    fn new(span: Duration) -> Self {
        Budget { deadline: Instant::now() + span, cut: AtomicBool::new(false), polite: false, yielded: AtomicBool::new(false) }
    }

    /// Como `new`, pero se para en cuanto hay un análisis completo en marcha.
    fn polite(span: Duration) -> Self {
        Budget { polite: true, ..Budget::new(span) }
    }

    /// ¿Se paró porque empezó un análisis?
    fn yielded(&self) -> bool {
        self.yielded.load(Ordering::Relaxed)
    }

    /// ¿Se acabó el tiempo (o hay que dejar paso al análisis)? Si sí, lo que se esté midiendo queda incompleto.
    fn expired(&self) -> bool {
        if self.polite && full_scan_running() {
            self.yielded.store(true, Ordering::Relaxed);
            self.cut.store(true, Ordering::Relaxed);
            return true;
        }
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
    pub status: FillStatus,
    /// Cuándo se hizo el análisis del que sale (segundos desde 1970); 0 si no sale de uno.
    pub scan_at: u64,
    /// "" si es el mapa de la unidad del sistema (usuario y sistema). Si el último análisis fue de otro disco, una
    /// memoria o una subcarpeta, su ruta: entonces el mapa va en `folder` (lo que hay dentro, de mayor a menor).
    pub scope: String,
    pub folder: FillGroup,
    /// Se midió leyendo la tabla de archivos del disco (MFT, modo técnico): segundos en vez de recorrer carpetas.
    pub fast: bool,
    /// La unidad del sistema («C:»): de ella son el mapa de usuario y sistema y lo que se puede liberar.
    pub drive: String,
}

/// De dónde sale el mapa.
#[derive(Serialize, Default, Debug, Clone, Copy, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum FillStatus {
    /// Sacado del último análisis, sin recorrer nada.
    Derived,
    /// Medido ahora recorriendo el disco.
    Measured,
    /// Hay un análisis en marcha: no se recorre nada hasta que acabe.
    Waiting,
    /// No hay análisis ni medida.
    #[default]
    None,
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

/// La unidad del sistema (`C:`), en minúsculas.
fn system_drive_lower() -> String {
    std::env::var("SystemDrive").unwrap_or_else(|_| "C:".into()).trim_end_matches('\\').to_ascii_lowercase()
}

/// Las partes de `path` por debajo de la raíz de la unidad del sistema (sin mayúsculas ni minúsculas), o `None` si
/// es de otra unidad.
fn parts_on_system_drive(path: &Path) -> Option<Vec<String>> {
    // «C:/» escrito a mano en la caja de ruta vale lo mismo que «C:\».
    let low = path.display().to_string().to_ascii_lowercase().replace('/', "\\");
    let rest = low.strip_prefix(&system_drive_lower())?;
    if !rest.is_empty() && !rest.starts_with('\\') {
        return None;
    }
    Some(rest.split('\\').filter(|p| !p.is_empty()).map(String::from).collect())
}

/// ¿Es el último análisis de la unidad del sistema entera (su raíz)?
fn scan_covers_system_drive(scan: &Scan) -> bool {
    parts_on_system_drive(&scan.root).is_some_and(|p| p.is_empty())
}

/// Lo que mide `path` según el árbol del análisis: una carpeta guardada en él (las de menos de 1 MB no están y
/// cuentan 0), o un archivo suelto, que se mira directamente. Un enlace cuenta 0.
fn tree_size(scan: &Scan, path: &Path) -> u64 {
    let Ok(meta) = std::fs::symlink_metadata(path) else { return 0 };
    if is_reparse(&meta) {
        return 0;
    }
    if !meta.is_dir() {
        return meta.len();
    }
    let Some(parts) = parts_on_system_drive(path) else { return 0 };
    let mut node = &scan.tree;
    for part in parts {
        match node.children.iter().find(|c| c.name.eq_ignore_ascii_case(&part)) {
            Some(c) => node = c,
            None => return 0,
        }
    }
    node.size
}

/// Suma de `paths` según el último análisis, si es de la unidad del sistema entera y encuentra algo.
fn from_analysis(paths: &[PathBuf]) -> Option<u64> {
    let last = LAST.lock().unwrap_or_else(|e| e.into_inner());
    let scan = last.as_ref().filter(|s| scan_covers_system_drive(s))?;
    Some(paths.iter().map(|p| tree_size(scan, p)).sum::<u64>()).filter(|s| *s > 0)
}

/// El mapa sacado de un análisis de la unidad del sistema entera: las mismas rutas que se medirían, sumadas sobre su árbol.
fn derive_from(scan: &Scan, tasks: &[Task]) -> (FillGroup, FillGroup) {
    let measured: Vec<(bool, FillItem)> = tasks
        .iter()
        .map(|t| {
            let size: u64 = t.paths.iter().map(|p| tree_size(scan, p)).sum();
            (t.system, FillItem { name: t.name.clone(), size, partial: false, other: false })
        })
        .collect();
    let (system, user): (Vec<_>, Vec<_>) = measured.into_iter().partition(|(s, _)| *s);
    (fold(user.into_iter().map(|(_, i)| i).collect()), fold(system.into_iter().map(|(_, i)| i).collect()))
}

/// El mapa de un análisis de otro disco, una memoria o una subcarpeta: lo que hay dentro de lo analizado, con
/// los archivos sueltos y las carpetas pequeñas (que el árbol no guarda) juntos en una sola parte.
fn folder_group(tree: &super::Node) -> FillGroup {
    let mut items: Vec<FillItem> = tree.children.iter().map(|c| FillItem { name: c.name.clone(), size: c.size, partial: false, other: false }).collect();
    let loose = tree.size.saturating_sub(tree.children.iter().map(|c| c.size).sum());
    if loose > 0 {
        items.push(FillItem { name: "Archivos sueltos y carpetas pequeñas".into(), size: loose, partial: false, other: false });
    }
    fold(items)
}

/// El mapa sacado del último análisis, sea del disco que sea. `None` si no hay ninguno.
fn derive_map(tasks: &[Task]) -> Option<FillMap> {
    let last = LAST.lock().unwrap_or_else(|e| e.into_inner());
    let scan = last.as_ref()?;
    let base = FillMap { status: FillStatus::Derived, scan_at: LAST_AT.load(Ordering::SeqCst), ..Default::default() };
    if scan_covers_system_drive(scan) {
        let (user, system) = derive_from(scan, tasks);
        return Some(FillMap { user, system, ..base });
    }
    Some(FillMap { scope: scan.root.display().to_string(), folder: folder_group(&scan.tree), ..base })
}

/// En modo técnico y en NTFS, la unidad del sistema leída de su tabla de archivos (MFT) en unos segundos, sin
/// guardarla como último análisis (lo que se esté mirando en Espacio no cambia). `None` si no se puede.
fn fast_system_scan() -> Option<Scan> {
    if !crate::elevation::is_elevated() {
        return None;
    }
    let root = PathBuf::from(format!("{}\\", std::env::var("SystemDrive").unwrap_or_else(|_| "C:".into())));
    let counters = Counters { independent: true, ..Default::default() };
    let (tree, tops) = super::mft::scan(&root, &counters)?;
    Some(Scan { root, tree, tops })
}

/// El mapa del disco: lo del usuario de la sesión y lo del sistema. Con `measure` falso sale del último análisis
/// (`derived`; `none` si no hay uno de la unidad del sistema). Con `measure` verdadero recorre el disco en un hilo
/// aparte con su propio pool y para a los 40 s con lo que haya medido (`measured`). Si hay un análisis en marcha
/// no recorre nada y devuelve `waiting`.
#[tauri::command(async)]
pub fn space_fill_map(measure: bool) -> FillMap {
    FillMap { drive: std::env::var("SystemDrive").unwrap_or_else(|_| "C:".into()), ..fill_map(measure) }
}

fn fill_map(measure: bool) -> FillMap {
    let start = Instant::now();
    if full_scan_running() {
        return FillMap { status: FillStatus::Waiting, ..Default::default() };
    }
    let user = crate::target_user::user_dirs();
    let profile = user.as_ref().map(|u| u.profile.clone()).unwrap_or_default();
    let mut tasks = if profile.as_os_str().is_empty() { Vec::new() } else { user_tasks(&profile) };
    tasks.extend(system_tasks(&profile));
    if !measure {
        return derive_map(&tasks).unwrap_or_default();
    }
    // Modo técnico: la tabla del disco de una vez, exacta y en segundos. Si no se puede, carpeta a carpeta con tope.
    if let Some(scan) = fast_system_scan() {
        if !full_scan_running() {
            let (user, system) = derive_from(&scan, &tasks);
            return FillMap { user, system, seconds: start.elapsed().as_secs_f64(), status: FillStatus::Measured, fast: true, ..Default::default() };
        }
        return FillMap { status: FillStatus::Waiting, ..Default::default() };
    }
    let budget = Budget::polite(MAP_BUDGET);
    let (user, system) = pool().install(|| build_map(tasks, &budget));
    if budget.yielded() {
        // Empezó un análisis a mitad: lo medido no vale.
        return FillMap { status: FillStatus::Waiting, ..Default::default() };
    }
    FillMap { user, system, seconds: start.elapsed().as_secs_f64(), partial: budget.was_cut(), status: FillStatus::Measured, ..Default::default() }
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
    /// Falso: no dio tiempo (o no era buen momento) a medirlo; el tamaño es 0 y se mide al marcarlo.
    pub measured: bool,
}

/// El tamaño exacto de una limpieza, al marcarla.
#[derive(Serialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct FillMeasure {
    pub size: u64,
    pub partial: bool,
    /// Había un análisis en marcha: no se midió; se vuelve a pedir al acabar.
    pub waiting: bool,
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

/// Las carpetas que vacía cada limpieza («teams-cache», «windows-old», «recycle-bin»); vacío si no hay nada de eso.
fn cleanup_paths(key: &str) -> Vec<PathBuf> {
    let drive = std::env::var("SystemDrive").unwrap_or_else(|_| "C:".into());
    match key {
        "teams-cache" => teams_paths(),
        "windows-old" => Some(PathBuf::from(format!("{drive}\\Windows.old"))).filter(|p| p.is_dir()).into_iter().collect(),
        // Solo la papelera del usuario de la sesión (`$Recycle.Bin\<SID>`): es la que vacía `cleanup.recycle-bin`.
        "recycle-bin" => {
            let sid = crate::target_user::get().map(|t| t.sid.as_str()).or_else(crate::target_user::own_sid);
            sid.map(|sid| PathBuf::from(format!("{drive}\\$Recycle.Bin\\{sid}"))).filter(|p| p.is_dir()).into_iter().collect()
        }
        _ => Vec::new(),
    }
}

/// Cuánto libera una limpieza, sin pararse: primero lo barato (el último análisis; la caché de «Qué puedes
/// liberar» para Windows.old), luego medirlo con tope de 1 s si se pudo coger el candado, y si no, sin medir.
fn quick_cleanup(key: &'static str, can_measure: bool) -> Option<(Vec<PathBuf>, u64, bool, bool)> {
    let paths = cleanup_paths(key);
    if paths.is_empty() {
        return None;
    }
    if let Some(size) = from_analysis(&paths) {
        return Some((paths, size, false, true));
    }
    if key == "windows-old" {
        if let Some(size) = freeable_cached(key).filter(|s| *s > 0) {
            return Some((paths, size, false, true));
        }
    }
    if can_measure {
        let b = Budget::new(CAND_BUDGET);
        let size: u64 = paths.par_iter().map(|p| dir_size(p, &b)).sum();
        match (size, b.was_cut()) {
            (0, false) => return None,
            (0, true) => {}
            (size, cut) => return Some((paths, size, cut, true)),
        }
    }
    Some((paths, 0, true, false))
}

/// Intenta coger el candado de lo que mide «Qué puedes liberar»: `None` si ahora lo tiene ella.
fn try_measure_lock() -> Option<MutexGuard<'static, ()>> {
    match MEASURE_LOCK.try_lock() {
        Ok(g) => Some(g),
        Err(TryLockError::Poisoned(e)) => Some(e.into_inner()),
        Err(TryLockError::WouldBlock) => None,
    }
}

fn tweak_candidate(key: &'static str, name: &str, detail: &str, tweak: &'static str, can_measure: bool) -> Option<Candidate> {
    let (_, size, partial, measured) = quick_cleanup(key, can_measure)?;
    Some(Candidate { key, name: name.into(), detail: detail.into(), size, tweak: Some(tweak), count: 0, partial, measured })
}

/// Qué se puede borrar y cuánto libera cada cosa. Sale en cerca de 1 s: cada candidato tiene un tope de ~1 s y
/// van en paralelo; lo que no da tiempo sale «al menos» (`partial`), y lo que ni se intentó (porque «Qué puedes
/// liberar» está midiendo lo mismo) sale sin medir (`measured` falso, tamaño 0) y se mide al marcarlo.
#[tauri::command(async)]
pub fn space_fill_candidates() -> Vec<Candidate> {
    let lock = try_measure_lock();
    let can_measure = lock.is_some();
    let downloads = || -> Vec<Candidate> {
        let dl = match downloads_dir() {
            Ok(dl) => dl,
            Err(why) => {
                // Ni se lista ni se borra: se explica en su lugar.
                return vec![Candidate { key: "downloads-link", name: "Descargas".into(), detail: why, size: 0, tweak: None, count: 0, partial: false, measured: true }];
            }
        };
        let Some(dl) = dl else { return Vec::new() };
        let b = Budget::new(CAND_BUDGET);
        let (installers, rest) = old_downloads(&dl, now(), &b);
        let cut = b.was_cut();
        let sum = |v: &[ReviewItem]| v.iter().map(|i| i.size).sum::<u64>();
        let mut out = Vec::new();
        // Si no dio tiempo a mirarlo todo, la fila sale igual (aunque aún no haya nada visto): la lista se mira entera al abrirla.
        if !rest.is_empty() || cut {
            out.push(Candidate {
                key: "old-downloads",
                name: "Descargas de más de 90 días".into(),
                detail: if cut {
                    "Lo que no se ha tocado en tres meses. Descargas es grande y aún no se ha mirado entera: abre la lista para verla toda antes de borrar; va a la papelera.".into()
                } else {
                    "Lo que no se ha tocado en tres meses. Se enseña la lista para revisar antes de borrar nada; va a la papelera.".into()
                },
                size: sum(&rest),
                tweak: None,
                count: rest.len() as u64,
                partial: cut,
                measured: true,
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
                partial: cut,
                measured: true,
            });
        }
        out
    };
    let teams = || {
        tweak_candidate(
            "teams-cache",
            "Caché de Teams (nuevo y clásico)",
            "Lo que Teams vuelve a descargar solo. Teams tiene que estar cerrado; puede pedir iniciar sesión otra vez.",
            "cleanup.teams-cache",
            can_measure,
        )
    };
    let old = || {
        tweak_candidate(
            "windows-old",
            "Windows.old",
            "La versión anterior de Windows. Al quitarla ya no se puede volver a ella. Pide administrador y tarda unos minutos.",
            "cleanup.windows-old",
            can_measure,
        )
    };
    let bin = || {
        tweak_candidate(
            "recycle-bin",
            "Papelera de reciclaje",
            "Lo que se borró y aún se podía recuperar. Al vaciarla no hay vuelta atrás.",
            "cleanup.recycle-bin",
            can_measure,
        )
    };
    let (dl, (teams, (old, bin))) = pool().install(|| rayon::join(downloads, || rayon::join(teams, || rayon::join(old, bin))));
    drop(lock);
    let mut out = dl;
    out.extend([teams, old, bin].into_iter().flatten());
    out.sort_by(|a, b| b.size.cmp(&a.size));
    out
}

/// El tamaño exacto de «teams-cache», «windows-old» o «recycle-bin» (hasta 40 s, con el pool propio). Si empieza
/// un análisis completo mientras tanto, no sigue y lo dice (`waiting`).
#[tauri::command(async)]
pub fn space_fill_measure(key: String) -> Result<FillMeasure, String> {
    let key = ["teams-cache", "windows-old", "recycle-bin"].into_iter().find(|k| *k == key).ok_or("Limpieza desconocida.")?;
    let paths = cleanup_paths(key);
    let b = Budget::polite(MAP_BUDGET);
    let size: u64 = pool().install(|| paths.par_iter().map(|p| dir_size(p, &b)).sum());
    if b.yielded() {
        return Ok(FillMeasure { size: 0, partial: true, waiting: true });
    }
    Ok(FillMeasure { size, partial: b.was_cut(), waiting: false })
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

    fn node(name: &str, size: u64, children: Vec<super::super::Node>) -> super::super::Node {
        super::super::Node { name: name.into(), size, files: 1, kinds: Default::default(), modified: 0, children }
    }

    #[test]
    fn map_of_another_disk_is_what_is_inside_it() {
        // D:\ con dos carpetas grandes y 5 MB sueltos (archivos y carpetas pequeñas que el árbol no guarda).
        let tree = node("D:\\", 405_000_000, vec![node("Proyectos", 300_000_000, vec![]), node("Copias", 100_000_000, vec![])]);
        let g = folder_group(&tree);
        assert_eq!(g.total, 405_000_000);
        assert_eq!(g.items[0].name, "Proyectos");
        assert_eq!(g.items[1].name, "Copias");
        assert!(g.items.iter().any(|i| i.name == "Archivos sueltos y carpetas pequeñas" && i.size == 5_000_000));
        // Una carpeta vacía no da mapa.
        assert_eq!(folder_group(&node("E:\\", 0, vec![])).total, 0);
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
    fn map_waits_while_a_full_scan_runs() {
        let guard = super::super::FullScanGuard::new();
        assert_eq!(space_fill_map(false).status, FillStatus::Waiting);
        assert_eq!(space_fill_map(true).status, FillStatus::Waiting);
        let b = Budget::polite(Duration::from_secs(60));
        assert!(b.expired() && b.yielded());
        drop(guard);
    }

    #[test]
    fn system_drive_paths_ignore_case() {
        let drive = system_drive_lower();
        let upper = drive.to_ascii_uppercase();
        assert_eq!(parts_on_system_drive(Path::new(&format!("{upper}\\"))), Some(vec![]));
        assert_eq!(parts_on_system_drive(Path::new(&format!("{upper}\\WINDOWS\\Temp"))), Some(vec!["windows".into(), "temp".into()]));
        assert_eq!(parts_on_system_drive(Path::new(r"Z:\Windows")), None);
        // Con barras normales, escrito a mano en la caja de ruta.
        assert_eq!(parts_on_system_drive(Path::new(&format!("{upper}/"))), Some(vec![]));
        assert_eq!(parts_on_system_drive(Path::new(&format!("{drive}/Windows/Temp"))), Some(vec!["windows".into(), "temp".into()]));
        assert_eq!(serde_json::to_string(&FillStatus::Derived).unwrap(), "\"derived\"");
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

    /// Lo que se llamaba a «el mapa» en la medición (cambia con la firma del comando).
    fn bench_map() -> String {
        let t = Instant::now();
        let m = space_fill_map(true);
        format!("{:.1} s (parcial: {}, estado: {:?})", t.elapsed().as_secs_f64(), m.partial, m.status)
    }

    /// Cronometra lo que se pisaba al abrir Espacio: el análisis solo y con el mapa, y «Qué puedes liberar» sola
    /// y con los candidatos. Va a la carpeta SPACE_PATH (por defecto `C:\`):
    /// `cargo test --lib fill_bench -- --ignored --nocapture`
    #[test]
    #[ignore]
    fn fill_bench() {
        let path = std::env::var("SPACE_PATH").unwrap_or_else(|_| "C:\\".into());
        let walk_time = || {
            let t = Instant::now();
            let (tree, _) = super::super::walk(Path::new(&path), &super::super::Counters::default());
            (t.elapsed().as_secs_f64(), tree.files)
        };
        let (a1, files) = walk_time();
        println!("ANALISIS solo (1.ª): {a1:.1} s · {files} archivos");

        // Como en la app: mientras corre el análisis, el mapa lo sabe y no recorre nada.
        let scanning = super::super::FullScanGuard::new();
        let map_thread = std::thread::spawn(bench_map);
        let (b, _) = walk_time();
        drop(scanning);
        let map_res = map_thread.join().unwrap();
        println!("ANALISIS con el mapa a la vez: {b:.1} s · el mapa tardó {map_res}");

        let (a2, _) = walk_time();
        println!("ANALISIS solo (2.ª): {a2:.1} s");

        let t = Instant::now();
        let n = crate::space::space_freeable().len();
        let f1 = t.elapsed().as_secs_f64();
        println!("QUE PUEDES LIBERAR sola (1.ª): {f1:.2} s · {n} sitios");

        let cand_thread = std::thread::spawn(|| {
            std::thread::sleep(Duration::from_millis(30));
            let t = Instant::now();
            let c = space_fill_candidates();
            (t.elapsed().as_secs_f64(), c.len())
        });
        let t = Instant::now();
        crate::space::space_freeable();
        let f2 = t.elapsed().as_secs_f64();
        let (ct, cn) = cand_thread.join().unwrap();
        println!("QUE PUEDES LIBERAR con los candidatos a la vez: {f2:.2} s · los candidatos tardaron {ct:.2} s ({cn})");

        let t = Instant::now();
        crate::space::space_freeable();
        println!("QUE PUEDES LIBERAR sola (2.ª): {:.2} s", t.elapsed().as_secs_f64());

        let t = Instant::now();
        let c = space_fill_candidates();
        println!("CANDIDATOS solos: {:.2} s ({})", t.elapsed().as_secs_f64(), c.len());
        println!("MAPA solo: {}", bench_map());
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
