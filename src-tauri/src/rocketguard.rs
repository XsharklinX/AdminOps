//! Que la barra de uso rápido no se apague sola (ver `rocket`):
//!
//! - **Ocultar hasta reiniciar**: cierra la ventanita sin tocar el modo guardado. La marca se queda en un archivo
//!   pequeño con la hora de arranque de Windows, la sesión y la hora del inicio de sesión del usuario; con otro
//!   arranque u otro inicio de sesión ya no vale. La hora del inicio de sesión hace falta por el inicio rápido de
//!   Windows: al apagar así, el siguiente arranque conserva la hora de arranque y el número de sesión suele repetirse.
//! - **Quién cambió qué**: cada cambio de modo (menú del cohete, Ajustes, barra lateral, bandeja o vigilante) queda en el
//!   registro y en ese mismo archivo, para que la barra lateral diga cuándo y desde dónde se apagó.
//! - **Vigilante**: cada 20 s mira si, con el modo en el escritorio y sin ocultación, la ventana del cohete sigue ahí
//!   (y su WebView vivo). Si no, la abre de nuevo; como mucho 3 veces en 10 minutos.

use serde::{Deserialize, Serialize};
use std::collections::VecDeque;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use std::time::{Duration, Instant};
use tauri::{Emitter, Manager};

/// Cambió algo del estado de la barra (para la barra lateral).
pub const STATUS_EVENT: &str = "rocket://status";
const CHECK: Duration = Duration::from_secs(20);
const MAX_REOPENS: usize = 3;
const REOPEN_WINDOW: Duration = Duration::from_secs(600);
/// Margen al comparar la hora de arranque de Windows (se calcula con el reloj y puede bailar unos segundos).
const BOOT_TOLERANCE: i64 = 300;
/// Un proceso recién abierto tiene su cohete en camino: no se vigila hasta pasado este rato si aún no se vio.
const GRACE: Duration = Duration::from_secs(120);

static STARTED: AtomicBool = AtomicBool::new(false);
/// El WebView de la ventana del cohete murió (WebView2 avisó de que su proceso terminó).
static DEAD: AtomicBool = AtomicBool::new(false);
/// El vigilante ya reabrió tres veces en diez minutos: se rinde y lo dice.
static GAVE_UP: AtomicBool = AtomicBool::new(false);
static REOPENS: Mutex<VecDeque<Instant>> = Mutex::new(VecDeque::new());
static FILE_LOCK: Mutex<()> = Mutex::new(());

/// Un cambio de modo: cuándo (hora local), desde dónde y qué (`desktop`, `app`, `off`, `hidden` o `reopened`).
#[derive(Serialize, Deserialize, Default, Clone, PartialEq, Debug)]
#[serde(default, rename_all = "camelCase")]
pub struct Change {
    pub at: String,
    pub from: String,
    pub what: String,
}

/// La ocultación hasta reiniciar: de qué arranque de Windows, de qué sesión y de qué inicio de sesión es.
#[derive(Serialize, Deserialize, Default, Clone, Debug)]
#[serde(default, rename_all = "camelCase")]
struct Hidden {
    boot: i64,
    session: u32,
    /// Hora del inicio de sesión del usuario (`LogonTime` de la sesión, FILETIME). 0: no se supo (o es de antes).
    logon: i64,
    at: String,
}

#[derive(Serialize, Deserialize, Default, Clone, Debug)]
#[serde(default, rename_all = "camelCase")]
struct Saved {
    hidden: Option<Hidden>,
    last: Option<Change>,
}

/// Lo que ve la barra lateral.
#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Status {
    pub mode: String,
    pub window_alive: bool,
    pub hidden_until_restart: bool,
    /// El vigilante dejó de reabrirla: se cierra sola.
    pub gave_up: bool,
    pub last_change: Option<Change>,
}

// ---------- Piezas puras ----------

/// Los orígenes que se aceptan; cualquier otro se apunta como «otro».
pub fn clean_origin(origin: Option<&str>) -> &'static str {
    match origin {
        Some("menu") => "menu",
        Some("ajustes") => "ajustes",
        Some("lateral") => "lateral",
        Some("bandeja") => "bandeja",
        Some("vigilante") => "vigilante",
        _ => "otro",
    }
}

/// ¿Sigue valiendo una ocultación de aquel arranque, sesión e inicio de sesión?
fn hidden_valid(h: &Hidden, boot: i64, session: u32, logon: i64) -> bool {
    (h.boot - boot).abs() <= BOOT_TOLERANCE && h.session == session && h.logon == logon
}

