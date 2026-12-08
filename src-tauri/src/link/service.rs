//! El enlace del equipo: lo atiende un AdminOps sin ventana que arranca con Windows, como cuenta del sistema. Así el
//! equipo responde siempre (con la sesión cerrada, o con otra persona delante), con permisos completos, y el enlace es
//! del equipo y no de una cuenta de Windows.
//!
//! No es una entrada de «Servicios»: es una tarea programada del sistema (`\AdminOps\Enlace`), que es lo que AdminOps
//! ya usa para la limpieza programada. Hace lo mismo y se quita igual de limpio.
//!
//! Sin ventanas, lo que hay que enseñar a quien esté delante (el código para enlazar, un aviso del técnico) sale como
//! mensaje de Windows en su sesión.

use super::*;

static ON: AtomicBool = AtomicBool::new(false);

/// Este proceso es el enlace del equipo (`adminops.exe --link-service`).
pub fn active() -> bool {
    ON.load(Ordering::Relaxed)
}

const WANT_VALUE: &str = "EnlaceEquipo";
const TASK_PATH: &str = r"\AdminOps\";
const TASK_NAME: &str = "Enlace";

/// Un administrador dejó dicho que el enlace lo atienda el equipo. Con eso puesto, la app y la barra no abren el
/// puerto: es del servicio.
pub fn wanted() -> bool {
    crate::tweaks::registry::read_u32(ACCEPT_KEY, WANT_VALUE) == Some(1)
}

fn dir() -> Option<PathBuf> {
    // Solo en el .exe de depuración: deja probarlo sin tocar la carpeta del equipo.
    if cfg!(debug_assertions) {
        if let Some(d) = std::env::var_os("ADMINOPS_LINK_DIR") {
            return Some(PathBuf::from(d));
        }
    }
    std::env::var_os("ProgramData").map(|p| PathBuf::from(p).join("AdminOps").join("enlace"))
}

/// La carpeta del equipo donde el servicio guarda sus enlaces y lo que hace el técnico (si existe).
pub fn data_dir() -> Option<PathBuf> {
    dir().filter(|d| d.is_dir())
}

/// Los enlaces que lleva el servicio del equipo (sin sus claves: solo para enseñar quién administra este equipo).
pub fn links() -> Vec<Link> {
    data_dir().map(|d| crate::paths::read_json::<Book>(&d.join("enlaces.json")).links).unwrap_or_default()
}

/// El almacén del equipo. Las claves van cifradas para la cuenta del sistema: nadie más las abre.
pub(super) fn vault() -> Option<Vault> {
    Some(Vault { file: dir()?.join("enlaces.json"), seal: crate::secrets::seal, open: crate::secrets::open })
}

/// Quita un enlace del equipo desde la app (hace falta administrador: la carpeta es de solo lectura para los demás).
pub(super) fn forget(id: &str) -> Result<(), String> {
    let v = vault().ok_or("No se encuentra la carpeta de datos del equipo.")?;
    v.remove(id, CONTROLLER).map_err(|_| "Ese enlace es del equipo: para quitarlo, abre AdminOps como administrador (modo técnico).".to_string())
}

// ---------- Hablar con quien esté delante ----------

/// La sesión de Windows que tiene a alguien delante ahora mismo (la del monitor, o una de escritorio remoto).
#[cfg(windows)]
pub(crate) fn front_session() -> Option<u32> {
    use windows_sys::Win32::System::RemoteDesktop::{WTSActive, WTSEnumerateSessionsW, WTSFreeMemory, WTSGetActiveConsoleSessionId, WTS_CURRENT_SERVER_HANDLE, WTS_SESSION_INFOW};
    let mut list: *mut WTS_SESSION_INFOW = std::ptr::null_mut();
    let mut count = 0u32;
    // SAFETY: Windows reserva la lista y dice cuántas hay; se libera con WTSFreeMemory.
    let found = unsafe {
        if WTSEnumerateSessionsW(WTS_CURRENT_SERVER_HANDLE, 0, 1, &mut list, &mut count) != 0 && !list.is_null() {
            let sessions = std::slice::from_raw_parts(list, count as usize);
            // La sesión 0 es la de los servicios: ahí no hay nadie.
            let id = sessions.iter().find(|s| s.State == WTSActive && s.SessionId != 0).map(|s| s.SessionId);
            WTSFreeMemory(list.cast());
            id
        } else {
            None
        }
    };
    // SAFETY: sin punteros.
    found.or_else(|| Some(unsafe { WTSGetActiveConsoleSessionId() }).filter(|id| *id != 0 && *id != u32::MAX))
}

