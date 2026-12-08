//! El lado del equipo administrado: contar cómo está, apuntar lo que hace el técnico (para que la persona lo vea en su
//! Panel) y pedirle ayuda.

use super::*;

// ---------- Cómo está este equipo ----------

static AV: Mutex<Option<(Instant, Value)>> = Mutex::new(None);
static AV_ASKING: AtomicBool = AtomicBool::new(false);

/// El antivirus se pregunta con PowerShell: como mucho, cada diez minutos.
fn antivirus() -> Value {
    // El candado no se tiene mientras corre PowerShell: si tarda, los demás «cómo está» contestan con lo último sabido.
    let known = AV.lock().unwrap_or_else(|e| e.into_inner()).clone();
    if let Some((at, v)) = &known {
        if at.elapsed() < Duration::from_secs(600) || AV_ASKING.swap(true, Ordering::SeqCst) {
            return v.clone();
        }
    } else if AV_ASKING.swap(true, Ordering::SeqCst) {
        return json!({ "state": "unknown", "text": "" });
    }
    let _asking = Busy(&AV_ASKING);
    let v = match crate::avstate::av_stale_check() {
        Ok(i) if i.issue => json!({ "state": "bad", "text": i.stale.iter().map(|s| s.name.clone()).collect::<Vec<_>>().join(", ") }),
        Ok(_) => json!({ "state": "ok", "text": "" }),
        Err(_) => json!({ "state": "unknown", "text": "" }),
    };
    *AV.lock().unwrap_or_else(|e| e.into_inner()) = Some((Instant::now(), v.clone()));
    v
}

fn reboot_pending() -> bool {
    use crate::tweaks::registry::key_exists;
    key_exists(r"HKLM\SOFTWARE\Microsoft\Windows\CurrentVersion\Component Based Servicing\RebootPending")
        || key_exists(r"HKLM\SOFTWARE\Microsoft\Windows\CurrentVersion\WindowsUpdate\Auto Update\RebootRequired")
        // Lo mismo que mira la revisión completa: archivos que Windows cambia en el próximo arranque.
        || crate::tweaks::registry::read_raw(r"HKLM\SYSTEM\CurrentControlSet\Control\Session Manager", "PendingFileRenameOperations").is_some()
}

fn windows_name() -> String {
    let read = |name: &str| crate::tweaks::registry::read_string(r"HKLM\SOFTWARE\Microsoft\Windows NT\CurrentVersion", name).unwrap_or_default();
    let build: u32 = read("CurrentBuildNumber").parse().unwrap_or(0);
    // «ProductName» sigue diciendo Windows 10 en Windows 11: manda el número de compilación.
    let edition = read("ProductName").replace("Windows 10 ", "").replace("Windows 11 ", "");
    format!("Windows {} {edition}", if build >= 22_000 { 11 } else { 10 }).trim().to_string()
}

/// Lo que el equipo cuenta de sí mismo al técnico. Todo son lecturas: no cambia nada.
pub(super) fn status(version: &str, kind: &str) -> Value {
    let ctx = crate::context::read();
    let mut sys = sysinfo::System::new();
    sys.refresh_memory();
    let total = sys.total_memory().max(1);
    json!({
        "name": crate::paths::host(),
        "version": version,
        "elevated": crate::elevation::is_elevated(),
        "host": kind,
        // El enlace del equipo corre como cuenta del sistema: sin nadie con la sesión abierta, no hay «usuario».
        "user": crate::target_user::get().filter(|t| t.redirected || !super::service::active()).map(|t| t.name.clone()).unwrap_or_default(),
        "os": windows_name(),
        "drive": ctx.system_drive,
        "freeBytes": ctx.free_bytes,
        "totalBytes": ctx.total_bytes,
        "memUsed": (sys.used_memory() * 100 / total) as u32,
        "uptimeSecs": sysinfo::System::uptime(),
        "rebootPending": reboot_pending(),
        "antivirus": antivirus(),
        "help": help_dir().and_then(|d| pending_help(&d, kind)),
    })
}

/// «1,4 GB», «320 MB».
pub(super) fn size(bytes: u64) -> String {
    const MB: f64 = 1024.0 * 1024.0;
    let b = bytes as f64;
    if b >= 1024.0 * MB {
        format!("{:.1} GB", b / (1024.0 * MB)).replace('.', ",")
    } else {
        format!("{:.0} MB", b / MB)
    }
}

// ---------- Lo que hizo el técnico ----------

#[derive(Serialize, Deserialize, Clone, Default, Debug, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct Done {
    when: u64,
    /// El equipo desde el que se hizo.
    who: String,
    what: String,
    detail: String,
    ok: bool,
}

const DONE_MAX: usize = 100;
static DONE: Mutex<()> = Mutex::new(());