/// ¿Toca reabrir? Cuenta las reaperturas de los últimos 10 minutos: con 3 ya hechas, no.
fn may_reopen(history: &mut VecDeque<Instant>, now: Instant) -> bool {
    while history.front().is_some_and(|t| now.duration_since(*t) > REOPEN_WINDOW) {
        history.pop_front();
    }
    if history.len() >= MAX_REOPENS {
        return false;
    }
    history.push_back(now);
    true
}

fn now_text() -> String {
    chrono::Local::now().format("%Y-%m-%dT%H:%M:%S").to_string()
}

fn boot_secs() -> i64 {
    sysinfo::System::boot_time() as i64
}

#[cfg(windows)]
fn session_id() -> u32 {
    let mut s = 0u32;
    // SAFETY: solo escribe en `s`, que es nuestra.
    unsafe {
        windows_sys::Win32::System::RemoteDesktop::ProcessIdToSessionId(std::process::id(), &mut s);
    }
    s
}

#[cfg(not(windows))]
fn session_id() -> u32 {
    0
}

/// Hora del inicio de sesión del usuario en esta sesión (`LogonTime` de WTS, FILETIME). 0 si Windows no la da.
#[cfg(windows)]
fn logon_time() -> i64 {
    use windows_sys::Win32::System::RemoteDesktop::{WTSFreeMemory, WTSQuerySessionInformationW, WTSSessionInfo, WTSINFOW, WTS_CURRENT_SERVER_HANDLE};
    let mut buf: windows_sys::core::PWSTR = std::ptr::null_mut();
    let mut bytes = 0u32;
    // SAFETY: Windows reserva el búfer y dice cuánto mide; se lee solo si mide un WTSINFOW entero y se libera con
    // WTSFreeMemory.
    unsafe {
        if WTSQuerySessionInformationW(WTS_CURRENT_SERVER_HANDLE, session_id(), WTSSessionInfo, &mut buf, &mut bytes) == 0 || buf.is_null() {
            return 0;
        }
        let t = if bytes as usize >= std::mem::size_of::<WTSINFOW>() { std::ptr::read_unaligned(buf as *const WTSINFOW).LogonTime } else { 0 };
        WTSFreeMemory(buf as *mut core::ffi::c_void);
        t
    }
}

#[cfg(not(windows))]
fn logon_time() -> i64 {
    0
}

// ---------- El archivo ----------

fn path(app: &tauri::AppHandle) -> PathBuf {
    crate::paths::shared_data_dir(app).join("rocket-estado.json")
}

fn load(app: &tauri::AppHandle) -> Saved {
    crate::paths::read_json(&path(app))
}

fn update(app: &tauri::AppHandle, f: impl FnOnce(&mut Saved)) {
    let _g = FILE_LOCK.lock().unwrap_or_else(|e| e.into_inner());
    let mut s = load(app);
    f(&mut s);
    if let Err(e) = crate::paths::write_json(&path(app), &s) {
        log::warn!("Cohete: no se pudo guardar su estado: {e}");
    }
}

fn changed(app: &tauri::AppHandle) {
    let _ = app.emit(STATUS_EVENT, ());
}

/// Avisa a la barra lateral de que algo cambió (por ejemplo, cuando la ventanita termina de abrirse o cerrarse).
pub fn announce(app: &tauri::AppHandle) {
    changed(app);
}

/// ¿Está oculta la barra hasta reiniciar (en este arranque de Windows y esta sesión)?
pub fn hidden_now(app: &tauri::AppHandle) -> bool {
    load(app).hidden.is_some_and(|h| hidden_valid(&h, boot_secs(), session_id(), logon_time()))
}

/// Se cambió el modo (o se pidió volver al escritorio): se apunta con su origen, se quita la ocultación temporal y se
/// borra la cuenta del vigilante.
pub fn mode_changed(app: &tauri::AppHandle, prev: Option<&str>, mode: &str, origin: Option<&str>) {
    let from = clean_origin(origin);
    GAVE_UP.store(false, Ordering::SeqCst);
    if let Ok(mut r) = REOPENS.lock() {
        r.clear();
    }
    log::info!("Cohete: modo «{}» → «{mode}», desde {from}", prev.unwrap_or("?"));
    let change = Change { at: now_text(), from: from.into(), what: mode.into() };
    update(app, |s| {
        s.hidden = None;
        s.last = Some(change);
    });
    changed(app);
}