/// Un mensaje de Windows en la sesión de quien esté delante. Con `ask`, pregunta Sí/No y espera hasta `secs`:
/// `Some(true)` solo si pulsan «Sí». Sin `ask`, lo deja en pantalla y sigue (`Some(true)` si se pudo enseñar).
/// `None`: no hay nadie con la sesión abierta, o Windows no dejó enseñarlo.
#[cfg(windows)]
pub(super) fn say(title: &str, body: &str, ask: bool, secs: u32) -> Option<bool> {
    use windows_sys::Win32::System::RemoteDesktop::{WTSSendMessageW, WTS_CURRENT_SERVER_HANDLE};
    use windows_sys::Win32::UI::WindowsAndMessaging::{IDYES, MB_DEFBUTTON2, MB_ICONINFORMATION, MB_ICONQUESTION, MB_OK, MB_SETFOREGROUND, MB_TOPMOST, MB_YESNO};
    // Solo en el .exe de depuración: contesta solo, para probar sin dejar ventanas en la pantalla de nadie.
    if cfg!(debug_assertions) {
        if let Ok(v) = std::env::var("ADMINOPS_LINK_SAY") {
            return Some(!ask || v == "si");
        }
    }
    let session = front_session()?;
    let wide = |s: &str| s.encode_utf16().collect::<Vec<u16>>();
    let (t, b) = (wide(title), wide(body));
    let style = MB_SETFOREGROUND | MB_TOPMOST | if ask { MB_YESNO | MB_ICONQUESTION | MB_DEFBUTTON2 } else { MB_OK | MB_ICONINFORMATION };
    let mut reply = 0;
    // SAFETY: los textos viven hasta que la llamada vuelve; las longitudes van en bytes, como pide la función.
    let sent = unsafe { WTSSendMessageW(WTS_CURRENT_SERVER_HANDLE, session, t.as_ptr(), (t.len() * 2) as u32, b.as_ptr(), (b.len() * 2) as u32, style, secs, &mut reply, i32::from(ask)) };
    if sent == 0 {
        return None;
    }
    Some(!ask || reply == IDYES)
}

#[cfg(not(windows))]
pub(crate) fn front_session() -> Option<u32> {
    None
}

#[cfg(not(windows))]
pub(super) fn say(_: &str, _: &str, _: bool, _: u32) -> Option<bool> {
    None
}

// ---------- Arrancar sin ventanas ----------

/// winget no está en el PATH de la cuenta del sistema: se le añade la carpeta donde Windows lo instala.
fn winget_on_path() {
    let Some(apps) = std::env::var_os("ProgramFiles").map(|p| PathBuf::from(p).join("WindowsApps")) else { return };
    let Ok(entries) = std::fs::read_dir(&apps) else { return };
    let mut found: Vec<PathBuf> = entries
        .flatten()
        .map(|e| e.path())
        .filter(|p| p.file_name().is_some_and(|n| {
            let n = n.to_string_lossy();
            n.starts_with("Microsoft.DesktopAppInstaller_") && n.contains("_x64__")
        }))
        .filter(|p| p.join("winget.exe").is_file())
        .collect();
    // La más reciente: el número de versión va en el nombre de la carpeta.
    found.sort();
    if let Some(dir) = found.pop() {
        let mut path = std::env::split_paths(&std::env::var_os("PATH").unwrap_or_default()).collect::<Vec<_>>();
        path.insert(0, dir);
        if let Ok(joined) = std::env::join_paths(path) {
            std::env::set_var("PATH", joined);
        }
    }
}

