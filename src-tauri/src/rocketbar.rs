//! La barra de herramientas del cohete: lo que necesita además de `rocket` (la ventana y su borde) y
//! `rocketplus`: los arreglos rápidos que estén activos, abrir Teams o el correo y Ctrl+Alt+T para sacarla
//! o esconderla desde cualquier programa.

use tauri::Emitter;

pub const BAR_EVENT: &str = "rocket://bar";
/// Ctrl+Alt+Mayús+1…9: abre la herramienta de ese puesto de la barra (el número, de 0 a 8).
pub const TOOL_EVENT: &str = "rocket://tool";
/// Las herramientas de la barra, en su orden de fábrica.
/// Las de después de «app» son opcionales: apagadas de fábrica, se encienden en «Personalizar».
pub const TOOLS: [&str; 20] = ["rec", "clip", "speed", "note", "mon", "fix", "card", "help", "teams", "mail", "app", "contacts", "printer", "screens", "wifi", "keyboard", "folders", "lock", "restart", "cmd"];

pub fn valid_tools(list: &[String]) -> bool {
    list.iter().all(|t| TOOLS.contains(&t.as_str())) && {
        let mut seen = std::collections::HashSet::new();
        list.iter().all(|t| seen.insert(t))
    }
}

/// Los arreglos rápidos activos (los mismos del menú del reloj): (id, nombre).
#[tauri::command]
pub fn bar_fixes(app: tauri::AppHandle) -> Vec<(String, String)> {
    let all: std::collections::HashMap<String, String> = crate::tray::tray_fixes_available().into_iter().collect();
    crate::tray::enabled_fixes(&app).into_iter().filter_map(|id| all.get(&id).map(|l| (id.clone(), l.clone()))).collect()
}

/// Teams o el correo, como el usuario.
#[tauri::command]
pub fn bar_open_comm(kind: String) -> Result<(), String> {
    match kind.as_str() {
        "teams" => crate::shellopen::open("msteams:"),
        "mail" => crate::shellopen::open("mailto:"),
        // Outlook clásico o el nuevo, el que haya. Se mira antes qué está registrado: sin programa, Windows dice
        // «abrir» y saca su aviso en inglés en vez de fallar (y ya no se probaría el siguiente).
        "outlook" => match ["outlook", "ms-outlook", "mailto"].into_iter().find(|p| crate::shellopen::protocol_registered(p)) {
            Some(p) => crate::shellopen::open(&format!("{p}:")),
            None => Err("No hay Outlook ni ningún programa de correo instalado en este equipo.".into()),
        },
        _ => Err("No se sabe qué abrir.".into()),
    }
}

/// Un archivo soltado sobre una herramienta de la barra (M1). Correo: mensaje nuevo con él adjunto (Outlook clásico;
/// con otro programa de correo, copiado para pegarlo). Teams: copiado para pegarlo en el chat (Teams no deja adjuntar
/// desde fuera). Impresora: se imprime con el programa que Windows tenga para ese tipo. Notas: una nota nueva con él
/// (la imagen dentro; otro archivo, su ruta). Devuelve lo que se le dice al usuario.
#[tauri::command(async)]
pub fn bar_drop(app: tauri::AppHandle, tool: String, path: String) -> Result<String, String> {
    let p = std::path::PathBuf::from(&path);
    if path.is_empty() || path.len() > 2000 || path.contains('\0') || !p.is_absolute() {
        return Err("Ruta no válida.".into());
    }
    let meta = std::fs::metadata(&p).map_err(|_| "Ese archivo ya no está.".to_string())?;
    let name = p.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_else(|| path.clone());
    match tool.as_str() {
        "mail" => {
            if meta.is_dir() {
                return Err("Una carpeta no se puede adjuntar: comprímela antes (clic derecho → Comprimir).".into());
            }
            if let Some(outlook) = classic_outlook() {
                std::process::Command::new(outlook).arg("/a").arg(&p).spawn().map_err(|e| format!("No se pudo abrir Outlook: {e}"))?;
                return Ok(format!("Correo nuevo con {name} adjunto"));
            }
            copy_file_to_clipboard(&p)?;
            bar_open_comm("mail".into())?;
            Ok(format!("{name} copiado: pégalo en el correo con Ctrl+V"))
        }
        "teams" => {
            copy_file_to_clipboard(&p)?;
            bar_open_comm("teams".into())?;
            Ok(format!("{name} copiado: pégalo en el chat de Teams con Ctrl+V"))
        }
        "printer" => {
            if meta.is_dir() {
                return Err("Una carpeta no se puede imprimir: suelta los archivos de uno en uno.".into());
            }
            print_file(&p)?;
            Ok(format!("{name} enviado a la impresora"))
        }
        "note" => {
            let image = image_mime(&p).filter(|_| meta.is_file() && meta.len() <= 2_000_000);
            let mut note = crate::notebook::Note { title: name.clone(), ..Default::default() };
            match image {
                Some(mime) => {
                    use base64::Engine;
                    let bytes = std::fs::read(&p).map_err(|e| format!("No se pudo leer el archivo: {e}"))?;
                    note.images = vec![format!("data:{mime};base64,{}", base64::engine::general_purpose::STANDARD.encode(bytes))];
                }
                // Sin el nombre del usuario (la carpeta del perfil, como «Carpeta personal»), igual que en la interfaz.
                None => note.text = format!("Archivo: {}", friendly_path(&p.to_string_lossy())),
            }
            crate::notebook::notes_save(app, note)?;
            Ok(format!("Nota nueva con {name}"))
        }
        _ => Err("Esa herramienta no recibe archivos.".into()),
    }
}

/// El tipo de imagen que se puede meter en una nota, por la extensión.
fn image_mime(p: &std::path::Path) -> Option<&'static str> {
    match p.extension()?.to_string_lossy().to_ascii_lowercase().as_str() {
        "png" => Some("image/png"),
        "jpg" | "jpeg" => Some("image/jpeg"),
        "gif" => Some("image/gif"),
        "webp" => Some("image/webp"),
        "bmp" => Some("image/bmp"),
        _ => None,
    }
}

/// El Outlook clásico (el que acepta `/a archivo`), por su entrada en «App Paths». El nuevo Outlook no la tiene.
fn classic_outlook() -> Option<std::path::PathBuf> {
    #[cfg(windows)]
    {
        use winreg::enums::{HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE};
        let sub = r"Software\Microsoft\Windows\CurrentVersion\App Paths\OUTLOOK.EXE";
        [HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE].into_iter().find_map(|root| {
            let v: String = winreg::RegKey::predef(root).open_subkey(sub).ok()?.get_value("").ok()?;
            let p = std::path::PathBuf::from(v.trim().trim_matches('"'));
            p.is_file().then_some(p)
        })
    }
    #[cfg(not(windows))]
    None
}

