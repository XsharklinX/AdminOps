//! Cierre de golpe explicado (1.5.4, Q4). Al abrir, AdminOps dice si la vez anterior se cerró
//! de golpe, en qué pantalla estaba y, si fue un pánico, dónde.
//!
//! Cómo se sabe: al arrancar la ventana principal se escribe `en-marcha-<PID>.json` en la carpeta de
//! datos de este equipo (versión, hora, pantalla actual y el PID); al salir bien se borra. Si al
//! arrancar queda alguna y el proceso que la escribió ya no vive, fue un cierre de golpe. Una por
//! PID: al pasar a modo técnico (o a modo usuario) la nueva arranca antes de que la anterior acabe de
//! cerrarse y las dos tienen la suya. El gancho de pánico añade el mensaje y la ubicación al mismo
//! archivo. Nada se envía a ningún sitio.
//!
//! No cuenta: el proceso «solo el cohete» (no escribe la marca), el modo auditoría (no la deja),
//! ni un Windows reiniciado desde entonces ni la marca de otra AdminOps que sigue abierta.
//! Lo de «abrir a salvo» (dos cierres seguidos) sigue en `safestart.rs`: esto es el aviso de cada vez.

use serde::{Deserialize, Serialize};
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use std::time::{Duration, Instant};

/// La marca de antes de la 1.5.4 (una sola para todas): se lee y se borra como las de cada PID.
const FILE: &str = "en-marcha.json";

/// El archivo de la marca de un proceso.
fn file_for(pid: u32) -> String {
    format!("en-marcha-{pid}.json")
}

/// ¿Es el nombre de una marca (`en-marcha.json` o `en-marcha-<PID>.json`)?
pub fn is_mark_name(name: &str) -> bool {
    if name.eq_ignore_ascii_case(FILE) {
        return true;
    }
    name.strip_prefix("en-marcha-").and_then(|r| r.strip_suffix(".json")).is_some_and(|pid| !pid.is_empty() && pid.bytes().all(|b| b.is_ascii_digit()))
}
/// Entre dos escrituras de la pantalla actual, al menos esto.
const WRITE_EVERY: Duration = Duration::from_secs(2);
/// Líneas del registro que van en el detalle.
const LOG_LINES: usize = 40;

#[derive(Serialize, Deserialize, Clone, Debug, Default, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct Mark {
    pub version: String,
    /// Cuándo arrancó (segundos Unix).
    pub started: u64,
    /// Última vez que se escribió (segundos Unix): la hora a la que se cerró, más o menos.
    pub updated: u64,
    pub pid: u32,
    /// La pantalla en la que estaba.
    pub page: String,
    /// Mensaje y ubicación del pánico, si lo hubo.
    pub panic: String,
}

/// Lo que se enseña en Inicio.
#[derive(Serialize, Clone, Debug, Default, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct LastCrash {
    pub version: String,
    /// Segundos Unix (milisegundos no hacen falta).
    pub when: u64,
    pub page: String,
    pub panic: bool,
}

/// Si la marca que quedó es de un cierre de golpe: la escribió una sesión de después del último arranque
/// de Windows y su proceso ya no vive.
pub fn is_crash(prev: &Mark, boot: u64, prev_alive: bool) -> bool {
    prev.started > 0 && !prev_alive && prev.started >= boot
}

fn now() -> u64 {
    std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_or(0, |d| d.as_secs())
}

/// Texto del detalle para copiar. La hora la antepone la interfaz (con la hora local).
pub fn report_text(mark: &Mark, log_tail: &str) -> String {
    let mut out = String::from("AdminOps se cerró de golpe\n");
    out.push_str(&format!("Versión: {}\n", mark.version));
    out.push_str(&format!("Pantalla: {}\n", if mark.page.trim().is_empty() { "no se sabe" } else { mark.page.trim() }));
    if !mark.panic.trim().is_empty() {
        out.push_str(&format!("Fallo interno: {}\n", mark.panic.trim()));
    }
    out.push_str(&format!("\nÚltimas {LOG_LINES} líneas del registro:\n"));
    out.push_str(if log_tail.trim().is_empty() { "(registro vacío)" } else { log_tail });
    out
}