/// `adminops.exe --link-service`: AdminOps sin ninguna ventana, solo para atender el enlace. No vuelve mientras dure.
pub fn run(mut context: tauri::Context<tauri::Wry>) -> i32 {
    ON.store(true, Ordering::SeqCst);
    winget_on_path();
    context.config_mut().app.windows.clear();
    let built = tauri::Builder::default()
        .plugin(tauri_plugin_notification::init())
        .setup(|app| {
            let state = crate::tweaks::TweakState::new(app.handle());
            app.manage(state);
            super::start(app.handle().clone());
            Ok(())
        })
        .build(context);
    match built {
        Ok(app) => {
            // Sin ventanas no hay «última ventana cerrada»: solo se va si alguien lo para (la tarea, o el instalador).
            app.run(|_, event| {
                if let tauri::RunEvent::ExitRequested { api, code: None, .. } = event {
                    api.prevent_exit();
                }
            });
            0
        }
        Err(e) => {
            eprintln!("AdminOps (enlace del equipo): no pudo arrancar: {e}");
            1
        }
    }
}

// ---------- Ponerlo y quitarlo ----------

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ServiceState {
    /// Un administrador lo dejó puesto.
    wanted: bool,
    /// Está atendiendo ahora mismo.
    answering: bool,
    /// Se puede poner o quitar desde aquí (instalado y con administrador).
    can: bool,
    portable: bool,
    /// Este equipo confía en un técnico (enlace de la empresa): es lo único con lo que se enlaza el enlace del equipo.
    trusted: bool,
}

/// ¿Hay alguien con el puerto del enlace cogido en este equipo?
pub(super) fn answering() -> bool {
    port_taken()
}

fn port_taken() -> bool {
    matches!(TcpListener::bind((Ipv4Addr::UNSPECIFIED, PORT)), Err(e) if e.kind() == std::io::ErrorKind::AddrInUse)
}

fn state() -> ServiceState {
    let wanted = wanted();
    ServiceState { wanted, answering: wanted && port_taken(), can: crate::elevation::is_elevated() && !crate::paths::is_portable(), portable: crate::paths::is_portable(), trusted: super::trust_read().is_some() }
}

#[tauri::command(async)]
pub fn link_service_state() -> ServiceState {
    state()
}