/// Imprime un archivo con el programa que Windows tenga para ese tipo (el verbo «imprimir»), en la predeterminada.
fn print_file(p: &std::path::Path) -> Result<(), String> {
    #[cfg(windows)]
    {
        use windows_sys::Win32::UI::Shell::ShellExecuteW;
        use windows_sys::Win32::UI::WindowsAndMessaging::SW_SHOWMINNOACTIVE;
        let wide = |s: &std::ffi::OsStr| {
            use std::os::windows::ffi::OsStrExt;
            s.encode_wide().chain(Some(0)).collect::<Vec<u16>>()
        };
        let (verb, file) = (wide("print".as_ref()), wide(p.as_os_str()));
        let dir = p.parent().map(|d| wide(d.as_os_str()));
        // SAFETY: cadenas terminadas en cero, vivas durante la llamada.
        let r = unsafe { ShellExecuteW(std::ptr::null_mut(), verb.as_ptr(), file.as_ptr(), std::ptr::null(), dir.as_ref().map_or(std::ptr::null(), |d| d.as_ptr()), SW_SHOWMINNOACTIVE) } as isize;
        match r {
            r if r > 32 => Ok(()),
            // SE_ERR_NOASSOC: ningún programa sabe imprimir ese tipo.
            31 => Err("Windows no sabe imprimir este tipo de archivo: ábrelo e imprímelo desde su programa.".into()),
            r => Err(format!("No se pudo imprimir (código {r}).")),
        }
    }
    #[cfg(not(windows))]
    {
        let _ = p;
        Err("Solo en Windows.".into())
    }
}

/// Pone un archivo en el portapapeles como si se hubiera copiado en el Explorador (CF_HDROP).
#[cfg(windows)]
pub fn copy_file_to_clipboard(path: &std::path::Path) -> Result<(), String> {
    use windows_sys::Win32::Foundation::HANDLE;
    use windows_sys::Win32::System::DataExchange::{CloseClipboard, EmptyClipboard, OpenClipboard, SetClipboardData};
    use windows_sys::Win32::Foundation::GlobalFree;
    use windows_sys::Win32::System::Memory::{GlobalAlloc, GlobalLock, GlobalUnlock, GMEM_MOVEABLE, GMEM_ZEROINIT};
    use windows_sys::Win32::UI::Shell::DROPFILES;
    const CF_HDROP: u32 = 15;
    // DROPFILES y, detrás, la lista de rutas en UTF-16 terminada en dos ceros.
    let wide: Vec<u16> = path.as_os_str().to_string_lossy().encode_utf16().chain([0, 0]).collect();
    let head = std::mem::size_of::<DROPFILES>();
    let total = head + wide.len() * 2;
    // SAFETY: memoria global propia, del tamaño exacto; si SetClipboardData la acepta, pasa a ser del sistema.
    unsafe {
        let mem = GlobalAlloc(GMEM_MOVEABLE | GMEM_ZEROINIT, total);
        if mem.is_null() {
            return Err("Sin memoria para copiar.".into());
        }
        let p = GlobalLock(mem) as *mut u8;
        if p.is_null() {
            GlobalFree(mem);
            return Err("Sin memoria para copiar.".into());
        }
        let df = p as *mut DROPFILES;
        (*df).pFiles = head as u32;
        (*df).fWide = 1;
        std::ptr::copy_nonoverlapping(wide.as_ptr() as *const u8, p.add(head), wide.len() * 2);
        GlobalUnlock(mem);
        if OpenClipboard(std::ptr::null_mut()) == 0 {
            GlobalFree(mem);
            return Err("El portapapeles está ocupado por otro programa: vuelve a probar.".into());
        }
        EmptyClipboard();
        let ok = !SetClipboardData(CF_HDROP, mem as HANDLE).is_null();
        CloseClipboard();
        if !ok {
            GlobalFree(mem);
            return Err("Windows no aceptó el archivo en el portapapeles.".into());
        }
    }
    Ok(())
}

#[cfg(not(windows))]
pub fn copy_file_to_clipboard(_: &std::path::Path) -> Result<(), String> {
    Err("Solo en Windows.".into())
}

const QA_PKG: &str = "MicrosoftCorporationII.QuickAssist_8wekyb3d8bbwe";

/// ¿Está la Asistencia rápida de la Tienda? (Windows 11 la trae, pero se puede quitar.)
fn quick_assist_installed() -> bool {
    crate::ps::powershell("if (Get-AppxPackage -AllUsers -Name 'MicrosoftCorporationII.QuickAssist' -ErrorAction SilentlyContinue) { 'si' }")
        .map(|s| s.trim() == "si")
        .unwrap_or(false)
}

/// Asistencia rápida de Windows, lista para dar el código. `ms-quick-assist:` solo existe con la aplicación de la
/// Tienda instalada; si no está, se prueba la antigua (quickassist.exe) y, si tampoco, se instala con winget.
/// Devuelve lo que hizo, para decirlo en la barra.
#[tauri::command(async)]
pub fn bar_quick_assist() -> Result<String, String> {
    let open_store = || crate::shellopen::open(&format!("shell:AppsFolder\\{QA_PKG}!App"));
    if crate::shellopen::protocol_registered("ms-quick-assist") {
        crate::shellopen::open("ms-quick-assist:")?;
        return Ok("Asistencia rápida abierta".into());
    }
    if quick_assist_installed() {
        open_store()?;
        return Ok("Asistencia rápida abierta".into());
    }
    if let Some(sys) = std::env::var_os("SystemRoot") {
        let old = std::path::Path::new(&sys).join(r"System32\quickassist.exe");
        if old.exists() {
            crate::shellopen::run_as_user(&old.to_string_lossy(), "")?;
            return Ok("Asistencia rápida abierta".into());
        }
    }
    if !crate::elevation::is_elevated() {
        return Err("Asistencia rápida no está en este equipo. Para instalarla, abre AdminOps como administrador y vuelve a pulsar.".into());
    }
    // Abrirla no cambia nada (SAFE); instalarla sí: con el modo auditoría puesto, no.
    if crate::audit::active() {
        return Err("Asistencia rápida no está en este equipo, y con el modo auditoría puesto AdminOps no instala nada.".into());
    }
    // Instalarla desde la Tienda (id de Asistencia rápida en Microsoft Store) y abrirla.
    crate::ps::exec_opts(
        "winget",
        &["install", "--id", "9P7BP5VNWKX5", "--source", "msstore", "--accept-package-agreements", "--accept-source-agreements", "--disable-interactivity"],
        crate::ps::Opts { timeout: Some(std::time::Duration::from_secs(300)), task: None },
    )
    .map_err(|e| format!("Asistencia rápida no está en este equipo y no se pudo instalar: {}", crate::ps::clean_error(&e)))?;
    open_store()?;
    Ok("Asistencia rápida estaba quitada: instalada y abierta".into())
}

