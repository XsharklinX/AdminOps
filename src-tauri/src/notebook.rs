//! «Notas»: lo que se apunta con la nota rápida (Ctrl+Alt+N o el botón de la barra de uso rápido), guardado en un
//! cuaderno que se ve entero en Conocimiento → Notas. Son datos de AdminOps (no cambian el equipo).
//!
//! Avisos: una nota puede avisar una vez o repetirse (cada día, cada semana, cada mes). Con el cuaderno cifrado y
//! bloqueado el hilo no puede leer las notas, así que junto a ellas se guarda **sin cifrar** `avisos.json`: solo
//! `{id, remindAt, remindRepeat}` de cada nota con aviso (nunca título ni texto). Con eso avisa sin saber de qué es.

use chrono::{Datelike, Days, Months, NaiveDate, NaiveTime, TimeZone};
use serde::{Deserialize, Serialize};

#[derive(Serialize, Deserialize, Clone, Debug, Default, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct Note {
    pub id: String,
    pub title: String,
    pub text: String,
    /// Milisegundos desde 1970.
    pub created: u64,
    pub updated: u64,
    pub pinned: bool,
    /// Imágenes pegadas en la nota (capturas). En disco van como referencia `img:<sha256>.<ext>` a un archivo de
    /// `notas-imagenes` (junto a `notas.json`); la interfaz las pide con `notes_image`. Al guardar también se
    /// aceptan `data:image/…;base64,…` nuevos, que se pasan a archivo.
    pub images: Vec<String>,
    /// Hora (ms desde 1970) a la que AdminOps avisa de la nota. Al avisar se quita (o pasa a la siguiente si se repite).
    pub remind_at: Option<u64>,
    /// Si el aviso se repite: «daily», «weekly» o «monthly». Sin valor, el aviso suena una sola vez.
    pub remind_repeat: Option<String>,
    /// En la serie «monthly», el día del mes elegido (31): así, tras un febrero de 28 días, marzo vuelve al 31.
    pub remind_dom: Option<u32>,
    /// El texto que el OCR de Windows leyó en cada imagen (sin internet), para que la búsqueda encuentre lo que hay
    /// dentro de las capturas y marque dónde. Va dentro de la nota: con el cuaderno cifrado, cifrado con ella. Lo
    /// rellena AdminOps en segundo plano (`ocr_pending`); lo que llega de la interfaz al guardar no cuenta.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub image_text: Vec<ImageText>,
}

/// Lo leído en una imagen de una nota.
#[derive(Serialize, Deserialize, Clone, Debug, Default, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct ImageText {
    /// La referencia `img:…` de la imagen.
    pub image: String,
    pub text: String,
    /// Cada palabra con su zona (fracciones de la imagen). Vacío si no se pudo leer (no se vuelve a intentar).
    pub words: Vec<crate::ocr::OcrWord>,
}

/// Lo mínimo para avisar con el cuaderno bloqueado (`avisos.json`, sin cifrar). Sin título ni texto.
#[derive(Serialize, Deserialize, Clone, Debug, Default, PartialEq)]
#[serde(rename_all = "camelCase", default)]
struct Alert {
    id: String,
    remind_at: Option<u64>,
    remind_repeat: Option<String>,
    remind_dom: Option<u32>,
    /// Solo si sonó con el cuaderno bloqueado: la hora que la nota todavía tiene guardada (dentro del cifrado). Al
    /// desbloquear, la nota que siga con esa hora se pone al día con `remind_at`. Es una hora, no texto.
    fired_for: Option<u64>,
}

/// Para que guardar desde la interfaz y quitar el aviso desde el hilo no se pisen.
static FILE_LOCK: std::sync::Mutex<()> = std::sync::Mutex::new(());

// ---------- Fecha del siguiente aviso ----------

fn local_ms<Tz: TimeZone>(tz: &Tz, date: NaiveDate, time: NaiveTime) -> Option<u64> {
    let ndt = date.and_time(time);
    // Una hora que no existe (salto del reloj en primavera) se pasa a la hora siguiente.
    let dt = tz.from_local_datetime(&ndt).earliest().or_else(|| tz.from_local_datetime(&(ndt + chrono::Duration::hours(1))).earliest())?;
    u64::try_from(dt.timestamp_millis()).ok()
}

/// El primer aviso de la serie que cae después de `now`, contando desde la hora programada `from` (no desde ahora):
/// misma hora en el reloj de `tz`; si quedaron varios atrás, salta al próximo futuro. «monthly» conserva el día del
/// mes y, si ese mes no lo tiene, usa el último. `None` si `repeat` no vale.
#[cfg(test)]
fn next_remind_in<Tz: TimeZone>(tz: &Tz, from: u64, repeat: &str, now: u64) -> Option<u64> {
    next_remind_dom(tz, from, repeat, now, None)
}

/// El día `want` en el mes de `d`, o el último de ese mes si no lo tiene.
fn with_dom(d: NaiveDate, want: Option<u32>) -> NaiveDate {
    let Some(want) = want.filter(|w| *w > d.day()) else { return d };
    (28..=want.min(31)).rev().find_map(|x| d.with_day(x)).unwrap_or(d)
}

/// Como `next_remind_in`, con el día del mes de la serie mensual (`dom`), si se sabe.
fn next_remind_dom<Tz: TimeZone>(tz: &Tz, from: u64, repeat: &str, now: u64, dom: Option<u32>) -> Option<u64> {
    let start = tz.timestamp_millis_opt(i64::try_from(from).ok()?).single()?;
    let (date, time) = (start.date_naive(), start.time());
    for k in 1..=100_000u32 {
        let d = match repeat {
            "daily" => date.checked_add_days(Days::new(u64::from(k))),
            "weekly" => date.checked_add_days(Days::new(7 * u64::from(k))),
            "monthly" => date.checked_add_months(Months::new(k)).map(|d| with_dom(d, dom)),
            _ => return None,
        }?;
        let ms = local_ms(tz, d, time)?;
        if ms > now {
            return Some(ms);
        }
    }
    None
}

/// El día del mes, en la hora de este equipo, de una hora en ms.
fn local_dom(ms: u64) -> Option<u32> {
    chrono::Local.timestamp_millis_opt(i64::try_from(ms).ok()?).single().map(|d| d.day())
}

fn valid_repeat(r: &str) -> bool {
    matches!(r, "daily" | "weekly" | "monthly")
}

/// La repetición que se guarda: solo con aviso y solo si es una de las conocidas.
fn clean_repeat(repeat: Option<String>, remind_at: Option<u64>) -> Option<String> {
    remind_at?;
    repeat.filter(|r| valid_repeat(r))
}

/// Las notas cuyo aviso ya venció: las devuelve y les deja el siguiente aviso (o ninguno si era de una vez).
fn take_due(all: &mut [Note], at: u64) -> Vec<Note> {
    take_due_in(&chrono::Local, all, at)
}

fn take_due_in<Tz: TimeZone>(tz: &Tz, all: &mut [Note], at: u64) -> Vec<Note> {
    let mut out = Vec::new();
    for n in all.iter_mut() {
        let Some(r) = n.remind_at.filter(|r| *r <= at) else { continue };
        n.remind_at = n.remind_repeat.as_deref().and_then(|rep| next_remind_dom(tz, r, rep, at, n.remind_dom));
        if n.remind_at.is_none() {
            n.remind_repeat = None;
        }
        out.push(n.clone());
    }
    out
}

// ---------- Índice de avisos (sin cifrar) ----------

fn index_path(app: &tauri::AppHandle) -> std::path::PathBuf {
    crate::paths::shared_data_dir(app).join("avisos.json")
}

fn index_from(all: &[Note]) -> Vec<Alert> {
    all.iter().filter(|n| n.remind_at.is_some()).map(|n| Alert { id: n.id.clone(), remind_at: n.remind_at, remind_repeat: n.remind_repeat.clone(), remind_dom: n.remind_dom, fired_for: None }).collect()
}

/// Deja `avisos.json` igual que las notas (solo escribe si cambió).
fn sync_index(ip: &std::path::Path, all: &[Note]) {
    let want = index_from(all);
    let have: Vec<Alert> = crate::paths::read_json(ip);
    if have == want && (ip.exists() || want.is_empty()) {
        return;
    }
    if let Err(e) = crate::paths::write_json(ip, &want) {
        log::warn!("Notas: no se pudo guardar el índice de avisos: {e}");
    }
}