fn done_file(dir: &Path) -> PathBuf {
    dir.join("enlace-hecho.json")
}

/// Apunta algo que hizo el técnico por el enlace. Nada pasa a escondidas: la persona lo ve en su Panel.
pub(super) fn note_done(dir: &Path, who: &str, what: &str, detail: &str, ok: bool) {
    let _guard = DONE.lock().unwrap_or_else(|e| e.into_inner());
    let _across = crate::paths::CrossProcessLock::acquire("AdminOpsEnlaceHecho");
    let file = done_file(dir);
    let mut list: Vec<Done> = crate::paths::read_json(&file);
    list.push(Done { when: now_ms(), who: who.into(), what: what.into(), detail: detail.chars().take(200).collect(), ok });
    let extra = list.len().saturating_sub(DONE_MAX);
    list.drain(..extra);
    let _ = std::fs::create_dir_all(dir);
    let _ = crate::paths::write_json(&file, &list);
}

pub(super) fn done_list(dir: &Path) -> Vec<Done> {
    let mut list: Vec<Done> = crate::paths::read_json(&done_file(dir));
    list.reverse();
    list
}

static ACTING: Mutex<Option<Instant>> = Mutex::new(None);

/// Un aviso discreto mientras el técnico actúa (como mucho, uno cada veinte segundos).
pub(super) fn acting(app: &tauri::AppHandle, body: &str) {
    let mut last = ACTING.lock().unwrap_or_else(|e| e.into_inner());
    if last.is_some_and(|t| t.elapsed() < Duration::from_secs(20)) {
        return;
    }
    *last = Some(Instant::now());
    // El enlace del equipo no tiene con qué enseñar un aviso discreto: queda en «Lo que hizo tu técnico».
    if super::service::active() {
        return;
    }
    crate::toast::show(app, "Tu técnico está trabajando en este equipo", body, &[], |_| {});
}

/// Lo que hizo el técnico en este equipo por el enlace, lo último primero.
#[tauri::command]
pub fn link_done_log(app: tauri::AppHandle) -> Vec<Done> {
    let mut list = done_list(&crate::paths::machine_data_dir(&app));
    // Lo que hizo el servicio del enlace (si está puesto) queda en la carpeta del equipo.
    if let Some(dir) = super::service::data_dir() {
        list.extend(done_list(&dir));
        list.sort_by(|a, b| b.when.cmp(&a.when));
    }
    list.truncate(DONE_MAX);
    list
}

// ---------- Pedir ayuda al técnico ----------
//
// La petición la escribe la persona desde su AdminOps y la lee quien atienda el enlace en este equipo, que puede ser
// otro proceso (la barra, o el servicio): por eso vive en un archivo de la carpeta de datos del equipo, uno por cuenta
// de Windows. Quien atiende apunta en otro archivo, suyo, las que el técnico ya vio.

#[derive(Serialize, Deserialize, Clone, Default, Debug, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct Help {
    id: String,
    when: u64,
    user: String,
    text: String,
}

const HELP_FOR: u64 = 24 * 3_600_000;

pub(super) fn help_dir() -> Option<PathBuf> {
    std::env::var_os("ProgramData").map(|p| PathBuf::from(p).join("AdminOps").join("ayuda"))
}

fn account() -> String {
    let name: String = std::env::var("USERNAME").unwrap_or_default().chars().filter(|c| c.is_alphanumeric() || matches!(c, '-' | '_' | '.')).take(40).collect();
    if name.is_empty() {
        "usuario".into()
    } else {
        name
    }
}

fn fresh(h: &Help) -> bool {
    valid_help_id(&h.id) && now_ms().saturating_sub(h.when) < HELP_FOR
}

fn valid_help_id(id: &str) -> bool {
    id.len() == 12 && id.chars().all(|c| c.is_ascii_hexdigit())
}

/// Lee un archivo pequeño de una carpeta donde escribe cualquiera: solo archivos de verdad (no enlaces) y de pocos KB.
fn read_small<T: Default + serde::de::DeserializeOwned>(path: &Path) -> T {
    match std::fs::symlink_metadata(path) {
        Ok(m) if m.is_file() && m.len() <= 16 * 1024 => crate::paths::read_json(path),
        _ => T::default(),
    }
}

fn seen_in(dir: &Path) -> Vec<String> {
    let Ok(entries) = std::fs::read_dir(dir) else { return Vec::new() };
    entries
        .flatten()
        .filter(|e| e.file_name().to_string_lossy().starts_with("vista-"))
        .flat_map(|e| read_small::<Vec<String>>(&e.path()))
        .collect()
}