/// Captura de pantalla: la herramienta de recortes de Windows; si no está su enlace, Win+Mayús+S.
#[tauri::command(async)]
pub fn bar_screen_clip(app: tauri::AppHandle) -> Result<(), String> {
    if crate::shellopen::protocol_registered("ms-screenclip") {
        return crate::quicknote::open_screen_clip(app);
    }
    #[cfg(windows)]
    // SAFETY: entrada de teclado sintética con estructuras propias, como si se pulsara Win+Mayús+S.
    unsafe {
        use windows_sys::Win32::UI::Input::KeyboardAndMouse::{SendInput, INPUT, INPUT_0, INPUT_KEYBOARD, KEYBDINPUT, KEYEVENTF_KEYUP, VK_LWIN, VK_SHIFT};
        let key = |vk: u16, up: bool| INPUT { r#type: INPUT_KEYBOARD, Anonymous: INPUT_0 { ki: KEYBDINPUT { wVk: vk, wScan: 0, dwFlags: if up { KEYEVENTF_KEYUP } else { 0 }, time: 0, dwExtraInfo: 0 } } };
        let s = u16::from(b'S');
        let seq = [key(VK_LWIN, false), key(VK_SHIFT, false), key(s, false), key(s, true), key(VK_SHIFT, true), key(VK_LWIN, true)];
        if SendInput(seq.len() as u32, seq.as_ptr(), std::mem::size_of::<INPUT>() as i32) == 0 {
            return Err("No se pudo abrir el recorte: pulsa Win+Mayús+S.".into());
        }
    }
    Ok(())
}

/// «Wi-Fi Oficina-5G · 68 %» o «Cable»: lo que dice `netsh wlan show interfaces` (SSID y señal; vale en
/// cualquier idioma porque se buscan «SSID» y el porcentaje).
pub fn network_line(netsh: &str) -> String {
    let mut ssid = None;
    let mut signal = None;
    let mut connected = false;
    for l in netsh.lines() {
        let Some((k, v)) = l.split_once(':') else { continue };
        let (k, v) = (k.trim(), v.trim());
        if k == "SSID" {
            ssid = Some(v.to_string());
        } else if v.ends_with('%') && signal.is_none() {
            signal = Some(v.to_string());
        } else if v.eq_ignore_ascii_case("connected") || v.eq_ignore_ascii_case("conectado") {
            connected = true;
        }
    }
    match (connected, ssid) {
        (true, Some(s)) => format!("Wi-Fi «{s}»{}", signal.map(|x| format!(" · señal {x}")).unwrap_or_default()),
        _ => "Cable (o sin Wi-Fi)".into(),
    }
}

#[tauri::command(async)]
pub fn bar_network() -> String {
    network_line(&crate::ps::exec("netsh", &["wlan", "show", "interfaces"]).unwrap_or_default())
}

/// El Escritorio del usuario con la sesión abierta (no el de la cuenta que elevó AdminOps), también si
/// OneDrive lo tiene redirigido.
fn user_desktop() -> Option<std::path::PathBuf> {
    let u = crate::target_user::user_dirs()?;
    let root = match crate::target_user::hkcu_redirect() {
        Some(sid) => format!(r"HKU\{sid}"),
        None => "HKCU".into(),
    };
    let raw = crate::tweaks::registry::read_string(&format!(r"{root}\Software\Microsoft\Windows\CurrentVersion\Explorer\User Shell Folders"), "Desktop");
    let p = raw
        .map(|r| r.replace("%USERPROFILE%", &u.profile.to_string_lossy()))
        .map(std::path::PathBuf::from)
        .filter(|p| p.is_dir())
        .unwrap_or_else(|| u.profile.join("Desktop"));
    p.is_dir().then_some(p)
}

/// «Grabación 27-11-2026 10.42.mp4»: la fecha y la hora en que se grabó (sin «:», que Windows no deja).
pub fn desktop_name(started: u64) -> String {
    let dt = chrono::DateTime::from_timestamp(started as i64, 0).map(|d| d.with_timezone(&chrono::Local));
    match dt {
        Some(d) => format!("Grabación {}.mp4", d.format("%d-%m-%Y %H.%M")),
        None => "Grabación.mp4".into(),
    }
}

/// «Guardar en el Escritorio»: el vídeo al Escritorio del usuario, con la fecha en el nombre, para que quien
/// se pierde en el equipo sepa dónde está lo que tiene que mandar. Devuelve el nombre del archivo.
#[tauri::command(async)]
pub fn bar_save_desktop(app: tauri::AppHandle, id: String) -> Result<String, String> {
    let d = crate::faultrec::faultrec_get(app, id)?;
    let desk = user_desktop().ok_or("No se encuentra el Escritorio de este usuario.")?;
    let mut name = desktop_name(d.meta.started);
    // Si ya hay uno con ese nombre (dos grabaciones en el mismo minuto), «(2)», «(3)»…
    let mut n = 2;
    while desk.join(&name).exists() {
        name = desktop_name(d.meta.started).replace(".mp4", &format!(" ({n}).mp4"));
        n += 1;
    }
    std::fs::copy(&d.path, desk.join(&name)).map_err(|e| format!("No se pudo guardar en el Escritorio: {e}"))?;
    Ok(name)
}

// ---------- Los atajos de la barra ----------

/// Los atajos que se pueden cambiar: «bar» (sacar o esconder la barra) y «1»…«9» (la herramienta de ese puesto).
pub const KEY_IDS: [&str; 10] = ["bar", "1", "2", "3", "4", "5", "6", "7", "8", "9"];

const MOD_ALT: u32 = 0x1;
const MOD_CONTROL: u32 = 0x2;
const MOD_SHIFT: u32 = 0x4;
const MOD_WIN: u32 = 0x8;

/// Una combinación de teclas: los modificadores de `RegisterHotKey` y la tecla virtual.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Combo {
    pub mods: u32,
    pub vk: u32,
}

