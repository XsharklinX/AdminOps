//! El lado del técnico: llegar a cada equipo enlazado esté donde esté, decir por qué no responde, el tablero con
//! todos de un vistazo y el historial de lo hecho en cada uno.

use super::*;
use std::collections::HashMap;

// ---------- Llegar al equipo ----------

/// Su MAC, si contesta en la red local (aunque su cortafuegos no deje pasar nada más).
fn mac_of(ip: Ipv4Addr) -> Option<String> {
    use windows_sys::Win32::NetworkManagement::IpHelper::SendARP;
    let mut mac = [0u8; 8];
    let mut len = 6u32;
    // SAFETY: `mac` tiene sitio de sobra para los 6 bytes que se piden en `len`.
    let rc = unsafe { SendARP(u32::from_ne_bytes(ip.octets()), 0, mac.as_mut_ptr().cast(), &mut len) };
    (rc == 0 && len >= 6 && mac[..6].iter().any(|b| *b != 0)).then(|| mac[..6].iter().map(|b| format!("{b:02X}")).collect::<Vec<_>>().join(":"))
}

/// Por qué no se llega, en una frase que dice qué hacer.
pub(super) fn why(state: &str) -> &'static str {
    match state {
        "off" => "Está apagado o fuera de esta red.",
        "moved" => "En su dirección de siempre ahora contesta otro equipo, y este no aparece en la red: está apagado o conectado a otra. Si allí activaron «Que lo atienda el equipo, siempre», el enlace de antes ya no vale: quítalo y enlázalo de nuevo.",
        "blocked" => "Está encendido, pero su cortafuegos no deja entrar el enlace. Lo normal es que su red esté marcada como «Pública», o que nadie haya activado allí «Este equipo se puede administrar desde otro AdminOps» (Acceso remoto, con AdminOps como administrador).",
        "closed" => "Está encendido, pero allí no hay ningún AdminOps atendiendo: está cerrado (ni la app ni la barra), o falta activar «Este equipo se puede administrar desde otro AdminOps» en Acceso remoto.",
        "unlinked" => "Ese equipo ya no reconoce este enlace: lo quitaron allí, o lo enlazó otra persona con su sesión. Quita el enlace aquí y vuelve a enlazarlo.",
        "gone" => NOT_LINKED,
        _ => NO_ANSWER,
    }
}

/// Abre conversación con el equipo en esa dirección, o dice qué pasa allí.
fn open_at(ip: Ipv4Addr, port: u16, my_id: &str, link: &Link, key: [u8; 32]) -> Result<Session, &'static str> {
    let addr = SocketAddr::from((ip, port));
    match TcpStream::connect_timeout(&addr, Duration::from_secs(3)) {
        Ok(s) => {
            // El saludo lo contesta cualquier equipo que tenga a este técnico enlazado: antes de darlo por bueno hay que
            // saber que es ESTE (el router pudo dar su dirección a otro de los que administra).
            let there = who(addr, Duration::from_secs(2));
            if there.as_ref().is_some_and(|(id, _)| *id != link.id) {
                return Err("moved");
            }
            Session::over(s, my_id, key).map_err(|_| match there {
                // Es él, pero no nos conoce.
                Some(_) => "unlinked",
                None => "closed",
            })
        }
        Err(e) => Err(match mac_of(ip) {
            None => "off",
            Some(mac) if !link.mac.is_empty() && mac != link.mac => "moved",
            Some(_) if e.kind() == std::io::ErrorKind::ConnectionRefused => "closed",
            Some(_) => "blocked",
        }),
    }
}

/// La dirección de este equipo en la red por la que se llega a `ip`.
fn own_ip_towards(ip: Ipv4Addr) -> Option<Ipv4Addr> {
    let s = std::net::UdpSocket::bind((Ipv4Addr::UNSPECIFIED, 0)).ok()?;
    s.connect((ip, 9)).ok()?;
    match s.local_addr().ok()?.ip() {
        IpAddr::V4(v4) if !v4.is_unspecified() => Some(v4),
        _ => None,
    }
}

/// Todas las direcciones de las redes (de 254 equipos) de `near`, sin repetir y sin las propias `near`.
fn around(near: &[Ipv4Addr]) -> Vec<Ipv4Addr> {
    let mut nets: Vec<[u8; 3]> = Vec::new();
    for ip in near {
        let o = ip.octets();
        if !nets.contains(&[o[0], o[1], o[2]]) {
            nets.push([o[0], o[1], o[2]]);
        }
    }
    nets.iter().flat_map(|n| (1..=254u8).map(move |h| Ipv4Addr::new(n[0], n[1], n[2], h))).collect()
}