/// Las peticiones que el técnico ya vio. Lo que apunta el enlace del equipo va en su carpeta, donde los usuarios solo
/// leen; con `trusted_only` no se cuenta lo de la carpeta común, donde cualquiera podría apuntar una como vista.
fn seen_ids(dir: &Path, trusted_only: bool) -> Vec<String> {
    let mut ids = super::service::data_dir().map(|d| seen_in(&d)).unwrap_or_default();
    if !trusted_only {
        ids.extend(seen_in(dir));
    }
    ids
}

/// La petición de esta cuenta, si sigue vigente.
fn own_help(dir: &Path, who: &str) -> Option<Help> {
    let h: Help = read_small(&dir.join(format!("ayuda-{who}.json")));
    fresh(&h).then_some(h)
}

fn ask_in(dir: &Path, who: &str, text: &str) -> Result<Help, String> {
    let text: String = text.split_whitespace().collect::<Vec<_>>().join(" ").chars().take(200).collect();
    if text.is_empty() {
        return Err("Di en una línea qué le pasa al equipo.".into());
    }
    std::fs::create_dir_all(dir).map_err(|e| format!("No se pudo guardar la petición: {e}"))?;
    let help = Help { id: random_hex(6), when: now_ms(), user: who.into(), text };
    crate::paths::write_json(&dir.join(format!("ayuda-{who}.json")), &help).map_err(|e| format!("No se pudo guardar la petición: {e}"))?;
    Ok(help)
}

/// La petición más reciente que el técnico aún no ha visto, para contársela.
pub(super) fn pending_help(dir: &Path, _kind: &str) -> Option<Value> {
    let seen = seen_ids(dir, super::service::active());
    let entries = std::fs::read_dir(dir).ok()?;
    entries
        .flatten()
        .filter(|e| e.file_name().to_string_lossy().starts_with("ayuda-"))
        .map(|e| read_small::<Help>(&e.path()))
        .filter(|h| fresh(h) && !seen.contains(&h.id))
        .max_by_key(|h| h.when)
        .map(|h| json!({ "id": h.id, "when": h.when, "user": clean_name(&h.user), "text": h.text.chars().filter(|c| !c.is_control()).take(200).collect::<String>() }))
}

/// El técnico vio la petición: se apunta, y la persona lo ve en su Panel.
pub(super) fn help_seen_in(dir: &Path, kind: &str, id: &str) {
    if !valid_help_id(id) {
        return;
    }
    let file = dir.join(format!("vista-{kind}-{}.json", account()));
    let mut ids: Vec<String> = read_small(&file);
    if !ids.iter().any(|i| i == id) {
        ids.push(id.to_string());
        let extra = ids.len().saturating_sub(20);
        ids.drain(..extra);
        let _ = std::fs::create_dir_all(dir);
        let _ = crate::paths::write_json(&file, &ids);
    }
}

pub(super) fn help_seen(kind: &str, id: &str) {
    // El enlace del equipo (que corre como el sistema) solo escribe en su carpeta, nunca en la que es de todos.
    let dir = if super::service::active() { super::service::data_dir() } else { help_dir() };
    if let Some(dir) = dir {
        help_seen_in(&dir, kind, id);
    }
}

#[derive(Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct HelpState {
    /// Hay un técnico enlazado a quien pedírsela.
    linked: bool,
    help: Option<Help>,
    /// El técnico ya la vio.
    seen: bool,
}

fn help_state(app: &tauri::AppHandle) -> HelpState {
    let linked = super::controllers(app).next().is_some();
    let Some(dir) = help_dir() else { return HelpState { linked, ..Default::default() } };
    let help = own_help(&dir, &account());
    let seen = help.as_ref().is_some_and(|h| seen_ids(&dir, false).contains(&h.id));
    HelpState { linked, help, seen }
}

/// ¿Hay petición de ayuda en marcha, y la vio ya el técnico?
#[tauri::command]
pub fn link_help_state(app: tauri::AppHandle) -> HelpState {
    help_state(&app)
}

/// «Pedir ayuda a mi técnico»: queda esperando a que su AdminOps pregunte (lo hace cada minuto mientras está abierto).
#[tauri::command]
pub fn link_help_ask(app: tauri::AppHandle, text: String) -> Result<HelpState, String> {
    if super::controllers(&app).next().is_none() {
        return Err("Este equipo no está enlazado con ningún técnico todavía.".into());
    }
    let dir = help_dir().ok_or("No se encuentra la carpeta de datos del equipo.")?;
    ask_in(&dir, &account(), &text)?;
    Ok(help_state(&app))
}

/// «Ya no hace falta».
#[tauri::command]
pub fn link_help_cancel(app: tauri::AppHandle) -> HelpState {
    if let Some(dir) = help_dir() {
        let _ = std::fs::remove_file(dir.join(format!("ayuda-{}.json", account())));
    }
    help_state(&app)
}

// ---------- La red, ¿pública? ----------