/// Con el cuaderno bloqueado: lo que ya venció en el índice. Los de una vez se quedan sin hora; los que se repiten
/// pasan al siguiente. Devuelve cuántos sonaron.
fn fire_locked_in<Tz: TimeZone>(tz: &Tz, idx: &mut [Alert], at: u64) -> usize {
    let mut n = 0;
    for a in idx.iter_mut() {
        let Some(r) = a.remind_at.filter(|r| *r <= at) else { continue };
        a.fired_for.get_or_insert(r);
        a.remind_at = a.remind_repeat.as_deref().and_then(|rep| next_remind_dom(tz, r, rep, at, a.remind_dom));
        if a.remind_at.is_none() {
            a.remind_repeat = None;
        }
        n += 1;
    }
    n
}

/// Al volver a poder leer las notas: las que sonaron con el cuaderno bloqueado se ponen al día. Devuelve si cambió algo.
fn reconcile(all: &mut [Note], idx: &[Alert]) -> bool {
    let mut changed = false;
    for n in all.iter_mut() {
        let Some(r) = n.remind_at else { continue };
        let Some(a) = idx.iter().find(|a| a.id == n.id && a.fired_for == Some(r)) else { continue };
        n.remind_at = a.remind_at;
        if a.remind_at.is_none() {
            n.remind_repeat = None;
        }
        changed = true;
    }
    changed
}

// ---------- Hilo de avisos ----------

fn notify(app: &tauri::AppHandle, title: &str, body: &str) {
    use tauri_plugin_notification::NotificationExt;
    let handle = app.clone();
    // Al pulsar el aviso se abre Conocimiento → Notas.
    let shown = crate::toast::show(app, title, body, &[], move |_| {
        use tauri::Emitter;
        // En «solo el cohete» no hay ventana principal: se abre AdminOps entera (este proceso se cierra).
        if crate::rocketplus::rocket_only() {
            let _ = crate::rocketplus::open_full(&handle);
            return;
        }
        crate::tray::show_main(&handle);
        let _ = handle.emit("tray-action", "notebook");
    });
    if !shown {
        let _ = app.notification().builder().title(title).body(body).show();
    }
}

fn notify_note(app: &tauri::AppHandle, n: &Note) {
    let title = if !n.title.trim().is_empty() { n.title.trim().to_string() } else { n.text.lines().next().unwrap_or("").trim().to_string() };
    let title = if title.is_empty() { "Nota".to_string() } else { title.chars().take(120).collect() };
    notify(app, &title, "Aviso de tu cuaderno de notas");
}

/// Lo que encontró una pasada del hilo.
enum Scan {
    Nothing,
    /// Notas cuyo aviso sonó (ya con su siguiente aviso guardado).
    Due(Vec<Note>),
    /// Cuántos avisos sonaron con el cuaderno cifrado y bloqueado (sin saber de qué notas).
    Locked(usize),
    /// Las notas se pusieron al día sin que sonara nada.
    Updated,
}

fn scan(app: &tauri::AppHandle, at: u64) -> Scan {
    let _g = FILE_LOCK.lock().unwrap_or_else(|e| e.into_inner());
    let _x = crate::paths::CrossProcessLock::acquire("AdminOpsNotas");
    let p = path(app);
    let ip = index_path(app);
    let Ok(bytes) = std::fs::read(&p) else { return Scan::Nothing };
    // Cifradas y bloqueadas: avisa con el índice, sin tocar las notas.
    let Some(plain) = crate::datacrypt::read(bytes) else {
        let mut idx: Vec<Alert> = crate::paths::read_json(&ip);
        let n = fire_locked_in(&chrono::Local, &mut idx, at);
        if n == 0 {
            return Scan::Nothing;
        }
        if let Err(e) = crate::paths::write_json(&ip, &idx) {
            log::warn!("Notas: no se pudo guardar el índice de avisos: {e}");
            return Scan::Nothing;
        }
        return Scan::Locked(n);
    };
    // Si no se entiende (dañado) no se toca: ya lo aparta la siguiente vez que se guarde una nota.
    let Ok(mut all) = serde_json::from_slice::<Vec<Note>>(&plain) else { return Scan::Nothing };
    let idx: Vec<Alert> = crate::paths::read_json(&ip);
    let updated = reconcile(&mut all, &idx);
    let due = take_due(&mut all, at);
    if updated || !due.is_empty() {
        if let Err(e) = crate::paths::write_json(&p, &all) {
            log::warn!("Notas: no se pudo quitar el aviso: {e}");
            return Scan::Nothing;
        }
    }
    sync_index(&ip, &all);
    if !due.is_empty() {
        Scan::Due(due)
    } else if updated {
        Scan::Updated
    } else {
        Scan::Nothing
    }
}

fn tick(app: &tauri::AppHandle) {
    use tauri::Emitter;
    match scan(app, now_ms()) {
        Scan::Nothing => {}
        Scan::Due(due) => {
            for n in &due {
                notify_note(app, n);
            }
            let _ = app.emit("notes-changed", ());
        }
        Scan::Locked(n) => {
            let title = if n == 1 { "Tienes una nota con aviso".to_string() } else { format!("Tienes {n} notas con aviso") };
            notify(app, &title, "Desbloquea AdminOps para verla");
        }
        Scan::Updated => {
            let _ = app.emit("notes-changed", ());
        }
    }
}

/// Vigila los avisos de las notas mientras AdminOps está abierta (cada 30 s).
pub fn start(app: tauri::AppHandle) {
    std::thread::spawn(move || {
        std::thread::sleep(std::time::Duration::from_secs(15));
        // Las capturas de antes (o las que quedaron a medias) se leen una vez, sin prisa.
        spawn_ocr(app.clone());
        loop {
            // En «solo el cohete» avisa únicamente si la app completa no está abierta (si lo está, avisa ella).
            if !crate::rocketplus::rocket_only() || !crate::rocketplus::full_running() {
                tick(&app);
            }
            // Con batería cada 90 s. Es el único vigilante que no se para con la pantalla apagada: un aviso tiene que salir.
            crate::energy::wait(std::time::Duration::from_secs(30), false);
        }
    });
}

/// Como mucho 6 imágenes por nota y 3 MB cada una.
const MAX_IMAGES: usize = 6;
const MAX_IMAGE: usize = 3 * 1024 * 1024;

fn valid_images(images: &[String]) -> Result<(), String> {
    if images.len() > MAX_IMAGES {
        return Err(format!("Como mucho {MAX_IMAGES} imágenes por nota."));
    }
    if images.iter().any(|i| !(is_ref(i) || i.starts_with("data:image/")) || i.len() > MAX_IMAGE) {
        return Err("Una de las imágenes no vale o es demasiado grande (3 MB como mucho).".into());
    }
    Ok(())
}

// ---------- Imágenes en archivos aparte ----------
//
// Cada imagen es un archivo `notas-imagenes/<64 hex>.<ext>` y la nota guarda solo `img:<nombre>`. Sin cifrar, el
// nombre es el sha256 del contenido; con los datos cifrados (datacrypt.rs) los archivos van cifrados con la misma clave
// que `notas.json` y el nombre es un HMAC con esa clave (o al azar), para no delatar qué imagen es (`image_name`).

use crate::datacrypt::IMAGES_DIR;

/// Cómo se cifra (o no) lo que se escribe. En producción es `datacrypt::for_write`.
type Sealer<'a> = &'a dyn Fn(&std::path::Path, Vec<u8>) -> Result<Vec<u8>, String>;
/// El nombre (64 hex, sin extensión) del archivo de una imagen. En producción es `datacrypt::image_name`.
type Namer<'a> = &'a dyn Fn(&[u8]) -> String;

fn images_dir(notes_file: &std::path::Path) -> std::path::PathBuf {
    notes_file.with_file_name(IMAGES_DIR)
}

/// (tipo MIME, extensión) de las imágenes que se guardan en archivo.
const IMAGE_TYPES: &[(&str, &str)] = &[
    ("image/png", "png"),
    ("image/jpeg", "jpg"),
    ("image/gif", "gif"),
    ("image/webp", "webp"),
    ("image/bmp", "bmp"),
    ("image/avif", "avif"),
    ("image/svg+xml", "svg"),
    ("image/x-icon", "ico"),
    ("image/tiff", "tiff"),
];

/// ¿Es `img:<64 hex>.<ext>` con una extensión conocida? Solo eso llega a tocar un archivo.
fn is_ref(s: &str) -> bool {
    ref_name(s).is_some()
}