/// Las últimas `n` líneas de un texto.
pub fn tail_lines(text: &str, n: usize) -> String {
    let all: Vec<&str> = text.lines().collect();
    all[all.len().saturating_sub(n)..].join("\n")
}

// ---------- En disco ----------

/// La marca de esta sesión (si esta AdminOps es la dueña) y dónde está.
static MARK: Mutex<Option<(PathBuf, Mark)>> = Mutex::new(None);
/// Lo que quedó de la vez anterior, hasta que se cierra el aviso: lo que se enseña y el detalle completo.
static LAST: Mutex<Option<(LastCrash, String)>> = Mutex::new(None);
static LAST_WRITE: Mutex<Option<Instant>> = Mutex::new(None);
static TRAILING: AtomicBool = AtomicBool::new(false);

fn write(path: &std::path::Path, m: &Mark) {
    if let Err(e) = crate::paths::write_json(path, m) {
        log::warn!("Cierre de golpe: no se pudo guardar la marca: {e}");
    }
}

/// De las marcas que quedaron, la del cierre de golpe más reciente. `alive` dice si el proceso de una marca sigue
/// vivo: esas son de otra AdminOps abierta (o que se está cerrando al relanzarse) y no se tocan. Las demás ya se
/// han leído y se pueden borrar (se devuelven en la segunda lista).
pub fn pick_crash(marks: Vec<(PathBuf, Mark)>, boot: u64, alive: impl Fn(u32) -> bool) -> (Option<Mark>, Vec<PathBuf>) {
    let mut last: Option<Mark> = None;
    let mut done = Vec::new();
    for (p, m) in marks {
        if m.pid != 0 && alive(m.pid) {
            continue;
        }
        if is_crash(&m, boot, false) && last.as_ref().is_none_or(|l| m.updated.max(m.started) > l.updated.max(l.started)) {
            last = Some(m);
        }
        done.push(p);
    }
    (last, done)
}

/// Al arrancar la ventana principal (no el «solo el cohete»). Lee las marcas anteriores y deja la suya.
pub fn begin(app: &tauri::AppHandle) {
    let dir = crate::paths::machine_data_dir(app);
    let me = std::process::id();
    let path = dir.join(file_for(me));
    let marks: Vec<(PathBuf, Mark)> = std::fs::read_dir(&dir)
        .map(|rd| {
            rd.flatten()
                .filter(|e| e.file_name().to_str().is_some_and(is_mark_name))
                .map(|e| e.path())
                .filter(|p| *p != path)
                .map(|p| {
                    let m: Mark = crate::paths::read_json(&p);
                    (p, m)
                })
                .collect()
        })
        .unwrap_or_default();
    let (prev, seen) = pick_crash(marks, sysinfo::System::boot_time(), crate::safestart::alive);
    if let Some(prev) = prev {
        let text = std::fs::read_to_string(crate::paths::logs_dir(app).join(format!("{}.log", crate::paths::LOG_FILE))).unwrap_or_default();
        let detail = report_text(&prev, &tail_lines(&text, LOG_LINES));
        log::warn!("La vez anterior AdminOps se cerró de golpe (pantalla: {})", prev.page);
        let last = LastCrash { version: prev.version.clone(), when: prev.updated.max(prev.started), page: prev.page.clone(), panic: !prev.panic.trim().is_empty() };
        *LAST.lock().unwrap_or_else(|e| e.into_inner()) = Some((last, detail));
    }
    // Las que ya se leyeron (de procesos que ya no viven) se borran; las de otra AdminOps abierta se quedan.
    for p in seen {
        let _ = std::fs::remove_file(p);
    }
    let t = now();
    let mark = Mark { version: app.package_info().version.to_string(), started: t, updated: t, pid: me, ..Default::default() };
    // Modo auditoría: no deja marca (la vieja ya se ha leído).
    if crate::audit::active() {
        let _ = std::fs::remove_file(&path);
    } else {
        write(&path, &mark);
        *LAST_WRITE.lock().unwrap_or_else(|e| e.into_inner()) = Some(Instant::now());
    }
    *MARK.lock().unwrap_or_else(|e| e.into_inner()) = Some((path, mark));
}