/// Con la red marcada como «Pública», Windows no deja entrar a nadie: el enlace no llega.
#[tauri::command(async)]
pub fn link_net_check() -> bool {
    crate::ps::powershell("[bool]@(Get-NetConnectionProfile -ErrorAction SilentlyContinue | Where-Object { \"$($_.NetworkCategory)\" -eq 'Public' }).Count").is_ok_and(|o| o.trim().eq_ignore_ascii_case("true"))
}

/// Marca como «Privada» la red a la que está conectado este equipo (la de la oficina o la de casa).
#[tauri::command(async)]
pub fn link_net_private(app: tauri::AppHandle) -> Result<(), String> {
    if !crate::elevation::is_elevated() {
        return Err("Hace falta abrir AdminOps como administrador (modo técnico) para cambiar esto.".into());
    }
    let r = crate::ps::powershell("Get-NetConnectionProfile | Where-Object { \"$($_.NetworkCategory)\" -eq 'Public' } | Set-NetConnectionProfile -NetworkCategory Private -ErrorAction Stop\n'ok'").map(|_| ());
    crate::tweaks::record_app(&app, "Marcar la red de este equipo como privada (para que entre el enlace)", &r);
    r
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp(name: &str) -> PathBuf {
        let d = std::env::temp_dir().join(format!("adminops-desk-{name}-{}-{}", std::process::id(), random_hex(4)));
        std::fs::create_dir_all(&d).unwrap();
        d
    }

    #[test]
    fn lo_que_hizo_el_tecnico_queda_apuntado_lo_ultimo_primero_y_con_tope() {
        let dir = temp("hecho");
        for i in 0..DONE_MAX + 5 {
            note_done(&dir, "PC-TECNICO", &format!("Cosa {i}"), "", i % 2 == 0);
        }
        let list = done_list(&dir);
        assert_eq!(list.len(), DONE_MAX);
        assert_eq!(list[0].what, format!("Cosa {}", DONE_MAX + 4));
        assert_eq!(list[0].who, "PC-TECNICO");
        assert!(list[0].ok);
    }

    #[test]
    fn la_ayuda_llega_al_tecnico_hasta_que_la_ve() {
        let dir = temp("ayuda");
        assert!(pending_help(&dir, "app").is_none());
        assert!(ask_in(&dir, "marta", "   ").is_err());
        let h = ask_in(&dir, "marta", "No   imprime\nla de recepción").unwrap();
        assert_eq!(h.text, "No imprime la de recepción");
        let p = pending_help(&dir, "app").unwrap();
        assert_eq!(p["id"], h.id);
        assert_eq!(p["user"], "marta");
        assert_eq!(own_help(&dir, "marta"), Some(h.clone()));
        assert!(own_help(&dir, "luis").is_none());
        // Otra persona del equipo pide después: sale la suya, la más reciente.
        std::thread::sleep(Duration::from_millis(5));
        let other = ask_in(&dir, "luis", "Internet va raro").unwrap();
        assert_eq!(pending_help(&dir, "app").unwrap()["id"], other.id);
        help_seen_in(&dir, "app", &other.id);
        assert_eq!(pending_help(&dir, "app").unwrap()["id"], h.id);
        help_seen_in(&dir, "app", &h.id);
        assert!(pending_help(&dir, "app").is_none());
        assert!(seen_in(&dir).contains(&h.id));
        // Un identificador que no lo es no se apunta.
        help_seen_in(&dir, "app", "../../x");
        assert_eq!(seen_in(&dir).len(), 2);
    }

    #[test]
    fn una_peticion_vieja_o_rara_no_cuenta() {
        let dir = temp("vieja");
        crate::paths::write_json(&dir.join("ayuda-ana.json"), &Help { id: "abcdef012345".into(), when: now_ms() - HELP_FOR - 1, user: "ana".into(), text: "x".into() }).unwrap();
        crate::paths::write_json(&dir.join("ayuda-eva.json"), &Help { id: "no-es-un-id".into(), when: now_ms(), user: "eva".into(), text: "x".into() }).unwrap();
        assert!(pending_help(&dir, "app").is_none());
    }

    #[test]
    fn tamanos_en_cristiano() {
        assert_eq!(size(1_503_238_553), "1,4 GB");
        assert_eq!(size(335_544_320), "320 MB");
        assert_eq!(size(0), "0 MB");
    }

    #[test]
    fn el_estado_trae_lo_que_ensena_la_tarjeta() {
        let s = status("1.6.1", "app");
        for k in ["name", "version", "elevated", "host", "user", "os", "freeBytes", "totalBytes", "memUsed", "uptimeSecs", "rebootPending", "antivirus", "help"] {
            assert!(s.get(k).is_some(), "falta {k}");
        }
        assert!(s["os"].as_str().unwrap().starts_with("Windows 1"));
    }
}