/// El nombre de archivo de una referencia `img:…` válida.
fn ref_name(s: &str) -> Option<&str> {
    let name = s.strip_prefix("img:")?;
    let (hash, ext) = name.split_once('.')?;
    let ok = hash.len() == 64 && hash.bytes().all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b)) && IMAGE_TYPES.iter().any(|(_, e)| *e == ext);
    ok.then_some(name)
}

/// Un nombre de archivo de `notas-imagenes` que es de AdminOps (los demás archivos no se tocan).
fn is_image_file_name(name: &str) -> bool {
    ref_name(&format!("img:{name}")).is_some()
}

/// `data:image/png;base64,…` a (bytes, extensión). `None` si no se puede (otro tipo, sin base64, dañado).
fn decode_data_url(url: &str) -> Option<(Vec<u8>, &'static str)> {
    use base64::Engine;
    let rest = url.strip_prefix("data:")?;
    let (head, body) = rest.split_once(',')?;
    let mime = head.strip_suffix(";base64")?.to_ascii_lowercase();
    let ext = IMAGE_TYPES.iter().find(|(m, _)| *m == mime)?.1;
    let bytes = base64::engine::general_purpose::STANDARD.decode(body.trim()).ok()?;
    (!bytes.is_empty()).then_some((bytes, ext))
}

#[cfg(test)]
fn hash_hex(bytes: &[u8]) -> String {
    use sha2::Digest;
    sha2::Sha256::digest(bytes).iter().map(|b| format!("{b:02x}")).collect()
}

/// Guarda una imagen (si no estaba ya) y devuelve su referencia.
fn store_image(imgs: &std::path::Path, bytes: &[u8], ext: &str, seal: Sealer, namer: Namer) -> Result<String, String> {
    let name = format!("{}.{ext}", namer(bytes));
    if !is_image_file_name(&name) {
        return Err("nombre de imagen no válido".into());
    }
    let file = imgs.join(&name);
    if !file.is_file() {
        std::fs::create_dir_all(imgs).map_err(|e| e.to_string())?;
        let data = seal(&file, bytes.to_vec())?;
        let tmp = crate::paths::tmp_for(&file);
        std::fs::write(&tmp, data).map_err(|e| e.to_string())?;
        std::fs::rename(&tmp, &file).map_err(|e| {
            let _ = std::fs::remove_file(&tmp);
            e.to_string()
        })?;
    }
    Ok(format!("img:{name}"))
}

/// Pasa a archivo las imágenes `data:` de una nota. La que no se pueda (tipo raro, dañada, disco sin sitio) se
/// queda como estaba: nunca se pierde una imagen. Devuelve cuántas se pasaron.
fn externalize(imgs: &std::path::Path, images: &mut [String], seal: Sealer, namer: Namer) -> usize {
    let mut n = 0;
    for img in images.iter_mut().filter(|i| i.starts_with("data:")) {
        let Some((bytes, ext)) = decode_data_url(img) else { continue };
        match store_image(imgs, &bytes, ext, seal, namer) {
            Ok(r) => {
                *img = r;
                n += 1;
            }
            Err(e) => log::warn!("Notas: una imagen se queda dentro de la nota: {e}"),
        }
    }
    n
}

/// Borra de `notas-imagenes` lo que ninguna nota usa. Sin tocar nada si hay un `notas-dañado-*` apartado (sus
/// notas podrían volver a necesitarlas). Devuelve cuántas borró.
fn purge_orphans(notes_file: &std::path::Path, all: &[Note]) -> usize {
    let imgs = images_dir(notes_file);
    let Ok(rd) = std::fs::read_dir(&imgs) else { return 0 };
    let aside = notes_file.parent().and_then(|d| std::fs::read_dir(d).ok()).is_some_and(|rd| rd.flatten().any(|e| e.file_name().to_string_lossy().starts_with("notas-dañado-")));
    if aside {
        return 0;
    }
    let used: std::collections::HashSet<&str> = all.iter().flat_map(|n| n.images.iter()).filter_map(|i| ref_name(i)).collect();
    let mut gone = 0;
    for e in rd.flatten() {
        let name = e.file_name().to_string_lossy().into_owned();
        if is_image_file_name(&name) && !used.contains(name.as_str()) && std::fs::remove_file(e.path()).is_ok() {
            gone += 1;
        }
    }
    gone
}

/// La imagen de una referencia, como `data:` URL para la interfaz.
fn read_image(imgs: &std::path::Path, name: &str) -> Result<String, String> {
    use base64::Engine;
    let bytes = std::fs::read(imgs.join(name)).map_err(|_| "La imagen ya no está en el disco.".to_string())?;
    let plain = crate::datacrypt::read(bytes).ok_or("Las notas están cifradas y bloqueadas: desbloquéalas en Ajustes → Seguridad.")?;
    let ext = name.rsplit_once('.').map_or("", |(_, e)| e);
    let mime = IMAGE_TYPES.iter().find(|(_, e)| *e == ext).map_or("image/png", |(m, _)| m);
    Ok(format!("data:{mime};base64,{}", base64::engine::general_purpose::STANDARD.encode(plain)))
}

/// Las notas que aún llevan imágenes dentro de `notas.json` (de antes) se pasan a archivos aparte, una vez. Con
/// las notas cifradas y bloqueadas no se puede: se hará la próxima vez.
fn migrate_images(app: &tauri::AppHandle) {
    let p = path(app);
    let pending = crate::paths::read_json::<Vec<Note>>(&p).iter().any(|n| n.images.iter().any(|i| i.starts_with("data:")));
    if !pending || (crate::datacrypt::enabled() && !crate::datacrypt::unlocked()) {
        return;
    }
    let _g = FILE_LOCK.lock().unwrap_or_else(|e| e.into_inner());
    let _x = crate::paths::CrossProcessLock::acquire("AdminOpsNotas");
    let Ok(mut all) = load_for_write(app, &p) else { return };
    let imgs = images_dir(&p);
    let moved: usize = all.iter_mut().map(|n| externalize(&imgs, &mut n.images, &crate::datacrypt::for_write, &crate::datacrypt::image_name)).sum();
    if moved == 0 {
        return;
    }
    match crate::paths::write_json(&p, &all) {
        Ok(()) => {
            log::info!("Notas: {moved} imagen(es) pasadas a archivos aparte");
            purge_orphans(&p, &all);
        }
        Err(e) => log::warn!("Notas: no se pudo guardar la migración de imágenes: {e}"),
    }
}

/// Cómo se abre (descifra si hace falta) lo leído. En producción es `datacrypt::read`.
type Opener<'a> = &'a dyn Fn(Vec<u8>) -> Option<Vec<u8>>;