/// Busca entre `ips` al equipo con ese identificador: pregunta a todos a la vez quién son.
pub(super) fn find_by_id(id: &str, ips: &[Ipv4Addr], port: u16) -> Option<Ipv4Addr> {
    let found: Mutex<Option<Ipv4Addr>> = Mutex::new(None);
    let next = AtomicUsize::new(0);
    std::thread::scope(|scope| {
        for _ in 0..ips.len().min(48) {
            scope.spawn(|| {
                while let Some(ip) = ips.get(next.fetch_add(1, Ordering::SeqCst)) {
                if found.lock().unwrap_or_else(|e| e.into_inner()).is_some() {
                    break;
                }
                if who(SocketAddr::from((*ip, port)), Duration::from_millis(400)).is_some_and(|(got, _)| got == id) {
                    *found.lock().unwrap_or_else(|e| e.into_inner()) = Some(*ip);
                    break;
                }
                }
            });
        }
    });
    found.into_inner().unwrap_or_else(|e| e.into_inner())
}

static SWEPT: Mutex<Vec<(String, Instant)>> = Mutex::new(Vec::new());

/// Recorrer la red cuesta: por equipo, como mucho cada tres minutos, salvo que lo pida la persona.
fn may_sweep(id: &str, force: bool) -> bool {
    let mut swept = SWEPT.lock().unwrap_or_else(|e| e.into_inner());
    swept.retain(|(_, at)| at.elapsed() < Duration::from_secs(180));
    if !force && swept.iter().any(|(i, _)| i == id) {
        return false;
    }
    swept.retain(|(i, _)| i != id);
    swept.push((id.to_string(), Instant::now()));
    true
}

/// Llega al equipo enlazado: en la dirección que se sabe y, si allí ya no está, buscándolo por su identificador en la
/// red (el router les cambia la dirección). Devuelve la conversación abierta y dónde está, o qué pasa.
pub(super) fn reach(app: &tauri::AppHandle, id: &str, hint: &str, force: bool) -> Result<(Session, Ipv4Addr), &'static str> {
    let v = vault(app);
    let (link, key) = v.find(id, MANAGED).ok_or("gone")?;
    let my_id = v.own_id().map_err(|_| "gone")?;
    let mut tried: Vec<Ipv4Addr> = Vec::new();
    let mut first: Option<&'static str> = None;
    for raw in [hint, link.last_ip.as_str()] {
        let Ok(ip) = raw.trim().parse::<Ipv4Addr>() else { continue };
        if !private_ip(IpAddr::V4(ip)) || tried.contains(&ip) {
            continue;
        }
        tried.push(ip);
        match open_at(ip, PORT, &my_id, &link, key) {
            Ok(s) => {
                arrived(&v, &link, ip);
                return Ok((s, ip));
            }
            Err(e) => {
                first.get_or_insert(e);
            }
        }
    }
    let state = first.unwrap_or("off");
    // Está ahí y no nos conoce: no hay nada que buscar.
    if state != "unlinked" && may_sweep(id, force) {
        let mut near = tried.clone();
        near.extend(tried.iter().filter_map(|ip| own_ip_towards(*ip)));
        let ips: Vec<Ipv4Addr> = around(&near).into_iter().filter(|ip| !tried.contains(ip)).collect();
        if let Some(ip) = find_by_id(id, &ips, PORT) {
            if let Ok(s) = open_at(ip, PORT, &my_id, &link, key) {
                log::info!("Enlace: «{}» estaba en otra dirección de la red; reencontrado", link.name);
                arrived(&v, &link, ip);
                return Ok((s, ip));
            }
        }
    }
    Err(state)
}

/// El equipo demostró tener la clave en esa dirección: se recuerda dónde está, cuándo y su MAC (para encenderlo).
fn arrived(v: &Vault, link: &Link, ip: Ipv4Addr) {
    let mac = if link.mac.is_empty() || link.last_ip != ip.to_string() { mac_of(ip) } else { None };
    v.mark(&link.id, MANAGED, &ip.to_string(), mac.as_deref());
}

// ---------- El historial de cada equipo ----------