/// Una marca de esta sesión (con PID propio), si la hay.
fn owned() -> bool {
    MARK.lock().unwrap_or_else(|e| e.into_inner()).as_ref().is_some_and(|(_, m)| m.pid == std::process::id())
}

fn flush() {
    let mut g = MARK.lock().unwrap_or_else(|e| e.into_inner());
    if let Some((path, m)) = g.as_mut() {
        if m.pid != std::process::id() || crate::audit::active() {
            return;
        }
        m.updated = now();
        write(path, m);
        *LAST_WRITE.lock().unwrap_or_else(|e| e.into_inner()) = Some(Instant::now());
    }
}

/// La pantalla en la que está. Como mucho una escritura cada 2 s; si llega otra antes, se escribe al cumplirse.
pub fn set_page(label: &str) {
    let label: String = label.chars().take(60).collect();
    {
        let mut g = MARK.lock().unwrap_or_else(|e| e.into_inner());
        match g.as_mut() {
            Some((_, m)) if m.pid == std::process::id() && m.page != label => m.page = label,
            _ => return,
        }
    }
    let wait = LAST_WRITE.lock().unwrap_or_else(|e| e.into_inner()).map_or(Duration::ZERO, |t| WRITE_EVERY.saturating_sub(t.elapsed()));
    if wait.is_zero() {
        flush();
    } else if !TRAILING.swap(true, Ordering::SeqCst) {
        std::thread::spawn(move || {
            std::thread::sleep(wait);
            TRAILING.store(false, Ordering::SeqCst);
            flush();
        });
    }
}

/// El gancho de pánico: añade el mensaje y la ubicación a la marca. Nunca bloquea ni vuelve a entrar en pánico.
pub fn note_panic(text: &str) {
    let Ok(mut g) = MARK.try_lock() else { return };
    if let Some((path, m)) = g.as_mut() {
        if m.pid != std::process::id() || crate::audit::active() {
            return;
        }
        let text: String = text.chars().take(2000).collect();
        if m.panic.is_empty() {
            m.panic = text;
        } else {
            m.panic = format!("{} | {text}", m.panic.chars().take(2000).collect::<String>());
        }
        m.updated = now();
        let _ = crate::paths::write_json(path, m);
    }
}

/// Salió bien: la marca se borra.
pub fn end_clean() {
    if !owned() {
        return;
    }
    let mut g = MARK.lock().unwrap_or_else(|e| e.into_inner());
    if let Some((path, _)) = g.take() {
        let _ = std::fs::remove_file(path);
    }
}

/// Se activa o desactiva el modo auditoría: con él activo no hay marca; al desactivarlo vuelve.
pub fn audit_changed(on: bool) {
    if on {
        let g = MARK.lock().unwrap_or_else(|e| e.into_inner());
        if let Some((path, m)) = g.as_ref() {
            if m.pid == std::process::id() {
                let _ = std::fs::remove_file(path);
            }
        }
    } else {
        flush();
    }
}

#[tauri::command]
pub fn last_crash() -> Option<LastCrash> {
    LAST.lock().unwrap_or_else(|e| e.into_inner()).as_ref().map(|(l, _)| l.clone())
}

/// El detalle para copiar (versión, hora, pantalla, pánico y las últimas líneas del registro).
#[tauri::command]
pub fn last_crash_report() -> String {
    LAST.lock().unwrap_or_else(|e| e.into_inner()).as_ref().map(|(_, d)| d.clone()).unwrap_or_default()
}