impl Combo {
    /// Cómo se escribe: «Ctrl+Alt+Mayús+7».
    pub fn text(self) -> String {
        let mut p: Vec<String> = Vec::new();
        for (bit, name) in [(MOD_CONTROL, "Ctrl"), (MOD_ALT, "Alt"), (MOD_SHIFT, "Mayús"), (MOD_WIN, "Win")] {
            if self.mods & bit != 0 {
                p.push(name.into());
            }
        }
        p.push(match self.vk {
            0x70..=0x7B => format!("F{}", self.vk - 0x6F),
            v => char::from_u32(v).map(String::from).unwrap_or_default(),
        });
        p.join("+")
    }
}

/// El de fábrica: Ctrl+Alt+T para la barra y Ctrl+Alt+Mayús+1…9 para las herramientas.
pub fn default_combo(id: &str) -> Option<Combo> {
    match id {
        "bar" => Some(Combo { mods: MOD_CONTROL | MOD_ALT, vk: u32::from(b'T') }),
        n => n.parse::<u32>().ok().filter(|n| (1..=9).contains(n)).map(|n| Combo { mods: MOD_CONTROL | MOD_ALT | MOD_SHIFT, vk: u32::from(b'0') + n }),
    }
}

/// Lee «Ctrl+Mayús+K» (también «Shift», en cualquier orden y con o sin tilde). No mira si vale: eso es `check_combo`.
pub fn parse_combo(text: &str) -> Result<Combo, String> {
    let mut mods = 0;
    let mut key = None;
    for raw in text.split('+') {
        let t = raw.trim();
        match t.to_lowercase().as_str() {
            "ctrl" | "control" => mods |= MOD_CONTROL,
            "alt" => mods |= MOD_ALT,
            "mayús" | "mayus" | "shift" => mods |= MOD_SHIFT,
            "win" | "windows" => mods |= MOD_WIN,
            _ => {
                let up = t.to_uppercase();
                let vk = match up.as_bytes() {
                    [c] if c.is_ascii_uppercase() || c.is_ascii_digit() => Some(u32::from(*c)),
                    [b'F', ..] => up[1..].parse::<u32>().ok().filter(|n| (1..=12).contains(n)).map(|n| 0x6F + n),
                    _ => None,
                };
                if key.replace(vk.ok_or("Solo valen letras, números y F1 a F12.")?).is_some() {
                    return Err("Solo una tecla además de Ctrl, Alt, Mayús o Win.".into());
                }
            }
        }
    }
    Ok(Combo { mods, vk: key.ok_or("Falta la tecla: pulsa una letra, un número o F1 a F12.")? })
}

/// ¿Se puede usar como atajo de toda la sesión? Sin Mayús, Ctrl+Alt+letra o número es AltGr en el teclado español
/// (quitaría «@», «#» o «|»), y una letra con un solo modificador (Ctrl+C…) pisaría a todos los programas.
pub fn check_combo(c: Combo) -> Result<(), String> {
    let is_f = (0x70..=0x7B).contains(&c.vk);
    let n_mods = (c.mods & (MOD_CONTROL | MOD_ALT | MOD_SHIFT | MOD_WIN)).count_ones();
    if c.mods & (MOD_CONTROL | MOD_ALT | MOD_WIN) == 0 {
        return Err("Hace falta Ctrl, Alt o Win además de la tecla.".into());
    }
    if !is_f && c.mods & MOD_CONTROL != 0 && c.mods & MOD_ALT != 0 && c.mods & MOD_SHIFT == 0 {
        return Err("Ctrl+Alt con una letra o un número es la tecla AltGr del teclado español (quita «@», «#» y «|»): añade Mayús.".into());
    }
    if !is_f && n_mods < 2 {
        return Err("Una letra o un número necesita dos teclas de control (por ejemplo Ctrl+Mayús): con una sola pisaría los atajos de los demás programas.".into());
    }
    if c.mods == MOD_ALT && c.vk == 0x73 {
        return Err("Alt+F4 cierra ventanas: elige otra.".into());
    }
    Ok(())
}

/// Los atajos que valen (por ejemplo `{"bar": "Ctrl+Mayús+K"}`): ninguno repetido ni inválido. Los que no están, son de fábrica.
pub fn check_keys(keys: &std::collections::BTreeMap<String, String>) -> Result<(), String> {
    let mut used: Vec<(Combo, &str)> = Vec::new();
    for id in KEY_IDS {
        let factory = default_combo(id).ok_or("Atajo no válido.")?;
        let c = match keys.get(id) {
            Some(t) => {
                let c = parse_combo(t)?;
                if c != factory {
                    check_combo(c).map_err(|e| format!("{}: {e}", c.text()))?;
                }
                c
            }
            None => factory,
        };
        if let Some((_, other)) = used.iter().find(|(u, _)| *u == c) {
            return Err(format!("{} ya lo tiene {}.", c.text(), if *other == "bar" { "«sacar la barra»".to_string() } else { format!("la herramienta {other}") }));
        }
        used.push((c, id));
    }
    if let Some(bad) = keys.keys().find(|k| !KEY_IDS.contains(&k.as_str())) {
        return Err(format!("Atajo desconocido: {bad}."));
    }
    Ok(())
}

/// Los atajos que rigen: los guardados, y los de fábrica donde no hay.
pub fn effective_keys(keys: &std::collections::BTreeMap<String, String>) -> Vec<(&'static str, Combo)> {
    KEY_IDS
        .iter()
        .filter_map(|id| {
            let c = keys.get(*id).and_then(|t| parse_combo(t).ok()).or_else(|| default_combo(id))?;
            Some((*id, c))
        })
        .collect()
}

/// Si Windows aceptó cada atajo (o lo tiene otro programa).
#[derive(serde::Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct HotkeyStatus {
    pub id: String,
    pub combo: String,
    pub ok: bool,
}

static HK_STATUS: std::sync::Mutex<Vec<HotkeyStatus>> = std::sync::Mutex::new(Vec::new());
/// Cuántas veces se pidió registrarlos de nuevo y cuántas se hicieron.
static HK_REQ: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);
static HK_DONE: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);
/// El hilo que tiene registrados los atajos (los registra y recibe sus avisos).
static HK_THREAD: std::sync::atomic::AtomicU32 = std::sync::atomic::AtomicU32::new(0);
#[cfg(windows)]
const WM_RELOAD: u32 = 0x8000 + 1; // WM_APP + 1

/// Pide registrar otra vez los atajos con lo guardado en Ajustes (al cambiarlos).
pub fn reload_hotkeys() {
    #[cfg(windows)]
    {
        use std::sync::atomic::Ordering;
        use windows_sys::Win32::UI::WindowsAndMessaging::PostThreadMessageW;
        let tid = HK_THREAD.load(Ordering::SeqCst);
        if tid != 0 {
            HK_REQ.fetch_add(1, Ordering::SeqCst);
            // SAFETY: mensaje sin datos para el hilo de los atajos.
            unsafe { PostThreadMessageW(tid, WM_RELOAD, 0, 0) };
        }
    }
}