#[derive(Serialize, Deserialize, Clone, Default, Debug)]
#[serde(rename_all = "camelCase", default)]
pub struct Entry {
    when: u64,
    what: String,
    ok: bool,
    detail: String,
}

#[derive(Serialize, Deserialize, Default)]
#[serde(default)]
struct Desk {
    history: HashMap<String, Vec<Entry>>,
    /// Equipos de los que se quiere saber cuándo vuelven.
    watch: Vec<String>,
}

const HISTORY_MAX: usize = 200;
static DESK: Mutex<()> = Mutex::new(());

fn desk_file(app: &tauri::AppHandle) -> PathBuf {
    crate::paths::machine_data_dir(app).join("enlace-tecnico.json")
}

fn desk_read(app: &tauri::AppHandle) -> Desk {
    crate::paths::read_json(&desk_file(app))
}

fn desk_edit<R>(app: &tauri::AppHandle, f: impl FnOnce(&mut Desk) -> R) -> R {
    let _guard = DESK.lock().unwrap_or_else(|e| e.into_inner());
    let mut desk = desk_read(app);
    let r = f(&mut desk);
    let _ = crate::paths::write_json(&desk_file(app), &desk);
    r
}

/// Lo que se apunta de una orden que salió bien.
fn outcome(action: &Value, data: &Value) -> String {
    match text(action, "do") {
        "clean" => format!("Liberó {}", desk::size(data.get("freed").and_then(Value::as_u64).unwrap_or(0))),
        "install" => text(data, "message").chars().take(200).collect(),
        "tweak" => text(data, "message").chars().take(200).collect(),
        "review" => {
            let count = |sev: &str| data.get("findings").and_then(Value::as_array).map_or(0, |f| f.iter().filter(|x| text(x, "severity") == sev).count());
            match (count("bad"), count("warn")) {
                (0, 0) => "Sin nada que atender".into(),
                (b, w) => format!("{b} {} y {w} {}", if b == 1 { "problema" } else { "problemas" }, if w == 1 { "aviso" } else { "avisos" }),
            }
        }
        "restart" => format!("En {} min", data.get("minutes").and_then(Value::as_u64).unwrap_or(5)),
        _ => String::new(),
    }
}

/// Apunta en el historial de ese equipo lo que se le pidió y cómo acabó.
pub(super) fn note(app: &tauri::AppHandle, id: &str, what: &str, action: &Value, r: &Result<Value, String>) {
    let mut what: String = what.to_string();
    if let Some(first) = what.get(..1) {
        what = format!("{}{}", first.to_uppercase(), &what[1..]);
    }
    let entry = Entry { when: now_ms(), what, ok: r.is_ok(), detail: match r { Ok(data) => outcome(action, data), Err(e) => e.chars().take(200).collect() } };
    desk_edit(app, |d| {
        let list = d.history.entry(id.to_string()).or_default();
        list.push(entry);
        let extra = list.len().saturating_sub(HISTORY_MAX);
        list.drain(..extra);
    });
}

/// Lo hecho en ese equipo por el enlace, lo último primero.
#[tauri::command]
pub fn link_history(app: tauri::AppHandle, id: String) -> Vec<Entry> {
    let mut list = desk_read(&app).history.remove(&id).unwrap_or_default();
    list.reverse();
    list
}

/// «Avisarme cuando vuelva».
#[tauri::command]
pub fn link_watch(app: tauri::AppHandle, id: String, on: bool) {
    desk_edit(&app, |d| {
        d.watch.retain(|w| w != &id);
        if on && valid_id(&id) {
            d.watch.push(id.clone());
        }
    });
    let mut board = BOARD.lock().unwrap_or_else(|e| e.into_inner());
    if let Some(row) = board.iter_mut().find(|r| r.id == id) {
        row.watched = on;
    }
}

/// Enciende por la red un equipo enlazado que está apagado (si tiene activado «Wake-on-LAN»).
#[tauri::command(async)]
pub fn link_wake(app: tauri::AppHandle, id: String) -> Result<(), String> {
    let mac = vault(&app).links().into_iter().find(|l| l.id == id && l.role == MANAGED).map(|l| l.mac).filter(|m| !m.is_empty()).ok_or("De ese equipo aún no se conoce la dirección física: tiene que haber contestado alguna vez por el enlace.")?;
    crate::office::wake_on_lan(mac)
}