/// Deja la carpeta del enlace para el sistema y los administradores (los demás solo leen: ven quién administra el
/// equipo y lo que hizo el técnico). Las claves de dentro van cifradas para la cuenta del sistema.
///
/// Un usuario puede crear cosas en ProgramData, así que nada se hace sobre una ruta que él pueda cambiar entre medias:
/// - la carpeta de arriba tiene que ser de los administradores (si es de un usuario, puede cambiar lo de dentro cuando
///   quiera) y una carpeta de verdad;
/// - una carpeta del enlace que no sea de los administradores no se aprovecha: se quita si está vacía y se crea de nuevo;
/// - el dueño se mira y se pone, y los permisos se ponen, sobre el handle abierto sin seguir enlaces (nunca por la
///   ruta, ni con icacls, ni hacia dentro);
/// - y, ya cerrada, de lo de dentro solo se queda lo que dejó un administrador o el sistema.
#[cfg(windows)]
fn protect_dir(dir: &std::path::Path) -> Result<(), String> {
    use crate::autoreturn::{handle_owned_by_admins, open_dir_no_follow, owned_by_admins, set_admin_owner, set_closed_dacl};
    let parent = dir.parent().ok_or("No se encuentra la carpeta de datos del equipo.")?;
    std::fs::create_dir_all(parent).map_err(|e| format!("No se pudo crear la carpeta de datos del equipo: {e}"))?;
    let not_ours = |why: String| format!("La carpeta {} no es de fiar ({why}).", parent.display());
    // Abierta hasta el final, y el dueño leído de ese handle: es esa carpeta y no otra a la que lleve la ruta.
    let ph = open_dir_no_follow(parent).map_err(not_ours)?;
    if handle_owned_by_admins(&ph) != Some(true) {
        return Err(format!(
            "La carpeta {} la creó un usuario sin permisos de administrador, y ahí no se pueden guardar los enlaces del equipo. Pásala antes a los administradores con «Repararlo», en Ajustes → Versión.",
            parent.display()
        ));
    }
    // Con la de arriba en manos de los administradores, nadie más puede cambiar esta de sitio una vez que sea nuestra.
    if std::fs::symlink_metadata(dir).is_ok() && (crate::defapps::is_link(dir) || owned_by_admins(dir) != Some(true)) {
        // remove_dir quita un enlace o una carpeta vacía; nunca entra en lo que haya detrás.
        std::fs::remove_dir(dir).map_err(|_| format!("La carpeta {} no la creó AdminOps y tiene cosas dentro: bórrala y vuelve a probar.", dir.display()))?;
    }
    // Si la acaba de crear este proceso, es suya aunque el dueño salga con su nombre y no como Administradores.
    let made = match std::fs::create_dir(dir) {
        Ok(()) => true,
        Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => false,
        Err(e) => return Err(format!("No se pudo crear la carpeta del enlace: {e}")),
    };
    let failed = |e: String| format!("No se pudo proteger la carpeta del enlace: {e}");
    let h = open_dir_no_follow(dir).map_err(failed)?;
    if !made && handle_owned_by_admins(&h) != Some(true) {
        return Err(format!("La carpeta {} cambió mientras se preparaba: no se toca. Vuelve a probar.", dir.display()));
    }
    set_admin_owner(&h).map_err(failed)?;
    set_closed_dacl(&h).map_err(failed)?;
    // Ya cerrada, nadie más puede meter nada: se mira lo que hay y solo se queda lo que dejó un administrador o el
    // sistema.
    // A partir de aquí la ruta ya no se puede cambiar: es de los administradores, dentro de una que también lo es.
    let r = renew_files(dir, |p| owned_by_admins(p) == Some(true));
    drop((h, ph));
    r
}

#[cfg(not(windows))]
fn protect_dir(_: &std::path::Path) -> Result<(), String> {
    Err("Solo en Windows.".into())
}

/// Repasa la carpeta: los archivos de fiar (`trusted`: los dejó un administrador o el sistema) se quedan como están
/// (no se leen ni se reescriben, que quien atiende el enlace puede estar escribiéndolos) y los demás se quitan, sin
/// leerlos. Dentro solo hay archivos sueltos de AdminOps: una carpeta o un enlace no son suyos.
fn renew_files(dir: &std::path::Path, trusted: impl Fn(&std::path::Path) -> bool) -> Result<(), String> {
    let list = std::fs::read_dir(dir).map_err(|e| format!("No se pudo leer la carpeta del enlace: {e}"))?;
    for p in list.flatten().map(|e| e.path()) {
        let meta = match std::fs::symlink_metadata(&p) {
            Ok(m) => m,
            // Un temporal que quien atiende el enlace acaba de renombrar: ya no está.
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => continue,
            Err(e) => return Err(format!("No se pudo leer la carpeta del enlace: {e}")),
        };
        if crate::defapps::is_link(&p) || !meta.is_file() {
            return Err(format!("En la carpeta {} hay algo que no es de AdminOps ({}): bórralo y vuelve a probar.", dir.display(), p.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default()));
        }
        if trusted(&p) {
            continue;
        }
        match std::fs::remove_file(&p) {
            Ok(()) => {}
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => {}
            Err(e) => return Err(format!("No se pudo quitar de la carpeta del enlace un archivo que no es de AdminOps: {e}")),
        }
    }
    Ok(())
}