/// Mientras Ajustes captura un atajo nuevo, los de la barra se sueltan para que Windows no se coma la combinación.
static HK_SUSPENDED: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);

/// Suspende (`on`) o reactiva los atajos de la barra. Reactivar los vuelve a registrar con lo guardado.
#[tauri::command]
pub fn bar_hotkeys_suspend(on: bool) {
    // Modo técnico: los atajos los tiene la barra aparte; se le dice que los suelte (ver `watch_hotkey_pause`).
    if crate::rocketplus::bar_out_of_process() {
        crate::rocketplus::signal_hotkey_pause(on);
    }
    set_hotkeys_suspended(on);
}

/// Suelta (`true`) o vuelve a registrar los atajos de este proceso.
pub fn set_hotkeys_suspended(on: bool) {
    use std::sync::atomic::Ordering;
    if HK_SUSPENDED.swap(on, Ordering::SeqCst) != on {
        reload_hotkeys();
    }
}

/// Cómo quedó cada atajo, para decirlo en Ajustes («Ctrl+Mayús+K ya la usa otro programa»). Espera un momento a que
/// termine un cambio recién pedido.
#[tauri::command(async)]
pub fn bar_hotkey_status() -> Vec<HotkeyStatus> {
    use std::sync::atomic::Ordering;
    for _ in 0..60 {
        if HK_DONE.load(Ordering::SeqCst) >= HK_REQ.load(Ordering::SeqCst) {
            break;
        }
        std::thread::sleep(std::time::Duration::from_millis(30));
    }
    HK_STATUS.lock().map(|s| s.clone()).unwrap_or_default()
}

/// Sacar o esconder la barra (Ctrl+Alt+T de fábrica) y abrir la herramienta de cada puesto (Ctrl+Alt+Mayús+1…9), con
/// los atajos de Ajustes. (Ctrl+Alt+número a secas no: en el teclado español es AltGr y quitaría «@», «#» y «|».)
pub fn start_hotkey(app: tauri::AppHandle) {
    #[cfg(windows)]
    std::thread::spawn(move || unsafe {
        use std::sync::atomic::Ordering;
        use windows_sys::Win32::System::Threading::GetCurrentThreadId;
        use windows_sys::Win32::UI::Input::KeyboardAndMouse::{RegisterHotKey, UnregisterHotKey, MOD_NOREPEAT};
        use windows_sys::Win32::UI::WindowsAndMessaging::{GetMessageW, PeekMessageW, MSG, PM_NOREMOVE, WM_HOTKEY, WM_USER};
        let mut msg: MSG = std::mem::zeroed();
        // La cola de mensajes del hilo existe antes de avisar de su número (si no, `PostThreadMessageW` fallaría).
        PeekMessageW(&mut msg, std::ptr::null_mut(), WM_USER, WM_USER, PM_NOREMOVE);
        HK_THREAD.store(GetCurrentThreadId(), Ordering::SeqCst);
        // Quita los que hubiera y registra los de Ajustes. En el arranque, si el de la barra lo tiene el proceso «solo el
        // cohete», lo suelta al ver abierta esta AdminOps: se reintenta un rato. Los números, el que lo tenga otro programa
        // queda sin atajo (y se apunta).
        let register_all = |first: bool| {
            // Primero se sueltan todos: si dos puestos intercambian atajos, registrar uno a uno chocaría con el viejo del otro.
            UnregisterHotKey(std::ptr::null_mut(), 5);
            for n in 21..=29 {
                UnregisterHotKey(std::ptr::null_mut(), n);
            }
            // Con la captura de un atajo en Ajustes abierta no se registra nada (Windows se comería la combinación).
            if HK_SUSPENDED.load(Ordering::SeqCst) {
                return;
            }
            let wanted = effective_keys(&crate::workflow::settings(&app).rocket_keys);
            // En modo técnico la barra va en su proceso aparte (sin elevar): los atajos son suyos (esta no tiene barra
            // que sacar). Lo que se enseña en Ajustes es lo pedido; si otro programa tiene uno, lo apunta su registro.
            if crate::rocketplus::bar_out_of_process() {
                if let Ok(mut s) = HK_STATUS.lock() {
                    *s = wanted.iter().map(|(id, c)| HotkeyStatus { id: (*id).into(), combo: c.text(), ok: true }).collect();
                }
                return;
            }
            let mut status = Vec::new();
            for (id, c) in wanted {
                let hk = if id == "bar" { 5 } else { 20 + id.parse::<i32>().unwrap_or(0) };
                let tries = if first && id == "bar" { 15 } else { 1 };
                let mut ok = false;
                for t in 0..tries {
                    if RegisterHotKey(std::ptr::null_mut(), hk, c.mods | MOD_NOREPEAT, c.vk) != 0 {
                        ok = true;
                        break;
                    }
                    if t + 1 < tries {
                        std::thread::sleep(std::time::Duration::from_secs(1));
                    }
                }
                if !ok {
                    log::warn!("No se pudo registrar {} para la barra: lo usa otro programa.", c.text());
                }
                status.push(HotkeyStatus { id: id.into(), combo: c.text(), ok });
            }
            if let Ok(mut s) = HK_STATUS.lock() {
                *s = status;
            }
        };
        let mut req = HK_REQ.load(Ordering::SeqCst);
        register_all(true);
        HK_DONE.store(req, Ordering::SeqCst);
        while GetMessageW(&mut msg, std::ptr::null_mut(), 0, 0) > 0 {
            if msg.message == WM_RELOAD {
                req = HK_REQ.load(Ordering::SeqCst);
                register_all(false);
                HK_DONE.store(req, Ordering::SeqCst);
                continue;
            }
            if msg.message != WM_HOTKEY || !crate::rocket::force_show(&app) {
                continue;
            }
            match msg.wParam {
                5 => {
                    let _ = app.emit(BAR_EVENT, ());
                }
                id @ 21..=29 => {
                    let _ = app.emit(TOOL_EVENT, (id - 21) as u32);
                }
                _ => {}
            }
        }
    });
    #[cfg(not(windows))]
    let _ = app;
}

// ---------- Documentos en la cola de impresión ----------

/// Un documento de la cola de una impresora.
#[derive(serde::Serialize, serde::Deserialize, Default, Clone, Debug)]
#[serde(rename_all = "camelCase", default)]
pub struct PrintJob {
    pub id: u32,
    pub document: String,
    pub user: String,
    /// «en cola», «con error»… (ya en español).
    pub status: String,
    /// Es de quien tiene abierto AdminOps: lo puede cancelar sin administrador.
    pub mine: bool,
}