// ---------- El tablero ----------

/// Un equipo enlazado, como está ahora.
#[derive(Serialize, Clone, Default, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Row {
    id: String,
    name: String,
    ip: String,
    /// ok, o por qué no responde: off · moved · blocked · closed · unlinked · error.
    state: String,
    why: String,
    /// Lo que cuenta de sí mismo (ver desk::status).
    status: Option<Value>,
    /// Última vez que contestó (ms).
    seen: u64,
    can_wake: bool,
    watched: bool,
    checked: u64,
    /// Lo último que se le hizo.
    last: Option<Entry>,
}

static BOARD: Mutex<Vec<Row>> = Mutex::new(Vec::new());
static BUSY: AtomicBool = AtomicBool::new(false);
/// Peticiones de ayuda de las que ya se avisó.
static TOLD: Mutex<Vec<String>> = Mutex::new(Vec::new());

fn row_of(app: &tauri::AppHandle, link: &Link, force: bool) -> Row {
    let mut row = Row { id: link.id.clone(), name: link.name.clone(), ip: link.last_ip.clone(), seen: link.seen, can_wake: !link.mac.is_empty(), checked: now_ms(), ..Default::default() };
    match reach(app, &link.id, &link.last_ip, force) {
        Ok((mut s, ip)) => {
            row.ip = ip.to_string();
            row.seen = now_ms();
            row.can_wake = true;
            match s.call(&json!({ "do": "status" }), Duration::from_secs(25)) {
                Ok(status) => {
                    row.state = "ok".into();
                    row.status = Some(status);
                }
                Err(e) => {
                    row.state = "error".into();
                    row.why = e;
                }
            }
        }
        Err(state) => {
            row.state = state.into();
            row.why = why(state).into();
        }
    }
    row
}

fn notify(app: &tauri::AppHandle, title: &str, body: &str, id: &str) {
    let (a, id) = (app.clone(), id.to_string());
    let shown = crate::toast::show(app, title, body, &[], move |_| {
        if let Some(w) = a.get_webview_window("main") {
            let _ = w.show();
            let _ = w.unminimize();
            let _ = w.set_focus();
        }
        let _ = a.emit("link://open", &id);
    });
    if !shown {
        use tauri_plugin_notification::NotificationExt;
        let _ = app.notification().builder().title(title).body(body).show();
    }
}

/// Pregunta a todos los equipos enlazados cómo están. `force`: también busca por la red a los que no aparecen.
pub(super) fn refresh(app: &tauri::AppHandle, force: bool) -> Vec<Row> {
    let current = || BOARD.lock().unwrap_or_else(|e| e.into_inner()).clone();
    if BUSY.swap(true, Ordering::SeqCst) {
        // Lo pidió alguien con un botón y coincide con el sondeo del minuto: se espera a que acabe y se pregunta de
        // verdad, en vez de devolver lo de antes como si fuera nuevo.
        let until = Instant::now() + Duration::from_secs(40);
        loop {
            if !force || Instant::now() > until {
                return current();
            }
            std::thread::sleep(Duration::from_millis(250));
            if !BUSY.swap(true, Ordering::SeqCst) {
                break;
            }
        }
    }
    // Se suelta pase lo que pase: un pánico a medias no deja el tablero congelado.
    let _busy = Busy(&BUSY);
    let links: Vec<Link> = vault(app).links().into_iter().filter(|l| l.role == MANAGED).collect();
    let mut rows: Vec<Row> = Vec::with_capacity(links.len());
    for group in links.chunks(6) {
        rows.extend(std::thread::scope(|scope| {
            let jobs: Vec<_> = group.iter().map(|l| scope.spawn(move || row_of(app, l, force))).collect();
            jobs.into_iter().filter_map(|j| j.join().ok()).collect::<Vec<_>>()
        }));
    }
    let desk = desk_read(app);
    let before = current();
    for row in &mut rows {
        row.watched = desk.watch.contains(&row.id);
        row.last = desk.history.get(&row.id).and_then(|h| h.last().cloned());
        // Recién abierto AdminOps no hay «antes»: si se pidió aviso es porque no estaba.
        let was_away = before.iter().find(|b| b.id == row.id).is_none_or(|b| b.state != "ok");
        if row.state == "ok" && row.watched && was_away {
            notify(app, "Ya está en la red", &format!("«{}» ha vuelto a contestar por el enlace.", row.name), &row.id);
            row.watched = false;
            let id = row.id.clone();
            desk_edit(app, |d| d.watch.retain(|w| w != &id));
        }
        if let Some(help) = row.status.as_ref().and_then(|s| s.get("help")).filter(|h| !h.is_null()) {
            let key = format!("{}:{}", row.id, text(help, "id"));
            let mut told = TOLD.lock().unwrap_or_else(|e| e.into_inner());
            if !told.contains(&key) {
                told.push(key);
                let extra = told.len().saturating_sub(200);
                told.drain(..extra);
                notify(app, &format!("{} pide ayuda", row.name), &format!("{}: «{}»", text(help, "user"), text(help, "text")), &row.id);
            }
        }
    }
    *BOARD.lock().unwrap_or_else(|e| e.into_inner()) = rows.clone();
    let _ = app.emit("link://board", &rows);
    rows
}