/// Al activar o quitar el cifrado (datacrypt.rs): cada imagen pasa al nombre que le toca ahora (`namer`: el HMAC con
/// la clave de datos al cifrar, el sha256 del contenido al descifrar) y las notas apuntan al nuevo. Sin dejar nunca una
/// nota apuntando a una imagen que no existe: primero se escriben las imágenes con su nombre nuevo, luego las notas y
/// solo entonces se borran las viejas. Si algo falla antes de guardar las notas, todo sigue con los nombres de antes (lo
/// nuevo que se llegara a escribir queda huérfano y se borra con las huérfanas). Devuelve cuántas cambiaron de nombre.
fn rename_images(notes_file: &std::path::Path, open: Opener, seal: Sealer, namer: Namer) -> Result<usize, String> {
    let Ok(bytes) = std::fs::read(notes_file) else { return Ok(0) };
    let plain = open(bytes).ok_or("Las notas están cifradas y bloqueadas: desbloquéalas en Ajustes → Seguridad.")?;
    let mut all: Vec<Note> = serde_json::from_slice(&plain).map_err(|e| format!("El cuaderno de notas no se entiende: {e}"))?;
    let imgs = images_dir(notes_file);
    let mut used: Vec<String> = all.iter().flat_map(|n| n.images.iter()).filter_map(|i| ref_name(i)).map(str::to_string).collect();
    used.sort();
    used.dedup();
    // 1. Las imágenes con su nombre nuevo (las viejas siguen ahí).
    let mut renames: Vec<(String, String)> = Vec::new();
    for old in used {
        // Si ya no está en el disco, o no se puede abrir, se queda como estaba.
        let Ok(raw) = std::fs::read(imgs.join(&old)) else { continue };
        let Some(content) = open(raw) else {
            log::warn!("Notas: una imagen no se pudo abrir y conserva su nombre");
            continue;
        };
        let ext = old.rsplit_once('.').map_or("", |(_, e)| e);
        let new = format!("{}.{ext}", namer(&content));
        if new == old || !is_image_file_name(&new) {
            continue;
        }
        let file = imgs.join(&new);
        if !file.is_file() {
            let data = seal(&file, content)?;
            let tmp = crate::paths::tmp_for(&file);
            std::fs::write(&tmp, data).map_err(|e| e.to_string())?;
            std::fs::rename(&tmp, &file).map_err(|e| {
                let _ = std::fs::remove_file(&tmp);
                e.to_string()
            })?;
        }
        renames.push((old, new));
    }
    if renames.is_empty() {
        return Ok(0);
    }
    // 2. Las notas, apuntando a los nombres nuevos (de una vez: temporal y renombrado).
    for img in all.iter_mut().flat_map(|n| n.images.iter_mut().chain(n.image_text.iter_mut().map(|it| &mut it.image))) {
        let Some(name) = ref_name(img) else { continue };
        if let Some((_, new)) = renames.iter().find(|(old, _)| old == name) {
            *img = format!("img:{new}");
        }
    }
    let json = serde_json::to_string_pretty(&all).map_err(|e| e.to_string())?;
    let data = seal(notes_file, json.into_bytes())?;
    let tmp = crate::paths::tmp_for(notes_file);
    std::fs::write(&tmp, data).map_err(|e| e.to_string())?;
    std::fs::rename(&tmp, notes_file).map_err(|e| {
        let _ = std::fs::remove_file(&tmp);
        e.to_string()
    })?;
    // 3. Las viejas, que ya no usa ninguna nota. Con un cuaderno dañado apartado se dejan: sus notas podrían volver a
    // necesitarlas (como en `purge_orphans`).
    let aside = notes_file.parent().and_then(|d| std::fs::read_dir(d).ok()).is_some_and(|rd| rd.flatten().any(|e| e.file_name().to_string_lossy().starts_with("notas-dañado-")));
    if !aside {
        for (old, _) in &renames {
            let _ = std::fs::remove_file(imgs.join(old));
        }
    }
    Ok(renames.len())
}

/// `rename_images` con el cifrado de verdad, para datacrypt.rs al activar o quitar el cifrado (con la clave abierta).
/// `dir` es la carpeta de datos (la de `notas.json`).
pub fn rename_images_for_crypt(dir: &std::path::Path) -> Result<usize, String> {
    let _g = FILE_LOCK.lock().unwrap_or_else(|e| e.into_inner());
    let _x = crate::paths::CrossProcessLock::acquire("AdminOpsNotas");
    rename_images(&dir.join("notas.json"), &crate::datacrypt::read, &crate::datacrypt::for_write, &crate::datacrypt::image_name)
}

/// Una imagen de una nota como `data:` URL (la interfaz la pide por su referencia `img:…`).
#[tauri::command]
pub fn notes_image(app: tauri::AppHandle, name: String) -> Result<String, String> {
    let file = ref_name(&name).ok_or("Imagen no válida.")?;
    read_image(&images_dir(&path(&app)), file)
}

fn path(app: &tauri::AppHandle) -> std::path::PathBuf {
    crate::paths::shared_data_dir(app).join("notas.json")
}

fn now_ms() -> u64 {
    std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis() as u64).unwrap_or(0)
}

/// Las notas para cambiarlas. Si `notas.json` existe y no se entiende (dañado), se aparta a `notas-dañado-….json`
/// antes de seguir: así guardar una nota nueva no pisa las demás. Cifrado y bloqueado, error (nada se toca).
/// Las notas que sonaron con el cuaderno bloqueado se ponen al día en memoria (se guardan con el cambio que sigue).
fn load_for_write(app: &tauri::AppHandle, p: &std::path::Path) -> Result<Vec<Note>, String> {
    let Ok(bytes) = std::fs::read(p) else { return Ok(Vec::new()) };
    let plain = crate::datacrypt::read(bytes).ok_or("Las notas están cifradas y bloqueadas: desbloquéalas en Ajustes → Seguridad.")?;
    match serde_json::from_slice::<Vec<Note>>(&plain) {
        Ok(mut v) => {
            reconcile(&mut v, &crate::paths::read_json::<Vec<Alert>>(&index_path(app)));
            Ok(v)
        }
        Err(e) => {
            let aside = p.with_file_name(format!("notas-dañado-{}.json", now_ms()));
            std::fs::rename(p, &aside).map_err(|err| format!("El cuaderno de notas está dañado y no se pudo apartar: {err}"))?;
            log::warn!("notas.json dañado ({e}); apartado en {}", aside.display());
            Ok(Vec::new())
        }
    }
}

/// Fijadas primero; luego la última tocada.
pub fn sorted(mut v: Vec<Note>) -> Vec<Note> {
    v.sort_by(|a, b| b.pinned.cmp(&a.pinned).then(b.updated.cmp(&a.updated)));
    v
}

/// Para buscar (Ctrl+K): las notas sin sus imágenes, que pueden pesar mucho. De lo leído en las capturas queda el
/// texto, sin las zonas de cada palabra.
#[tauri::command]
pub fn notes_index(app: tauri::AppHandle) -> Vec<Note> {
    notes_list(app)
        .into_iter()
        .map(|n| {
            let image_text = n.image_text.into_iter().map(|it| ImageText { words: Vec::new(), ..it }).collect();
            Note { images: Vec::new(), image_text, ..n }
        })
        .collect()
}

#[tauri::command]
pub fn notes_list(app: tauri::AppHandle) -> Vec<Note> {
    migrate_images(&app);
    let mut v: Vec<Note> = crate::paths::read_json(&path(&app));
    reconcile(&mut v, &crate::paths::read_json::<Vec<Alert>>(&index_path(&app)));
    sorted(v)
}

/// Crea (sin id) o guarda una nota. Una nota sin título ni texto no se guarda.
#[tauri::command]
pub fn notes_save(app: tauri::AppHandle, note: Note) -> Result<Note, String> {
    if note.title.trim().is_empty() && note.text.trim().is_empty() && note.images.is_empty() {
        return Err("La nota está vacía.".into());
    }
    if note.text.len() > 200_000 {
        return Err("La nota es demasiado larga.".into());
    }
    valid_images(&note.images)?;
    let _g = FILE_LOCK.lock().unwrap_or_else(|e| e.into_inner());
    let _x = crate::paths::CrossProcessLock::acquire("AdminOpsNotas");
    let p = path(&app);
    let mut all = load_for_write(&app, &p)?;
    let t = now_ms();
    // Las imágenes nuevas (data:) pasan a archivo; las que ya son referencia tienen que seguir existiendo.
    let mut images = note.images.clone();
    externalize(&images_dir(&p), &mut images, &crate::datacrypt::for_write, &crate::datacrypt::image_name);
    if images.iter().filter_map(|i| ref_name(i)).any(|n| !images_dir(&p).join(n).is_file()) {
        return Err("Una imagen de la nota ya no está en el disco: quítala y vuelve a pegarla.".into());
    }
    let saved = match all.iter_mut().find(|n| !note.id.is_empty() && n.id == note.id) {
        Some(n) => {
            n.title = note.title.trim().to_string();
            n.text = note.text;
            n.images = images;
            // Lo leído de las imágenes que ya no están en la nota se va con ellas.
            let kept = n.images.clone();
            n.image_text.retain(|it| kept.contains(&it.image));
            n.pinned = note.pinned;
            // Un aviso ya pasado que llega desde la interfaz es una copia vieja (el hilo ya avisó): no vuelve a sonar.
            // Si la nota se repite, el hilo ya la dejó en el siguiente aviso: se conserva ese.
            n.remind_at = match note.remind_at {
                Some(r) if r > t => Some(r),
                Some(_) => n.remind_at.filter(|r| *r > t),
                None => None,
            };
            n.remind_repeat = clean_repeat(note.remind_repeat, n.remind_at);
            // El día de la serie mensual: el de la hora que acaba de elegir el usuario, o el que ya tenía la serie.
            let chosen = matches!(note.remind_at, Some(r) if r > t);
            n.remind_dom = match (n.remind_repeat.as_deref(), chosen) {
                (Some("monthly"), true) => n.remind_at.and_then(local_dom),
                (Some("monthly"), false) => n.remind_dom.or_else(|| n.remind_at.and_then(local_dom)),
                _ => None,
            };
            n.updated = t;
            n.clone()
        }
        None => {
            let remind_at = note.remind_at.filter(|r| *r > t);
            let n = Note { id: format!("n{t}"), title: note.title.trim().to_string(), text: note.text, created: t, updated: t, pinned: note.pinned, images, remind_at, remind_repeat: clean_repeat(note.remind_repeat, remind_at), remind_dom: None, image_text: Vec::new() };
            let mut n = n;
            if n.remind_repeat.as_deref() == Some("monthly") {
                n.remind_dom = n.remind_at.and_then(local_dom);
            }
            all.push(n.clone());
            n
        }
    };
    crate::paths::write_json(&p, &all)?;
    sync_index(&index_path(&app), &all);
    purge_orphans(&p, &all);
    // Las capturas nuevas se leen después, sin hacer esperar al guardado.
    if saved.images.iter().any(|i| is_ref(i) && !saved.image_text.iter().any(|it| &it.image == i)) {
        spawn_ocr(app.clone());
    }
    Ok(saved)
}