#[derive(serde::Serialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct PrintJobs {
    pub jobs: Vec<PrintJob>,
    /// AdminOps tiene el administrador: puede cancelar también lo de otros usuarios.
    pub elevated: bool,
}

const JOBS_SCRIPT: &str = r#"
$jobs = @(Get-PrintJob -PrinterName $name -ErrorAction SilentlyContinue | Select-Object -First 30 | ForEach-Object {
  [pscustomobject]@{ id = [int]$_.Id; document = "$($_.DocumentName)"; user = "$($_.UserName)"; status = "$($_.JobStatus)"; mine = ($_.UserName -eq $env:USERNAME) }
})
ConvertTo-Json -InputObject $jobs -Compress
"#;

/// El estado de un documento, como lo da Windows («Error, Offline»), en español y en claro.
pub fn job_status_es(raw: &str) -> String {
    let mut out: Vec<&str> = Vec::new();
    for w in raw.split([',', ' ']).map(str::trim).filter(|w| !w.is_empty()) {
        let es = match w.to_ascii_lowercase().as_str() {
            "normal" => "en cola",
            "paused" => "en pausa",
            "error" => "con error",
            "deleting" => "borrándose",
            "spooling" => "preparándose",
            "printing" => "imprimiendo",
            "offline" => "impresora sin conexión",
            "paperout" => "sin papel",
            "printed" | "complete" => "impreso",
            "deleted" => "borrado",
            "blocked_devq" => "bloqueado",
            "userintervention" => "necesita atención",
            "restarted" => "reiniciado",
            "retained" => "retenido",
            _ => continue,
        };
        if !out.contains(&es) {
            out.push(es);
        }
    }
    if out.is_empty() {
        "en cola".into()
    } else {
        out.join(", ")
    }
}

fn check_printer_name(name: &str) -> Result<(), String> {
    if name.is_empty() || name.len() > 300 {
        return Err("Nombre de impresora no válido.".into());
    }
    Ok(())
}

/// Lo que hay en la cola de esa impresora (hasta 30 documentos) y si AdminOps puede cancelar los de otros usuarios.
#[tauri::command(async)]
pub fn bar_print_jobs(name: String) -> Result<PrintJobs, String> {
    check_printer_name(&name)?;
    let script = format!("{}{JOBS_SCRIPT}", crate::ps::text_var("name", &name));
    let out = crate::ps::powershell_opts(&script, crate::ps::Opts { timeout: Some(std::time::Duration::from_secs(30)), task: None })?;
    let t = out.trim();
    let mut jobs: Vec<PrintJob> = if t.is_empty() || t == "null" { Vec::new() } else { serde_json::from_str(t).map_err(|e| format!("Respuesta inesperada de Windows: {e}"))? };
    for j in &mut jobs {
        j.status = job_status_es(&j.status);
    }
    Ok(PrintJobs { jobs, elevated: crate::elevation::is_elevated() })
}

/// Cancela un documento de la cola. Los de otros usuarios necesitan administrador.
#[tauri::command(async)]
pub fn bar_cancel_print_job(name: String, id: u32, tweaks: tauri::State<'_, crate::tweaks::TweakState>) -> Result<(), String> {
    check_printer_name(&name)?;
    let script = format!("{}$id = {id}\nRemove-PrintJob -PrinterName $name -ID $id -ErrorAction Stop\n'ok'", crate::ps::text_var("name", &name));
    let result = crate::ps::powershell_opts(&script, crate::ps::Opts { timeout: Some(std::time::Duration::from_secs(30)), task: None })
        .map(|_| ())
        .map_err(|e| {
            let e = crate::ps::clean_error(&e);
            let l = e.to_lowercase();
            if l.contains("denied") || l.contains("denegado") || l.contains("0x80070005") || l.contains("permission") || l.contains("permiso") {
                "Ese documento es de otro usuario: para cancelarlo pide modo técnico.".to_string()
            } else {
                e
            }
        });
    tweaks.record(crate::tweaks::journal::Op::Run, &format!("Cancelar un documento de la cola: {name}"), &result);
    result
}

/// ¿El usuario de este proceso es administrador del equipo, aunque AdminOps no esté elevada? Se mira su token: con el
/// control de cuentas, un administrador sin elevar lleva el grupo Administradores marcado «solo para denegar», pero lo
/// lleva, también cuando lo es por un grupo del dominio. (La lista local de miembros falla con cuentas antiguas de Entra
/// y no ve los grupos del dominio.) Decide qué barra le toca: la completa o la de usuario.
#[cfg(windows)]
pub fn user_is_admin_member() -> bool {
    use windows_sys::Win32::Foundation::{CloseHandle, HANDLE};
    use windows_sys::Win32::Security::{CreateWellKnownSid, EqualSid, GetTokenInformation, TokenGroups, WinBuiltinAdministratorsSid, SECURITY_MAX_SID_SIZE, TOKEN_GROUPS, TOKEN_QUERY};
    use windows_sys::Win32::System::Threading::{GetCurrentProcess, OpenProcessToken};
    // SAFETY: token propio, abierto y cerrado aquí; los búferes viven durante las llamadas y el de los grupos va
    // alineado a 8 (u64) para leerlo como TOKEN_GROUPS.
    unsafe {
        let mut tok: HANDLE = std::ptr::null_mut();
        if OpenProcessToken(GetCurrentProcess(), TOKEN_QUERY, &mut tok) == 0 {
            return crate::elevation::is_elevated();
        }
        let mut admin = [0u8; SECURITY_MAX_SID_SIZE as usize];
        let mut size = admin.len() as u32;
        let sid_ok = CreateWellKnownSid(WinBuiltinAdministratorsSid, std::ptr::null_mut(), admin.as_mut_ptr().cast(), &mut size) != 0;
        let mut need = 0u32;
        GetTokenInformation(tok, TokenGroups, std::ptr::null_mut(), 0, &mut need);
        let mut buf = vec![0u64; (need as usize).div_ceil(8).max(1)];
        let got = sid_ok && need > 0 && GetTokenInformation(tok, TokenGroups, buf.as_mut_ptr().cast(), need, &mut need) != 0;
        CloseHandle(tok);
        if !got {
            return crate::elevation::is_elevated();
        }
        let groups = &*(buf.as_ptr() as *const TOKEN_GROUPS);
        let list = std::slice::from_raw_parts(groups.Groups.as_ptr(), groups.GroupCount as usize);
        list.iter().any(|g| EqualSid(g.Sid, admin.as_mut_ptr().cast()) != 0)
    }
}