/// Mientras AdminOps está abierto, pregunta cada minuto a los equipos enlazados (si hay alguno).
pub(super) fn start(app: tauri::AppHandle) {
    std::thread::spawn(move || {
        std::thread::sleep(Duration::from_secs(6));
        loop {
            if vault(&app).links().iter().any(|l| l.role == MANAGED) {
                refresh(&app, false);
            } else if !BOARD.lock().unwrap_or_else(|e| e.into_inner()).is_empty() {
                BOARD.lock().unwrap_or_else(|e| e.into_inner()).clear();
                let _ = app.emit("link://board", Vec::<Row>::new());
            }
            std::thread::sleep(Duration::from_secs(60));
        }
    });
}

/// El tablero de equipos enlazados. `refresh`: vuelve a preguntarles ahora (y busca a los que cambiaron de dirección).
#[tauri::command(async)]
pub fn link_board(app: tauri::AppHandle, refresh: bool) -> Vec<Row> {
    if refresh {
        return self::refresh(&app, true);
    }
    let rows = BOARD.lock().unwrap_or_else(|e| e.into_inner()).clone();
    // Recién enlazado (o recién quitado) un equipo, lo guardado ya no vale: se pregunta ahora.
    let mut linked: Vec<String> = vault(&app).links().into_iter().filter(|l| l.role == MANAGED).map(|l| l.id).collect();
    let mut shown: Vec<String> = rows.iter().map(|r| r.id.clone()).collect();
    linked.sort();
    shown.sort();
    if linked == shown {
        rows
    } else {
        self::refresh(&app, false)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn las_redes_de_alrededor_sin_repetir() {
        let ips = around(&[Ipv4Addr::new(192, 168, 1, 44), Ipv4Addr::new(192, 168, 1, 7), Ipv4Addr::new(10, 0, 0, 3)]);
        assert_eq!(ips.len(), 508);
        assert_eq!(ips[0], Ipv4Addr::new(192, 168, 1, 1));
        assert_eq!(ips[253], Ipv4Addr::new(192, 168, 1, 254));
        assert_eq!(ips[254], Ipv4Addr::new(10, 0, 0, 1));
    }

    #[test]
    fn cada_motivo_dice_que_hacer() {
        for s in ["off", "moved", "blocked", "closed", "unlinked", "gone", "otro"] {
            assert!(why(s).len() > 20, "{s}");
        }
        assert!(why("blocked").contains("Pública"));
        assert!(why("unlinked").contains("vuelve a enlazarlo"));
    }

    #[test]
    fn lo_apuntado_de_cada_orden() {
        assert_eq!(outcome(&json!({ "do": "clean" }), &json!({ "freed": 1_503_238_553u64 })), "Liberó 1,4 GB");
        assert_eq!(outcome(&json!({ "do": "review" }), &json!({ "findings": [{ "severity": "bad" }, { "severity": "warn" }, { "severity": "warn" }, { "severity": "info" }] })), "1 problema y 2 avisos");
        assert_eq!(outcome(&json!({ "do": "review" }), &json!({ "findings": [] })), "Sin nada que atender");
        assert_eq!(outcome(&json!({ "do": "notice" }), &Value::Null), "");
    }

    #[test]
    fn recorrer_la_red_tiene_pausa_salvo_que_se_pida() {
        assert!(may_sweep("aaaa", false));
        assert!(!may_sweep("aaaa", false));
        assert!(may_sweep("aaaa", true));
        assert!(may_sweep("bbbb", false));
    }
}