// ---------- Texto de las capturas (OCR) ----------

/// Hay un hilo leyendo capturas: no se lanza otro.
static OCR_RUNNING: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);

/// La primera imagen (nota, referencia) que aún no se ha leído.
fn next_unread(all: &[Note]) -> Option<(String, String)> {
    all.iter().find_map(|n| n.images.iter().find(|i| is_ref(i) && !n.image_text.iter().any(|it| &it.image == *i)).map(|i| (n.id.clone(), i.clone())))
}

/// Guarda lo leído en su nota, si la nota sigue teniendo esa imagen. `true` si se guardó algo.
fn put_image_text(all: &mut [Note], note_id: &str, it: ImageText) -> bool {
    let Some(n) = all.iter_mut().find(|n| n.id == note_id) else { return false };
    if !n.images.contains(&it.image) || n.image_text.iter().any(|x| x.image == it.image) {
        return false;
    }
    n.image_text.push(it);
    true
}

/// Lo leído en una imagen. Si esa imagen no se puede leer (dañada, ilegible), queda vacía y no se reintenta cada vez.
/// `None` si no hay con qué leer (`ocr::NO_ENGINE`: ningún idioma con reconocimiento de texto): no se da por leída,
/// y se vuelve a intentar más adelante (al abrir AdminOps, al guardar una nota, al desbloquear el cuaderno).
fn read_image_text(imgs: &std::path::Path, image: &str, ocr: &dyn Fn(Vec<u8>) -> Result<Vec<crate::ocr::OcrWord>, String>) -> Option<ImageText> {
    let words = match ref_name(image).and_then(|name| std::fs::read(imgs.join(name)).ok()).and_then(crate::datacrypt::read) {
        Some(bytes) => match ocr(bytes) {
            Ok(w) => w,
            Err(e) if e == crate::ocr::NO_ENGINE => return None,
            Err(e) => {
                log::info!("Notas: una captura no se pudo leer con el OCR: {e}");
                Vec::new()
            }
        },
        None => Vec::new(),
    };
    Some(ImageText { image: image.to_string(), text: crate::ocr::words_text(&words), words })
}

/// Lee, una a una, las imágenes de las notas que aún no tienen su texto, y lo guarda en la nota (sin cambiar su
/// fecha). El OCR va fuera del candado: guardar otra nota mientras tanto no espera. Con el cuaderno cifrado y
/// bloqueado no hace nada (se hará la próxima vez).
fn ocr_pending(app: &tauri::AppHandle) {
    use tauri::Emitter;
    let p = path(app);
    let imgs = images_dir(&p);
    // Como mucho 200 por pasada (un cuaderno enorme de antes se termina en las siguientes).
    for _ in 0..200 {
        if crate::datacrypt::enabled() && !crate::datacrypt::unlocked() {
            return;
        }
        let all: Vec<Note> = crate::paths::read_json(&p);
        let Some((note_id, image)) = next_unread(&all) else { return };
        // Sin motor de OCR no se lee ninguna: se para sin marcarlas (se reintentará).
        let Some(it) = read_image_text(&imgs, &image, &crate::ocr::words_from_bytes) else {
            log::info!("Notas: {}", crate::ocr::NO_ENGINE);
            return;
        };
        // Sin acaparar el procesador: un cuaderno lleno de capturas de antes se lee poco a poco.
        std::thread::sleep(std::time::Duration::from_millis(300));
        let _g = FILE_LOCK.lock().unwrap_or_else(|e| e.into_inner());
        let _x = crate::paths::CrossProcessLock::acquire("AdminOpsNotas");
        let Ok(mut all) = load_for_write(app, &p) else { return };
        if put_image_text(&mut all, &note_id, it) {
            if crate::paths::write_json(&p, &all).is_err() {
                return;
            }
            let _ = app.emit("notes-changed", ());
        } else if next_unread(&all).as_ref() == Some(&(note_id, image)) {
            // No se pudo guardar y seguiría siendo la siguiente: se para para no dar vueltas.
            return;
        }
    }
}

/// La app, para leer las capturas pendientes al desbloquear (`after_unlock`), que no la tiene a mano.
static OCR_APP: std::sync::OnceLock<tauri::AppHandle> = std::sync::OnceLock::new();

/// Al desbloquear los datos cifrados (PIN, contraseña o clave de rescate): las capturas que quedaron sin leer mientras
/// el cuaderno estaba bloqueado se leen ahora. Antes de abrir AdminOps del todo no hace nada (lo hará `start`).
pub fn after_unlock() {
    if let Some(app) = OCR_APP.get() {
        spawn_ocr(app.clone());
    }
}

fn spawn_ocr(app: tauri::AppHandle) {
    use std::sync::atomic::Ordering;
    let _ = OCR_APP.set(app.clone());
    if OCR_RUNNING.swap(true, Ordering::SeqCst) {
        return;
    }
    std::thread::spawn(move || {
        // Una nota guardada justo cuando una pasada terminaba no lanzó otra: se mira otra vez (dos como mucho, por si
        // algo impide guardar y la misma imagen seguiría pendiente para siempre).
        for _ in 0..3 {
            ocr_pending(&app);
            OCR_RUNNING.store(false, Ordering::SeqCst);
            let pending = next_unread(&crate::paths::read_json::<Vec<Note>>(&path(&app))).is_some();
            let locked = crate::datacrypt::enabled() && !crate::datacrypt::unlocked();
            if !pending || locked || OCR_RUNNING.swap(true, Ordering::SeqCst) {
                return;
            }
        }
        OCR_RUNNING.store(false, Ordering::SeqCst);
    });
}