/// Se oculta hasta el próximo arranque o inicio de sesión, sin tocar el modo guardado.
pub fn hide_until_restart(app: &tauri::AppHandle, origin: Option<&str>) -> Result<(), String> {
    if crate::workflow::settings(app).rocket != "desktop" {
        return Err("La barra de uso rápido no está en el escritorio.".into());
    }
    let from = clean_origin(origin);
    log::info!("Cohete: oculto hasta reiniciar, desde {from}");
    let at = now_text();
    let (boot, session, logon) = (boot_secs(), session_id(), logon_time());
    let change = Change { at: at.clone(), from: from.into(), what: "hidden".into() };
    update(app, |s| {
        s.hidden = Some(Hidden { boot, session, logon, at });
        s.last = Some(change);
    });
    changed(app);
    // Modo técnico: la barra va aparte; se le dice que se cierre.
    if crate::rocketplus::bar_out_of_process() {
        crate::rocketplus::signal_bar_apart(false);
    }
    // Cerrar una ventana desde el hilo de un comando puede bloquear WebView2: se hace en otro.
    let app2 = app.clone();
    std::thread::spawn(move || crate::rocket::close(&app2));
    Ok(())
}

pub fn dead() -> bool {
    DEAD.load(Ordering::SeqCst)
}

/// El estado de ahora, para la barra lateral.
pub fn status(app: &tauri::AppHandle) -> Status {
    let saved = load(app);
    let mode = crate::workflow::settings(app).rocket;
    let hidden = saved.hidden.is_some_and(|h| hidden_valid(&h, boot_secs(), session_id(), logon_time()));
    Status {
        window_alive: app.get_webview_window(crate::rocket::LABEL).is_some() && !dead(),
        hidden_until_restart: hidden && mode == "desktop",
        gave_up: GAVE_UP.load(Ordering::SeqCst) && mode == "desktop",
        mode,
        last_change: saved.last,
    }
}

#[tauri::command]
pub fn rocket_status(app: tauri::AppHandle) -> Status {
    status(&app)
}

/// «Ocultar hasta reiniciar» del menú del cohete.
#[tauri::command]
pub fn rocket_hide_until_restart(app: tauri::AppHandle, origin: Option<String>) -> Result<(), String> {
    hide_until_restart(&app, origin.as_deref())
}

/// Saca la barra como Ctrl+Alt+T (la deja a la vista aunque haya una pantalla completa).
#[tauri::command]
pub fn rocket_show_bar(app: tauri::AppHandle) -> Result<(), String> {
    if !crate::rocket::force_show(&app) {
        return Err("La barra de uso rápido no está en el escritorio.".into());
    }
    let _ = app.emit(crate::rocketbar::BAR_EVENT, ());
    Ok(())
}

// ---------- El WebView ----------

/// Pide a WebView2 que avise si su proceso muere: el vigilante cierra esa ventana y abre otra.
pub fn watch_webview(w: &tauri::WebviewWindow) {
    DEAD.store(false, Ordering::SeqCst);
    #[cfg(windows)]
    {
        let _ = w.with_webview(|pw| unsafe {
            use webview2_com::Microsoft::Web::WebView2::Win32::*;
            let Ok(core) = pw.controller().CoreWebView2() else { return };
            let handler = webview2_com::ProcessFailedEventHandler::create(Box::new(|_, args| {
                if let Some(args) = args {
                    let mut kind = COREWEBVIEW2_PROCESS_FAILED_KIND::default();
                    if args.ProcessFailedKind(&mut kind).is_ok()
                        && (kind == COREWEBVIEW2_PROCESS_FAILED_KIND_BROWSER_PROCESS_EXITED || kind == COREWEBVIEW2_PROCESS_FAILED_KIND_RENDER_PROCESS_EXITED)
                    {
                        DEAD.store(true, Ordering::SeqCst);
                    }
                }
                Ok(())
            }));
            let mut token = 0i64;
            let _ = core.add_ProcessFailed(&handler, &mut token);
        });
    }
    #[cfg(not(windows))]
    let _ = w;
}

// ---------- El vigilante ----------