#[cfg(not(windows))]
pub fn user_is_admin_member() -> bool {
    false
}

/// Lo que siempre se pregunta en un ticket y no estaba en «Datos del equipo».
#[derive(serde::Serialize, serde::Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct TicketExtras {
    pub printer: String,
    /// «Microsoft Defender · al día» / «… · sin actualizar» / «… · apagado».
    pub antivirus: String,
    /// Fecha (dd/mm/aaaa) de la última actualización de Windows instalada.
    pub last_update: String,
}

const TICKET_SCRIPT: &str = r#"
$p = (Get-CimInstance Win32_Printer -Filter 'Default=TRUE' -ErrorAction SilentlyContinue | Select-Object -First 1).Name
$av = ''
$all = @(Get-CimInstance -Namespace root/SecurityCenter2 -ClassName AntiVirusProduct -ErrorAction SilentlyContinue | ForEach-Object {
  $s = '{0:X6}' -f [int]$_.productState
  [pscustomobject]@{ name = $_.displayName; on = ($s.Substring(2, 2) -in '10', '11'); fresh = ($s.Substring(4, 2) -eq '00'); defender = ($_.displayName -match 'Defender') }
})
# El que está encendido; con dos encendidos (raro), el que no es Defender (con otro antivirus, Defender queda pasivo).
$a = $all | Sort-Object @{ Expression = { $_.on }; Descending = $true }, @{ Expression = { $_.defender } } | Select-Object -First 1
if ($a) { $av = "$($a.name) · $(if (-not $a.on) { 'apagado' } elseif ($a.fresh) { 'al día' } else { 'sin actualizar' })" }
$h = Get-HotFix -ErrorAction SilentlyContinue | Where-Object { $_.InstalledOn } | Sort-Object InstalledOn -Descending | Select-Object -First 1
$u = if ($h) { $h.InstalledOn.ToString('dd/MM/yyyy') } else { '' }
ConvertTo-Json -Compress @{ printer = "$p"; antivirus = $av; lastUpdate = $u }
"#;

/// Los avisos en los iconos de la barra (V5): la impresora predeterminada con problemas y si no hay internet.
#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BarAlerts {
    /// Qué le pasa a la impresora predeterminada (sin conexión, un error, documentos atascados).
    pub printer: Option<String>,
    /// Sin salida a internet (no responde ninguna de las direcciones de prueba en 2 s).
    pub offline: bool,
}

/// Lo pregunta la barra cada minuto mientras está despierta: el spooler (milisegundos) y una conexión de prueba.
#[tauri::command(async)]
pub fn bar_alerts() -> BarAlerts {
    BarAlerts { printer: crate::printers::default_alert(), offline: windows_says_no_internet() && !crate::context::probe().online }
}