/// «Cerrar»: el aviso no vuelve a salir.
#[tauri::command]
pub fn last_crash_dismiss() {
    *LAST.lock().unwrap_or_else(|e| e.into_inner()) = None;
}

#[cfg(test)]
mod tests {
    use super::*;

    fn mark(started: u64) -> Mark {
        Mark { version: "1.5.4".into(), started, updated: started + 5, pid: 4242, page: "Discos".into(), panic: String::new() }
    }

    #[test]
    fn marca_con_proceso_muerto_es_cierre_de_golpe() {
        assert!(is_crash(&mark(2000), 1000, false));
    }

    #[test]
    fn no_cuenta_si_sigue_viva_ni_si_windows_reinicio_ni_si_no_hay_marca() {
        assert!(!is_crash(&mark(2000), 1000, true));
        assert!(!is_crash(&mark(500), 1000, false));
        assert!(!is_crash(&Mark::default(), 1000, false));
    }

    #[test]
    fn el_detalle_lleva_lo_pedido() {
        let mut m = mark(2000);
        m.panic = "index out of bounds en src/x.rs:10:5".into();
        let t = report_text(&m, "l1\nl2");
        assert!(t.contains("Versión: 1.5.4") && t.contains("Pantalla: Discos") && t.contains("Fallo interno: index out of bounds"));
        assert!(t.ends_with("l1\nl2"));
        assert!(report_text(&mark(1), "").contains("(registro vacío)"));
        assert!(!report_text(&mark(1), "x").contains("Fallo interno"));
    }

    #[test]
    fn solo_las_ultimas_lineas() {
        let text: String = (1..=100).map(|i| format!("l{i}\n")).collect();
        let t = tail_lines(&text, 40);
        assert_eq!(t.lines().count(), 40);
        assert!(t.starts_with("l61") && t.ends_with("l100"));
        assert_eq!(tail_lines("a\nb", 40), "a\nb");
        assert_eq!(tail_lines("", 40), "");
    }

    #[test]
    fn nombres_de_marca() {
        assert!(is_mark_name("en-marcha.json"));
        assert!(is_mark_name("en-marcha-1234.json"));
        assert!(!is_mark_name("en-marcha-.json"));
        assert!(!is_mark_name("en-marcha-12a.json"));
        assert!(!is_mark_name("en-marcha-1234.json.tmp"));
        assert_eq!(file_for(77), "en-marcha-77.json");
    }

    /// Al pasar a modo técnico, la anterior sigue viva un momento: su marca no se toca ni cuenta; la de un proceso
    /// muerto es el cierre de golpe (la más reciente si hay varias) y todas las muertas se dan por leídas.
    #[test]
    fn la_marca_de_la_que_se_cierra_no_cuenta_y_las_muertas_se_leen() {
        let viva = Mark { pid: 10, ..mark(3000) };
        let vieja = Mark { pid: 11, ..mark(2000) };
        let nueva = Mark { pid: 12, ..mark(2500) };
        let antes_de_arrancar = Mark { pid: 13, ..mark(500) };
        let marks = vec![
            (PathBuf::from("a"), viva),
            (PathBuf::from("b"), vieja),
            (PathBuf::from("c"), nueva.clone()),
            (PathBuf::from("d"), antes_de_arrancar),
        ];
        let (crash, seen) = pick_crash(marks, 1000, |pid| pid == 10);
        assert_eq!(crash, Some(nueva));
        assert_eq!(seen, [PathBuf::from("b"), PathBuf::from("c"), PathBuf::from("d")]);
        let (crash, seen) = pick_crash(vec![(PathBuf::from("a"), Mark { pid: 10, ..mark(3000) })], 1000, |_| true);
        assert!(crash.is_none() && seen.is_empty());
    }

    #[test]
    fn la_marca_se_lee_aunque_falten_campos() {
        let m: Mark = serde_json::from_str(r#"{"version":"1.5.4","started":7}"#).unwrap();
        assert_eq!(m.started, 7);
        assert!(m.page.is_empty() && m.panic.is_empty());
    }
}