/// Arranca el vigilante una sola vez en el proceso que debe tener la ventana del cohete (la app entera o «solo el
/// cohete»).
pub fn start(app: tauri::AppHandle) {
    if STARTED.swap(true, Ordering::SeqCst) {
        return;
    }
    std::thread::spawn(move || {
        let t0 = Instant::now();
        let mut seen = false;
        let alive = |app: &tauri::AppHandle| app.get_webview_window(crate::rocket::LABEL).is_some() && !dead();
        loop {
            // Con batería, el triple; con la pantalla apagada o la sesión bloqueada, parado (ver energy.rs).
            crate::energy::wait(CHECK, true);
            // En el escritorio, sin ocultación y fuera del arranque a salvo.
            // Con AdminOps elevada la barra va en su propio proceso (rocketplus, «acompañante»): aquí no hay ventana que vigilar.
            let shown = |app: &tauri::AppHandle| crate::workflow::settings(app).rocket == "desktop" && !crate::safestart::is_safe() && !hidden_now(app);
            // Con la barra aparte ya abierta una vez: si su proceso se cerró (se cayó, lo cerraron), se abre otra.
            if crate::rocketplus::bar_out_of_process() && crate::rocketplus::companion_spawned() && shown(&app) && !crate::rocketplus::rocket_only_running() {
                let ok = REOPENS.lock().map(|mut r| may_reopen(&mut r, Instant::now())).unwrap_or(false);
                if ok {
                    log::warn!("Cohete: la barra aparte no estaba; el vigilante la abre de nuevo");
                    if let Err(e) = crate::rocketplus::ensure_companion() {
                        log::warn!("Cohete: {e}");
                    }
                }
                continue;
            }
            let wanted = |app: &tauri::AppHandle| shown(app) && !crate::rocketplus::bar_out_of_process();
            if !wanted(&app) {
                continue;
            }
            if alive(&app) {
                seen = true;
                GAVE_UP.store(false, Ordering::SeqCst);
                continue;
            }
            if !seen && t0.elapsed() < GRACE {
                continue;
            }
            // Puede estar abriéndose o reabriéndose en este momento: se mira otra vez un poco después.
            std::thread::sleep(Duration::from_secs(5));
            if alive(&app) || !wanted(&app) {
                continue;
            }
            let ok = REOPENS.lock().map(|mut r| may_reopen(&mut r, Instant::now())).unwrap_or(false);
            if !ok {
                if !GAVE_UP.swap(true, Ordering::SeqCst) {
                    log::warn!("Cohete: la ventana se cierra sola y ya se reabrió {MAX_REOPENS} veces en 10 minutos; el vigilante lo deja");
                    changed(&app);
                }
                continue;
            }
            log::warn!("Cohete: la ventana del cohete no estaba (WebView muerto: {}); el vigilante la abre de nuevo", dead());
            let change = Change { at: now_text(), from: "vigilante".into(), what: "reopened".into() };
            update(&app, |s| s.last = Some(change));
            crate::rocket::close(&app);
            if let Err(e) = crate::rocket::open(&app) {
                log::warn!("Cohete: el vigilante no pudo abrirla: {e}");
            }
            changed(&app);
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn origenes_conocidos() {
        assert_eq!(clean_origin(Some("menu")), "menu");
        assert_eq!(clean_origin(Some("lateral")), "lateral");
        assert_eq!(clean_origin(Some("cualquier cosa")), "otro");
        assert_eq!(clean_origin(None), "otro");
    }

    #[test]
    fn la_ocultacion_solo_vale_en_su_arranque_y_sesion() {
        let h = Hidden { boot: 1_000_000, session: 2, logon: 77, at: String::new() };
        assert!(hidden_valid(&h, 1_000_002, 2, 77));
        assert!(!hidden_valid(&h, 1_086_400, 2, 77), "otro arranque");
        assert!(!hidden_valid(&h, 1_000_000, 3, 77), "otra sesión");
        // Inicio rápido: mismo arranque y misma sesión, pero el usuario volvió a iniciar sesión.
        assert!(!hidden_valid(&h, 1_000_000, 2, 78), "otro inicio de sesión");
    }

    /// Windows da la hora del inicio de sesión de esta sesión (y no cambia entre dos lecturas).
    #[cfg(windows)]
    #[test]
    fn la_hora_del_inicio_de_sesion_es_estable() {
        let a = logon_time();
        assert_eq!(a, logon_time());
    }

    #[test]
    fn como_mucho_tres_reaperturas_en_diez_minutos() {
        let mut h = VecDeque::new();
        let t = Instant::now();
        assert!(may_reopen(&mut h, t));
        assert!(may_reopen(&mut h, t + Duration::from_secs(60)));
        assert!(may_reopen(&mut h, t + Duration::from_secs(120)));
        assert!(!may_reopen(&mut h, t + Duration::from_secs(180)));
        // Pasados los 10 minutos de la primera, vuelve a haber hueco.
        assert!(may_reopen(&mut h, t + Duration::from_secs(620)));
    }

    #[test]
    fn el_estado_guardado_se_lee_aunque_falten_campos() {
        let s: Saved = serde_json::from_str(r#"{"last":{"at":"2026-11-28T10:12:00","from":"menu","what":"off"}}"#).unwrap();
        assert!(s.hidden.is_none());
        assert_eq!(s.last.unwrap().what, "off");
    }
}