/// «C:\Users\ana\Desktop\x.pdf» → «Carpeta personal\Desktop\x.pdf» (lo mismo que `friendlyPath` en la interfaz).
fn friendly_path(p: &str) -> String {
    let b = p.as_bytes();
    let users = b.len() > 9 && b[1] == b':' && p.is_char_boundary(9) && p[2..9].eq_ignore_ascii_case(r"\users\");
    if !users {
        return p.to_string();
    }
    match p[9..].find('\\') {
        Some(i) => format!("Carpeta personal{}", &p[9 + i..]),
        None => "Carpeta personal".to_string(),
    }
}

/// ¿Windows cree que no hay internet (lo mismo que enseña su icono de red)? Con proxy o cortafuegos de empresa la prueba
/// directa falla aunque haya internet: el aviso rojo solo sale si los dos lo dicen. Sin respuesta de Windows: «no lo sé»
/// (`false`: sin punto rojo).
fn windows_says_no_internet() -> bool {
    #[cfg(windows)]
    {
        use windows_sys::Win32::Networking::WinSock::{NetworkConnectivityLevelHintLocalAccess, NetworkConnectivityLevelHintNone, NL_NETWORK_CONNECTIVITY_HINT};
        use windows_sys::Win32::System::LibraryLoader::{GetProcAddress, LoadLibraryExW, LOAD_LIBRARY_SEARCH_SYSTEM32};
        // Se busca al llamarla, no al arrancar: solo existe desde Windows 10 2004, y en un 1809 (LTSC) importarla
        // impediría abrir AdminOps. Sin ella, «no lo sé».
        type Hint = unsafe extern "system" fn(*mut NL_NETWORK_CONNECTIVITY_HINT) -> u32;
        let dll: Vec<u16> = "iphlpapi.dll".encode_utf16().chain(Some(0)).collect();
        // SAFETY: DLL del sistema (solo de System32) que no se descarga; la firma es la de la documentación de
        // GetNetworkConnectivityHint; la estructura es sencilla (enteros y booleanos), a cero y viva durante la llamada.
        unsafe {
            let module = LoadLibraryExW(dll.as_ptr(), std::ptr::null_mut(), LOAD_LIBRARY_SEARCH_SYSTEM32);
            if module.is_null() {
                return false;
            }
            let Some(f) = GetProcAddress(module, c"GetNetworkConnectivityHint".as_ptr().cast()) else {
                return false;
            };
            let f: Hint = std::mem::transmute(f);
            let mut hint: NL_NETWORK_CONNECTIVITY_HINT = std::mem::zeroed();
            if f(&mut hint) != 0 {
                return false;
            }
            let level = hint.ConnectivityLevel;
            level == NetworkConnectivityLevelHintNone || level == NetworkConnectivityLevelHintLocalAccess
        }
    }
    #[cfg(not(windows))]
    false
}

/// Impresora predeterminada, antivirus y última actualización, para «Datos del equipo» y «Para el ticket».
#[tauri::command(async)]
pub fn bar_ticket_extras() -> TicketExtras {
    crate::ps::powershell(TICKET_SCRIPT).ok().and_then(|o| serde_json::from_str(o.trim()).ok()).unwrap_or_default()
}

/// La barra de los usuarios de este equipo (los que no son administradores), elegida por el técnico en Ajustes. Vive
/// en ProgramData, la misma para todos los usuarios del equipo (cada uno tiene su %APPDATA%).
fn user_tools_file() -> Option<std::path::PathBuf> {
    std::env::var_os("ProgramData").map(|p| std::path::PathBuf::from(p).join("AdminOps").join("barra-usuarios.json"))
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BarProfile {
    /// El usuario es administrador del equipo (aunque AdminOps no esté elevada): barra completa.
    pub admin: bool,
    /// La barra de los usuarios elegida por el técnico, si la hay.
    pub user_tools: Option<Vec<String>>,
}

/// Qué barra le toca a quien la abre.
#[tauri::command(async)]
pub fn bar_profile() -> BarProfile {
    let user_tools = user_tools_file()
        .and_then(|f| std::fs::read(f).ok())
        .and_then(|b| serde_json::from_slice::<Vec<String>>(&b).ok())
        .filter(|t| !t.is_empty() && valid_tools(t));
    BarProfile { admin: user_is_admin_member(), user_tools }
}

/// Ajustes → «La barra de los usuarios de este equipo». `None` vuelve a la de fábrica.
#[tauri::command(async)]
pub fn bar_set_user_tools(tools: Option<Vec<String>>) -> Result<(), String> {
    // Es la de todos los usuarios del equipo: la decide el técnico.
    if !crate::elevation::is_elevated() {
        return Err("Hace falta modo técnico (administrador) para esto.".into());
    }
    let f = user_tools_file().ok_or("No se encuentra la carpeta de datos de programas (ProgramData).")?;
    match tools {
        Some(t) if !t.is_empty() => {
            if !valid_tools(&t) {
                return Err("Lista de herramientas no válida.".into());
            }
            crate::paths::write_json(&f, &t).map_err(|e| format!("No se pudo guardar la barra de los usuarios: {e}"))
        }
        _ => match std::fs::remove_file(&f) {
            Err(e) if e.kind() != std::io::ErrorKind::NotFound => Err(e.to_string()),
            _ => Ok(()),
        },
    }
}

#[cfg(test)]
mod tests {
    #[test]
    fn rutas_sin_el_usuario() {
        use super::friendly_path as f;
        assert_eq!(f(r"C:\Users\ana\Desktop\x.pdf"), r"Carpeta personal\Desktop\x.pdf");
        assert_eq!(f(r"c:\USERS\ana"), "Carpeta personal");
        assert_eq!(f(r"D:\Datos\x.pdf"), r"D:\Datos\x.pdf");
        assert_eq!(f(r"\\servidor\users\ana\x"), r"\\servidor\users\ana\x");
        assert_eq!(f("C:ñ"), "C:ñ");
    }

    #[test]
    fn nombre_en_el_escritorio() {
        let n = super::desktop_name(1_764_239_000);
        assert!(n.starts_with("Grabación ") && n.ends_with(".mp4") && !n.contains(':'), "{n}");
    }

    #[test]
    fn red_para_el_ticket() {
        let wifi = "    Nombre                 : Wi-Fi\n    Estado                 : conectado\n    SSID                   : Oficina-5G\n    Señal                  : 68%\n";
        assert_eq!(super::network_line(wifi), "Wi-Fi «Oficina-5G» · señal 68%");
        assert_eq!(super::network_line(""), "Cable (o sin Wi-Fi)");
    }

    #[test]
    fn atajos_se_leen_y_se_escriben() {
        let c = super::parse_combo("ctrl+shift+k").unwrap();
        assert_eq!(c.text(), "Ctrl+Mayús+K");
        assert_eq!(super::parse_combo("Alt + Mayus + F9").unwrap().text(), "Alt+Mayús+F9");
        assert_eq!(super::default_combo("bar").unwrap().text(), "Ctrl+Alt+T");
        assert_eq!(super::default_combo("3").unwrap().text(), "Ctrl+Alt+Mayús+3");
        assert!(super::parse_combo("Ctrl+Alt").is_err());
        assert!(super::parse_combo("Ctrl+K+L").is_err());
        assert!(super::parse_combo("Ctrl+Ñ").is_err());
    }

    #[test]
    fn nunca_ctrl_alt_con_letra_sin_mayus() {
        for t in ["Ctrl+Alt+G", "Ctrl+Alt+5", "alt+ctrl+q"] {
            let e = super::check_combo(super::parse_combo(t).unwrap()).unwrap_err();
            assert!(e.contains("AltGr"), "{t}: {e}");
        }
        assert!(super::check_combo(super::parse_combo("Ctrl+Alt+Mayús+G").unwrap()).is_ok());
        assert!(super::check_combo(super::parse_combo("Ctrl+Mayús+K").unwrap()).is_ok());
        assert!(super::check_combo(super::parse_combo("Ctrl+Alt+F5").unwrap()).is_ok());
        // Una letra con un solo modificador pisaría Ctrl+C…, y Mayús solo escribe texto.
        assert!(super::check_combo(super::parse_combo("Ctrl+C").unwrap()).is_err());
        assert!(super::check_combo(super::parse_combo("Mayús+K").unwrap()).is_err());
        assert!(super::check_combo(super::parse_combo("Alt+F4").unwrap()).is_err());
    }

    #[test]
    fn atajos_guardados() {
        let mut m = std::collections::BTreeMap::new();
        assert!(super::check_keys(&m).is_ok());
        // Los de fábrica se pueden dejar escritos aunque Ctrl+Alt+T sea «Ctrl+Alt+letra».
        m.insert("bar".into(), "Ctrl+Alt+T".into());
        assert!(super::check_keys(&m).is_ok());
        m.insert("bar".into(), "Ctrl+Mayús+K".into());
        assert!(super::check_keys(&m).is_ok());
        assert_eq!(super::effective_keys(&m)[0].1.text(), "Ctrl+Mayús+K");
        assert_eq!(super::effective_keys(&m).len(), 10);
        // Repetido con la herramienta 2 (de fábrica).
        m.insert("1".into(), "Ctrl+Alt+Mayús+2".into());
        assert!(super::check_keys(&m).unwrap_err().contains("ya lo tiene"));
        m.clear();
        m.insert("bar".into(), "Ctrl+Alt+G".into());
        assert!(super::check_keys(&m).is_err());
        m.clear();
        m.insert("10".into(), "Ctrl+Mayús+K".into());
        assert!(super::check_keys(&m).is_err());
    }

    #[test]
    fn estado_de_un_documento() {
        assert_eq!(super::job_status_es("Normal"), "en cola");
        assert_eq!(super::job_status_es("Error, Offline"), "con error, impresora sin conexión");
        assert_eq!(super::job_status_es("Paused"), "en pausa");
        assert_eq!(super::job_status_es(""), "en cola");
    }

    #[test]
    fn el_script_de_la_cola_es_valido() {
        let s = format!("{}{}", crate::ps::text_var("name", "HP LaserJet"), super::JOBS_SCRIPT);
        assert_eq!(crate::ps::parse_errors(&s), "");
    }

    #[test]
    fn herramientas_validas() {
        assert!(super::valid_tools(&["rec".into(), "app".into()]));
        assert!(!super::valid_tools(&["rec".into(), "rec".into()]));
        assert!(!super::valid_tools(&["borrar".into()]));
        assert!(super::valid_tools(&[]));
    }
}