#[tauri::command]
pub fn notes_delete(app: tauri::AppHandle, id: String) -> Result<(), String> {
    let _g = FILE_LOCK.lock().unwrap_or_else(|e| e.into_inner());
    let _x = crate::paths::CrossProcessLock::acquire("AdminOpsNotas");
    let p = path(&app);
    let mut all = load_for_write(&app, &p)?;
    all.retain(|n| n.id != id);
    crate::paths::write_json(&p, &all)?;
    sync_index(&index_path(&app), &all);
    purge_orphans(&p, &all);
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use chrono::{FixedOffset, Utc};

    fn utc_ms(y: i32, m: u32, d: u32, h: u32, min: u32) -> u64 {
        Utc.with_ymd_and_hms(y, m, d, h, min, 0).unwrap().timestamp_millis() as u64
    }

    // ---------- Imágenes en archivos aparte ----------

    /// Un PNG mínimo de 1×1 (válido), como data: URL.
    const PNG: &str = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==";

    fn tmp_dir(tag: &str) -> std::path::PathBuf {
        let d = std::env::temp_dir().join(format!("adminops-notas-{tag}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&d);
        std::fs::create_dir_all(&d).unwrap();
        d
    }

    fn plain(_: &std::path::Path, b: Vec<u8>) -> Result<Vec<u8>, String> {
        Ok(b)
    }

    /// «Cifrado» de pruebas: delante va una marca que el contenido original no tiene.
    fn marked(_: &std::path::Path, b: Vec<u8>) -> Result<Vec<u8>, String> {
        let mut o = b"AOD1-prueba".to_vec();
        o.extend(b);
        Ok(o)
    }

    #[test]
    fn referencias_de_imagen_solo_las_validas() {
        let h = "ab".repeat(32);
        assert!(is_ref(&format!("img:{h}.png")));
        assert!(is_ref(&format!("img:{h}.jpg")));
        for malo in [format!("img:{h}.exe"), format!("img:{}.png", "ab".repeat(31)), format!("img:../{h}.png"), format!("img:{}.png", "AB".repeat(32)), "img:".to_string(), format!("{h}.png"), format!("img:{h}")] {
            assert!(!is_ref(&malo), "{malo}");
        }
        assert!(valid_images(&[format!("img:{h}.png"), PNG.to_string()]).is_ok());
        assert!(valid_images(&["img:../../x.png".to_string()]).is_err());
        assert!(valid_images(&vec![PNG.to_string(); 7]).is_err(), "como mucho 6");
        let grande = format!("data:image/png;base64,{}", "A".repeat(MAX_IMAGE));
        assert!(valid_images(&[grande]).is_err(), "3 MB como mucho");
    }

    #[test]
    fn una_imagen_se_guarda_una_vez_por_su_contenido() {
        let d = tmp_dir("hash");
        let imgs = d.join(IMAGES_DIR);
        let mut v = vec![PNG.to_string(), PNG.to_string(), "texto raro".to_string()];
        assert_eq!(externalize(&imgs, &mut v, &plain, &hash_hex), 2);
        assert!(v[0].starts_with("img:") && v[0].ends_with(".png"));
        assert_eq!(v[0], v[1], "el mismo contenido es el mismo archivo");
        assert_eq!(v[2], "texto raro");
        assert_eq!(std::fs::read_dir(&imgs).unwrap().count(), 1);
        // El nombre es el sha256 del contenido.
        let (bytes, _) = decode_data_url(PNG).unwrap();
        assert_eq!(v[0], format!("img:{}.png", hash_hex(&bytes)));
        assert_eq!(std::fs::read(imgs.join(ref_name(&v[0]).unwrap())).unwrap(), bytes);
        // Y vuelve igual por la interfaz.
        assert_eq!(read_image(&imgs, ref_name(&v[0]).unwrap()).unwrap(), PNG);
        let _ = std::fs::remove_dir_all(&d);
    }

    #[test]
    fn lo_que_no_se_puede_pasar_se_queda_dentro() {
        let d = tmp_dir("keep");
        let imgs = d.join(IMAGES_DIR);
        let raro = "data:image/xyz;base64,AAAA".to_string();
        let roto = "data:image/png;base64,###".to_string();
        let mut v = vec![raro.clone(), roto.clone()];
        assert_eq!(externalize(&imgs, &mut v, &plain, &hash_hex), 0);
        assert_eq!(v, [raro, roto]);
        // Si cifrar falla (cifrado y bloqueado), la imagen sigue en la nota.
        let bloqueado = |_: &std::path::Path, _: Vec<u8>| -> Result<Vec<u8>, String> { Err("bloqueado".into()) };
        let mut w = vec![PNG.to_string()];
        assert_eq!(externalize(&imgs, &mut w, &bloqueado, &hash_hex), 0);
        assert_eq!(w[0], PNG);
        let _ = std::fs::remove_dir_all(&d);
    }

    #[test]
    fn con_cifrado_el_archivo_no_lleva_la_imagen_en_claro() {
        let d = tmp_dir("seal");
        let imgs = d.join(IMAGES_DIR);
        let mut v = vec![PNG.to_string()];
        // Con cifrado el nombre no es el sha256 del contenido (lo da `image_name`; aquí, uno de prueba).
        let otro = |b: &[u8]| hash_hex(&[b"otra-clave".as_slice(), b].concat());
        externalize(&imgs, &mut v, &marked, &otro);
        let bytes = std::fs::read(imgs.join(ref_name(&v[0]).unwrap())).unwrap();
        assert!(bytes.starts_with(b"AOD1-prueba"));
        let (claro, _) = decode_data_url(PNG).unwrap();
        assert_ne!(v[0], format!("img:{}.png", hash_hex(&claro)), "el nombre no delata el contenido");
        // Y sigue siendo una referencia válida (la migración y las huérfanas la reconocen).
        assert!(is_ref(&v[0]));
        let _ = std::fs::remove_dir_all(&d);
    }

    #[test]
    fn las_huerfanas_se_borran_y_lo_ajeno_no() {
        let d = tmp_dir("purge");
        let notes = d.join("notas.json");
        let imgs = d.join(IMAGES_DIR);
        let mut a = vec![PNG.to_string()];
        externalize(&imgs, &mut a, &plain, &hash_hex);
        let usada = ref_name(&a[0]).unwrap().to_string();
        let huerfana = format!("{}.png", "cd".repeat(32));
        std::fs::write(imgs.join(&huerfana), b"x").unwrap();
        std::fs::write(imgs.join("notas-de-alguien.txt"), b"no es mia").unwrap();
        let all = vec![Note { id: "a".into(), images: a, ..Default::default() }];
        assert_eq!(purge_orphans(&notes, &all), 1);
        assert!(imgs.join(&usada).is_file());
        assert!(!imgs.join(&huerfana).exists());
        assert!(imgs.join("notas-de-alguien.txt").is_file());
        // Sin notas, se va la última imagen.
        assert_eq!(purge_orphans(&notes, &[]), 1);
        assert!(!imgs.join(&usada).exists());
        let _ = std::fs::remove_dir_all(&d);
    }

    #[test]
    fn con_un_cuaderno_danado_apartado_no_se_borra_nada() {
        let d = tmp_dir("aside");
        let notes = d.join("notas.json");
        let imgs = d.join(IMAGES_DIR);
        let mut a = vec![PNG.to_string()];
        externalize(&imgs, &mut a, &plain, &hash_hex);
        std::fs::write(d.join("notas-dañado-123.json"), b"[roto").unwrap();
        assert_eq!(purge_orphans(&notes, &[]), 0);
        assert!(imgs.join(ref_name(&a[0]).unwrap()).is_file());
        let _ = std::fs::remove_dir_all(&d);
    }

    fn opened(b: Vec<u8>) -> Option<Vec<u8>> {
        Some(b.strip_prefix(b"AOD1-prueba".as_slice()).map(<[u8]>::to_vec).unwrap_or(b))
    }

    /// El nombre «con clave» de pruebas (en producción, el HMAC de `datacrypt::image_name`).
    fn keyed(b: &[u8]) -> String {
        hash_hex(&[b"clave-de-prueba".as_slice(), b].concat())
    }

    fn write_notes(notes: &std::path::Path, all: &[Note]) {
        std::fs::write(notes, serde_json::to_vec(all).unwrap()).unwrap();
    }

    fn read_notes(notes: &std::path::Path) -> Vec<Note> {
        serde_json::from_slice(&opened(std::fs::read(notes).unwrap()).unwrap()).unwrap()
    }

    /// Cada referencia de cada nota (menos las de `missing`, que ya faltaban antes) apunta a un archivo que existe.
    fn all_refs_exist(notes: &std::path::Path, missing: &[&str]) -> bool {
        let imgs = images_dir(notes);
        read_notes(notes).iter().flat_map(|n| n.images.iter()).filter(|i| !missing.contains(&i.as_str())).filter_map(|i| ref_name(i)).all(|n| imgs.join(n).is_file())
    }

    #[test]
    fn al_cifrar_las_imagenes_cambian_de_nombre_y_las_notas_tambien() {
        let d = tmp_dir("rename");
        let notes = d.join("notas.json");
        let imgs = d.join(IMAGES_DIR);
        // Dos notas con la misma imagen (sha256), otra con una distinta, una que ya no está y una que sigue dentro.
        let mut a = vec![PNG.to_string()];
        externalize(&imgs, &mut a, &plain, &hash_hex);
        let otra = b"otra captura".to_vec();
        let b = store_image(&imgs, &otra, "jpg", &plain, &hash_hex).unwrap();
        let falta = format!("img:{}.png", "ef".repeat(32));
        let all = vec![
            Note { id: "1".into(), images: vec![a[0].clone(), b.clone()], ..Default::default() },
            Note { id: "2".into(), images: vec![a[0].clone(), falta.clone(), "data:image/png;base64,###".into()], ..Default::default() },
        ];
        write_notes(&notes, &all);
        assert_eq!(rename_images(&notes, &opened, &marked, &keyed).unwrap(), 2);
        let (png, _) = decode_data_url(PNG).unwrap();
        let nuevo_a = format!("img:{}.png", keyed(&png));
        let nuevo_b = format!("img:{}.jpg", keyed(&otra));
        let v = read_notes(&notes);
        assert_eq!(v[0].images, [nuevo_a.clone(), nuevo_b.clone()]);
        assert_eq!(v[1].images, [nuevo_a.clone(), falta.clone(), "data:image/png;base64,###".to_string()], "lo que falta o sigue dentro no se toca");
        assert!(std::fs::read(&notes).unwrap().starts_with(b"AOD1-prueba"), "las notas se guardan cifradas");
        // Las viejas ya no están; las nuevas, cifradas.
        assert!(!imgs.join(ref_name(&a[0]).unwrap()).exists() && !imgs.join(ref_name(&b).unwrap()).exists());
        let disco = std::fs::read(imgs.join(ref_name(&nuevo_a).unwrap())).unwrap();
        assert!(disco.starts_with(b"AOD1-prueba"));
        assert_eq!(opened(disco).unwrap(), png);
        assert!(all_refs_exist(&notes, &[&falta]));
        // Repetir no cambia nada.
        assert_eq!(rename_images(&notes, &opened, &marked, &keyed).unwrap(), 0);
        // Al quitar el cifrado, vuelven al sha256 del contenido, en claro.
        assert_eq!(rename_images(&notes, &opened, &plain, &hash_hex).unwrap(), 2);
        let v = read_notes(&notes);
        assert_eq!(v[0].images, [format!("img:{}.png", hash_hex(&png)), format!("img:{}.jpg", hash_hex(&otra))]);
        assert!(all_refs_exist(&notes, &[&falta]));
        assert!(!imgs.join(ref_name(&nuevo_a).unwrap()).exists());
        let _ = std::fs::remove_dir_all(&d);
    }

    #[test]
    fn si_falla_a_mitad_ninguna_nota_se_queda_sin_imagen() {
        let d = tmp_dir("rename-fail");
        let notes = d.join("notas.json");
        let imgs = d.join(IMAGES_DIR);
        let a = store_image(&imgs, b"primera", "png", &plain, &hash_hex).unwrap();
        let b = store_image(&imgs, b"segunda", "png", &plain, &hash_hex).unwrap();
        write_notes(&notes, &[Note { id: "1".into(), images: vec![a.clone(), b.clone()], ..Default::default() }]);
        let antes = std::fs::read(&notes).unwrap();
        // La segunda imagen no se puede escribir (disco lleno, bloqueado…).
        let falla = |p: &std::path::Path, bytes: Vec<u8>| -> Result<Vec<u8>, String> {
            if bytes == b"segunda" { Err("sin sitio".into()) } else { marked(p, bytes) }
        };
        assert!(rename_images(&notes, &opened, &falla, &keyed).is_err());
        assert_eq!(std::fs::read(&notes).unwrap(), antes, "las notas no se tocan");
        assert!(imgs.join(ref_name(&a).unwrap()).is_file() && imgs.join(ref_name(&b).unwrap()).is_file(), "las viejas siguen");
        assert!(all_refs_exist(&notes, &[]));
        // Si lo que falla es guardar las notas, tampoco.
        let notas_fallan = |p: &std::path::Path, bytes: Vec<u8>| -> Result<Vec<u8>, String> {
            if p == notes.as_path() { Err("sin sitio".into()) } else { marked(p, bytes) }
        };
        assert!(rename_images(&notes, &opened, &notas_fallan, &keyed).is_err());
        assert_eq!(std::fs::read(&notes).unwrap(), antes);
        assert!(all_refs_exist(&notes, &[]));
        // Lo nuevo que quedó a medias es huérfano: se va con las huérfanas, y las de las notas se quedan.
        purge_orphans(&notes, &read_notes(&notes));
        assert_eq!(std::fs::read_dir(&imgs).unwrap().count(), 2);
        assert!(all_refs_exist(&notes, &[]));
        let _ = std::fs::remove_dir_all(&d);
    }

    #[test]
    fn la_interfaz_no_puede_pedir_otra_ruta() {
        assert!(ref_name("img:../../Windows/win.ini").is_none());
        assert!(ref_name(&format!("img:{}.png", "0".repeat(64))).is_some());
    }

    #[test]
    fn fijadas_primero_y_luego_lo_ultimo() {
        let n = |id: &str, updated: u64, pinned: bool| Note { id: id.into(), updated, pinned, ..Default::default() };
        let v = sorted(vec![n("a", 1, false), n("b", 5, false), n("c", 2, true)]);
        assert_eq!(v.iter().map(|x| x.id.as_str()).collect::<Vec<_>>(), ["c", "b", "a"]);
    }

    #[test]
    fn avisos_vencidos_se_quitan() {
        let n = |id: &str, r: Option<u64>| Note { id: id.into(), remind_at: r, ..Default::default() };
        let mut v = vec![n("a", Some(100)), n("b", Some(900)), n("c", None)];
        let due = take_due(&mut v, 500);
        assert_eq!(due.iter().map(|x| x.id.as_str()).collect::<Vec<_>>(), ["a"]);
        assert_eq!(v[0].remind_at, None);
        assert_eq!(v[1].remind_at, Some(900));
    }

    #[test]
    fn notas_antiguas_sin_aviso_se_leen() {
        let n: Note = serde_json::from_str(r#"{"id":"x","title":"t"}"#).unwrap();
        assert_eq!(n.remind_at, None);
        assert_eq!(n.remind_repeat, None);
    }

    #[test]
    fn cada_dia_cada_semana_y_cada_mes() {
        let from = utc_ms(2025, 3, 10, 9, 0); // lunes
        assert_eq!(next_remind_in(&Utc, from, "daily", from), Some(utc_ms(2025, 3, 11, 9, 0)));
        assert_eq!(next_remind_in(&Utc, from, "weekly", from), Some(utc_ms(2025, 3, 17, 9, 0)));
        assert_eq!(next_remind_in(&Utc, from, "monthly", from), Some(utc_ms(2025, 4, 10, 9, 0)));
        assert_eq!(next_remind_in(&Utc, from, "yearly", from), None);
    }

    #[test]
    fn fin_de_mes_usa_el_ultimo_dia() {
        assert_eq!(next_remind_in(&Utc, utc_ms(2025, 1, 31, 9, 0), "monthly", 0), Some(utc_ms(2025, 2, 28, 9, 0)));
        assert_eq!(next_remind_in(&Utc, utc_ms(2024, 1, 31, 9, 0), "monthly", 0), Some(utc_ms(2024, 2, 29, 9, 0)));
        assert_eq!(next_remind_in(&Utc, utc_ms(2025, 3, 31, 9, 0), "monthly", 0), Some(utc_ms(2025, 4, 30, 9, 0)));
        // Con el día de la serie, tras febrero (28) marzo vuelve al 31 y abril se queda en el 30.
        assert_eq!(next_remind_dom(&Utc, utc_ms(2025, 2, 28, 9, 0), "monthly", 0, Some(31)), Some(utc_ms(2025, 3, 31, 9, 0)));
        assert_eq!(next_remind_dom(&Utc, utc_ms(2025, 3, 31, 9, 0), "monthly", 0, Some(31)), Some(utc_ms(2025, 4, 30, 9, 0)));
        assert_eq!(next_remind_dom(&Utc, utc_ms(2025, 4, 30, 9, 0), "monthly", 0, Some(31)), Some(utc_ms(2025, 5, 31, 9, 0)));
    }

    #[test]
    fn cambio_de_ano() {
        assert_eq!(next_remind_in(&Utc, utc_ms(2025, 12, 31, 23, 30), "daily", 0), Some(utc_ms(2026, 1, 1, 23, 30)));
        assert_eq!(next_remind_in(&Utc, utc_ms(2025, 12, 29, 8, 0), "weekly", 0), Some(utc_ms(2026, 1, 5, 8, 0)));
        assert_eq!(next_remind_in(&Utc, utc_ms(2025, 12, 15, 8, 0), "monthly", 0), Some(utc_ms(2026, 1, 15, 8, 0)));
    }

    #[test]
    fn si_quedaron_varios_atras_salta_al_proximo_futuro() {
        let from = utc_ms(2025, 3, 10, 9, 0);
        let now = utc_ms(2025, 3, 20, 12, 0);
        assert_eq!(next_remind_in(&Utc, from, "daily", now), Some(utc_ms(2025, 3, 21, 9, 0)));
        assert_eq!(next_remind_in(&Utc, from, "weekly", now), Some(utc_ms(2025, 3, 24, 9, 0)));
        assert_eq!(next_remind_in(&Utc, from, "monthly", utc_ms(2025, 6, 11, 0, 0)), Some(utc_ms(2025, 7, 10, 9, 0)));
        // Justo en la hora: ya sonó, el siguiente es el de después.
        assert_eq!(next_remind_in(&Utc, from, "daily", utc_ms(2025, 3, 11, 9, 0)), Some(utc_ms(2025, 3, 12, 9, 0)));
    }

    #[test]
    fn la_hora_se_cuenta_en_el_reloj_local() {
        // 23:30 en UTC+2 es 21:30 en UTC; cerca de medianoche el día local cambia antes que el UTC.
        let tz = FixedOffset::east_opt(2 * 3600).unwrap();
        let from = utc_ms(2025, 1, 31, 21, 30); // 31 ene 23:30 local
        assert_eq!(next_remind_in(&tz, from, "monthly", 0), Some(utc_ms(2025, 2, 28, 21, 30)));
    }

    #[test]
    fn al_vencer_una_nota_que_se_repite_pasa_a_la_siguiente() {
        let n = |id: &str, r: Option<u64>, rep: Option<&str>| Note { id: id.into(), remind_at: r, remind_repeat: rep.map(String::from), ..Default::default() };
        let from = utc_ms(2025, 3, 10, 9, 0);
        let mut v = vec![n("a", Some(from), Some("weekly")), n("b", Some(from), None), n("c", Some(from + 10_000_000_000), Some("daily"))];
        let due = take_due_in(&Utc, &mut v, from + 1000);
        assert_eq!(due.iter().map(|x| x.id.as_str()).collect::<Vec<_>>(), ["a", "b"]);
        assert_eq!(v[0].remind_at, Some(utc_ms(2025, 3, 17, 9, 0)));
        assert_eq!(v[0].remind_repeat.as_deref(), Some("weekly"));
        assert_eq!((v[1].remind_at, v[1].remind_repeat.clone()), (None, None));
        assert_eq!(v[2].remind_at, Some(from + 10_000_000_000), "la que no venció no se toca");
    }

    #[test]
    fn la_repeticion_solo_vale_con_aviso_y_conocida() {
        assert_eq!(clean_repeat(Some("daily".into()), Some(5)), Some("daily".into()));
        assert_eq!(clean_repeat(Some("daily".into()), None), None);
        assert_eq!(clean_repeat(Some("cada rato".into()), Some(5)), None);
    }

    #[test]
    fn el_indice_no_lleva_titulo_ni_texto() {
        let n = Note { id: "n1".into(), title: "Contraseña del router".into(), text: "admin / 1234".into(), remind_at: Some(77), remind_repeat: Some("weekly".into()), ..Default::default() };
        let sin = Note { id: "n2".into(), title: "Sin aviso".into(), ..Default::default() };
        let json = serde_json::to_string(&index_from(&[n, sin])).unwrap();
        assert_eq!(json, r#"[{"id":"n1","remindAt":77,"remindRepeat":"weekly","remindDom":null,"firedFor":null}]"#);
        assert!(!json.contains("router") && !json.contains("1234"));
    }

    #[test]
    fn con_el_cuaderno_bloqueado_suena_y_al_desbloquear_se_pone_al_dia() {
        let from = utc_ms(2025, 3, 10, 9, 0);
        let now = from + 60_000;
        let mut idx = vec![
            Alert { id: "una".into(), remind_at: Some(from), ..Default::default() },
            Alert { id: "semana".into(), remind_at: Some(from), remind_repeat: Some("weekly".into()), ..Default::default() },
            Alert { id: "futura".into(), remind_at: Some(from + 9_999_999), ..Default::default() },
        ];
        assert_eq!(fire_locked_in(&Utc, &mut idx, now), 2);
        // Otra pasada seguida no repite el aviso.
        assert_eq!(fire_locked_in(&Utc, &mut idx, now), 0);
        assert_eq!(idx[0].remind_at, None);
        assert_eq!(idx[1].remind_at, Some(utc_ms(2025, 3, 17, 9, 0)));
        assert_eq!(idx[2].remind_at, Some(from + 9_999_999));

        // Al desbloquear: las notas conservan la hora vieja y se ponen al día; las que no coinciden no se tocan.
        let note = |id: &str, r: u64, rep: Option<&str>| Note { id: id.into(), remind_at: Some(r), remind_repeat: rep.map(String::from), ..Default::default() };
        let mut notes = vec![note("una", from, None), note("semana", from, Some("weekly")), note("futura", from + 9_999_999, None), note("editada", from + 5, None)];
        idx.push(Alert { id: "editada".into(), remind_at: None, fired_for: Some(from), ..Default::default() });
        assert!(reconcile(&mut notes, &idx));
        assert_eq!(notes[0].remind_at, None);
        assert_eq!(notes[1].remind_at, Some(utc_ms(2025, 3, 17, 9, 0)));
        assert_eq!(notes[1].remind_repeat.as_deref(), Some("weekly"));
        assert_eq!(notes[2].remind_at, Some(from + 9_999_999));
        assert_eq!(notes[3].remind_at, Some(from + 5), "una nota con otra hora no se pisa");
        // Repetir la puesta al día no cambia nada más.
        assert!(!reconcile(&mut notes, &idx));
    }

    // ---------- Texto de las capturas ----------

    /// Sin motor de OCR la captura no se da por leída (se reintentará); una captura ilegible, sí (vacía).
    #[test]
    fn sin_ocr_no_se_marca_como_leida() {
        let dir = std::env::temp_dir().join(format!("adminops-ocr-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let image = format!("img:{}.png", "c".repeat(64));
        std::fs::write(dir.join(ref_name(&image).unwrap()), b"png").unwrap();
        assert!(read_image_text(&dir, &image, &|_| Err(crate::ocr::NO_ENGINE.into())).is_none());
        let bad = read_image_text(&dir, &image, &|_| Err("imagen dañada".into())).unwrap();
        assert!(bad.text.is_empty() && bad.words.is_empty());
        let w = crate::ocr::OcrWord { t: "hola".into(), ..Default::default() };
        assert_eq!(read_image_text(&dir, &image, &|_| Ok(vec![w.clone()])).unwrap().text, "hola");
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn la_siguiente_captura_por_leer_y_guardar_lo_leido() {
        let img = |c: char| format!("img:{}.png", c.to_string().repeat(64));
        let (a, b) = (img('a'), img('b'));
        let leida = ImageText { image: a.clone(), text: "0x80070643".into(), words: Vec::new() };
        let mut all = vec![
            Note { id: "1".into(), images: vec![a.clone()], image_text: vec![leida.clone()], ..Default::default() },
            Note { id: "2".into(), images: vec!["data:image/png;base64,AA".into(), b.clone()], ..Default::default() },
        ];
        // La ya leída y las que aún no son archivo no cuentan.
        assert_eq!(next_unread(&all), Some(("2".into(), b.clone())));
        let it = ImageText { image: b.clone(), text: "puerto 9100".into(), words: Vec::new() };
        assert!(put_image_text(&mut all, "2", it.clone()));
        assert!(!put_image_text(&mut all, "2", it.clone()), "no se repite");
        assert_eq!(next_unread(&all), None);
        // Si la imagen se quitó de la nota (o la nota se borró) mientras se leía, no se guarda.
        assert!(!put_image_text(&mut all, "1", ImageText { image: b.clone(), ..Default::default() }));
        assert!(!put_image_text(&mut all, "3", it));
        // Lo leído viaja en el JSON como «imageText», y una nota sin capturas no lo escribe.
        let json = serde_json::to_string(&all[0]).unwrap();
        assert!(json.contains("\"imageText\""));
        assert!(!serde_json::to_string(&Note::default()).unwrap().contains("imageText"));
    }

    #[test]
    fn cambiar_el_nombre_de_las_imagenes_tambien_cambia_lo_leido() {
        let d = tmp_dir("ocr-rename");
        let notes = d.join("notas.json");
        let imgs = d.join(IMAGES_DIR);
        let a = store_image(&imgs, b"captura", "png", &plain, &hash_hex).unwrap();
        write_notes(&notes, &[Note { id: "1".into(), images: vec![a.clone()], image_text: vec![ImageText { image: a.clone(), text: "hola".into(), words: Vec::new() }], ..Default::default() }]);
        assert_eq!(rename_images(&notes, &opened, &marked, &keyed).unwrap(), 1);
        let v = read_notes(&notes);
        assert_ne!(v[0].images[0], a);
        assert_eq!(v[0].image_text[0].image, v[0].images[0]);
        assert_eq!(next_unread(&v), None, "no se vuelve a leer tras cifrar");
        let _ = std::fs::remove_dir_all(&d);
    }
}