fn install_script(exe: &str) -> String {
    format!(
        "{}$ErrorActionPreference = 'Stop'\n\
         $action = New-ScheduledTaskAction -Execute $exe -Argument '--link-service'\n\
         $trigger = New-ScheduledTaskTrigger -AtStartup\n\
         $principal = New-ScheduledTaskPrincipal -UserId 'SYSTEM' -LogonType ServiceAccount -RunLevel Highest\n\
         $settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable -MultipleInstances IgnoreNew -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 1) -ExecutionTimeLimit ([TimeSpan]::Zero)\n\
         Register-ScheduledTask -TaskPath '{TASK_PATH}' -TaskName '{TASK_NAME}' -Action $action -Trigger $trigger -Principal $principal -Settings $settings -Description 'Atiende el enlace entre equipos de AdminOps aunque nadie tenga la sesión abierta.' -Force | Out-Null\n\
         Start-ScheduledTask -TaskPath '{TASK_PATH}' -TaskName '{TASK_NAME}'\n'ok'",
        crate::ps::text_var("exe", exe),
    )
}

fn remove_script() -> String {
    format!(
        "Stop-ScheduledTask -TaskPath '{TASK_PATH}' -TaskName '{TASK_NAME}' -ErrorAction SilentlyContinue\n\
         Unregister-ScheduledTask -TaskPath '{TASK_PATH}' -TaskName '{TASK_NAME}' -Confirm:$false -ErrorAction SilentlyContinue\n'ok'"
    )
}

/// «Que lo atienda el equipo, siempre». Lo pone un administrador, y solo en un AdminOps instalado: una tarea del
/// sistema no puede depender de un pendrive.
#[tauri::command(async)]
pub fn link_service_set(app: tauri::AppHandle, on: bool) -> Result<ServiceState, String> {
    if !crate::elevation::is_elevated() {
        return Err("Hace falta abrir AdminOps como administrador (modo técnico) para cambiar esto.".into());
    }
    if on && super::trust_read().is_none() {
        return Err("Primero importa aquí la configuración de empresa de tu técnico marcando «Enlace de la empresa»: donde atiende el propio equipo no se enlaza con código, solo con esa llave.".into());
    }
    if on && crate::paths::is_portable() {
        return Err("Desde un pendrive no se puede: instala AdminOps en este equipo para que lo atienda siempre.".into());
    }
    use crate::tweaks::model::{RegData, RegKind};
    let opts = || crate::ps::Opts { timeout: Some(Duration::from_secs(90)), task: None };
    let r = if on {
        let exe = std::env::current_exe().map_err(|e| e.to_string())?.display().to_string();
        let dir = dir().ok_or("No se encuentra la carpeta de datos del equipo.")?;
        let was = wanted();
        // Primero la carpeta, cerrada; luego la marca: la app y la barra sueltan el puerto, y el servicio lo coge al
        // arrancar.
        protect_dir(&dir)
            .and_then(|()| crate::tweaks::registry::write(ACCEPT_KEY, WANT_VALUE, RegKind::Dword, &RegData::Int(1)))
            .and_then(|()| {
                std::thread::sleep(Duration::from_secs(4));
                crate::ps::powershell_opts(&install_script(&exe), opts()).map_err(|e| format!("Windows no dejó crear la tarea del sistema: {}", crate::ps::clean_error(&e)))
            })
            .and_then(|out| if out.trim_end().ends_with("ok") { Ok(()) } else { Err(format!("Windows no dejó crear la tarea del sistema: {}", crate::ps::clean_error(&out))) })
            .inspect_err(|_| {
                // Si ya estaba puesto (y su tarea sigue ahí), la marca se queda: quitarla dejaría la tarea sin dueño.
                if !was {
                    let _ = crate::tweaks::registry::write(ACCEPT_KEY, WANT_VALUE, RegKind::Dword, &RegData::Int(0));
                }
            })
    } else {
        crate::ps::powershell_opts(&remove_script(), opts()).and_then(|_| crate::tweaks::registry::write(ACCEPT_KEY, WANT_VALUE, RegKind::Dword, &RegData::Int(0)))
    };
    crate::tweaks::record_app(&app, if on { "Hacer que el equipo atienda siempre el enlace con AdminOps (tarea del sistema)" } else { "Dejar de atender el enlace con una tarea del sistema" }, &r);
    r?;
    if on {
        // Darle un momento a arrancar, para decir la verdad sobre si ya atiende.
        for _ in 0..10 {
            if port_taken() {
                break;
            }
            std::thread::sleep(Duration::from_secs(1));
        }
    }
    let _ = app.emit("link://changed", ());
    Ok(state())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn la_tarea_corre_como_sistema_al_arrancar() {
        let s = install_script(r"C:\Program Files\AdminOps\adminops.exe");
        assert!(s.contains("-UserId 'SYSTEM'") && s.contains("-AtStartup") && s.contains("--link-service"));
        assert!(s.contains(r"-TaskPath '\AdminOps\' -TaskName 'Enlace'"));
        // La carpeta ya no la toca el script: nada de permisos hacia dentro, que seguirían un enlace.
        assert!(!s.contains("icacls") && !s.contains("$dir"));
        assert!(remove_script().contains("Unregister-ScheduledTask"));
    }

    fn tmp(name: &str) -> PathBuf {
        let d = std::env::temp_dir().join(format!("adminops-svc-{name}-{}-{}", std::process::id(), random_hex(4)));
        std::fs::create_dir_all(&d).unwrap();
        d
    }

    #[test]
    fn los_archivos_de_fiar_se_quedan_como_estan() {
        let d = tmp("rehacer");
        std::fs::write(d.join("enlaces.json"), b"{\"id\":\"abc\"}").unwrap();
        std::fs::write(d.join("enlace-hecho.json"), b"[]").unwrap();
        renew_files(&d, |_| true).unwrap();
        assert_eq!(std::fs::read(d.join("enlaces.json")).unwrap(), b"{\"id\":\"abc\"}");
        assert_eq!(std::fs::read(d.join("enlace-hecho.json")).unwrap(), b"[]");
        let _ = std::fs::remove_dir_all(&d);
    }

    #[test]
    fn lo_que_dejo_otro_no_se_conserva() {
        let d = tmp("ajeno");
        std::fs::write(d.join("enlaces.json"), b"{}").unwrap();
        std::fs::write(d.join("enlace-hecho.json"), b"[\"falso\"]").unwrap();
        renew_files(&d, |p| p.file_name().is_some_and(|n| n == "enlaces.json")).unwrap();
        assert!(d.join("enlaces.json").is_file() && !d.join("enlace-hecho.json").exists());
        let _ = std::fs::remove_dir_all(&d);
    }

    #[test]
    fn con_una_carpeta_dentro_no_se_sigue() {
        // Lo que un usuario pudo dejar antes: una carpeta suya (o una unión a otra parte).
        let d = tmp("dentro");
        std::fs::create_dir_all(d.join("otra")).unwrap();
        std::fs::write(d.join("otra").join("x.txt"), b"x").unwrap();
        let e = renew_files(&d, |_| true).unwrap_err();
        assert!(e.contains("no es de AdminOps") && e.contains("otra"), "{e}");
        // Y no se ha entrado en ella.
        assert!(d.join("otra").join("x.txt").is_file());
        let _ = std::fs::remove_dir_all(&d);
    }

    #[cfg(windows)]
    #[test]
    fn con_una_union_dentro_la_carpeta_no_se_toca() {
        let d = tmp("union");
        let target = tmp("destino");
        std::fs::write(target.join("ajeno.txt"), b"ajeno").unwrap();
        let link = d.join("enlaces.json");
        let made = std::process::Command::new("cmd").args(["/C", "mklink", "/J"]).arg(&link).arg(&target).output().is_ok_and(|o| o.status.success());
        if made {
            assert!(crate::defapps::has_links_inside(&d));
            assert!(renew_files(&d, |_| true).is_err());
            // Lo de detrás sigue como estaba.
            assert_eq!(std::fs::read(target.join("ajeno.txt")).unwrap(), b"ajeno");
            let _ = std::fs::remove_dir(&link);
        }
        let _ = std::fs::remove_dir_all(&d);
        let _ = std::fs::remove_dir_all(&target);
    }
}
