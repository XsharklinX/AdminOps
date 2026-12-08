//! Enlace entre AdminOps: el técnico administra otro equipo de su misma red que también tiene AdminOps.
//!
//! - **Enlazar** se hace una vez por equipo y lo acepta una persona delante del otro equipo: los dos enseñan el mismo
//!   código de seis cifras (sale de las claves que se acaban de cruzar, así que quien se meta en medio enseña otro).
//! - **Después**, cada orden va cifrada con la clave que quedó del enlace, con un número de un solo uso que pone el
//!   equipo administrado y un contador: una orden copiada de la red no vale una segunda vez.
//! - **Lo que se puede pedir es una lista cerrada** (limpiar, instalar del catálogo, unos ajustes concretos, avisar,
//!   reiniciar con aviso, dejar un archivo en el Escritorio). No hay «ejecuta esto».
//! - Solo entre direcciones privadas, y solo si en el equipo administrado un técnico lo activó (con administrador:
//!   abre el puerto en el cortafuegos para la red local).
//!
//! Lo hace el AdminOps (o la barra) que esté abierto en el otro equipo, con los permisos de esa persona: lo que allí
//! pida administrador contesta que lo necesita.

use aes_gcm::aead::rand_core::RngCore;
use aes_gcm::aead::OsRng;
use base64::Engine;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::io::{Read, Write};
use std::net::{IpAddr, Ipv4Addr, SocketAddr, TcpListener, TcpStream};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::{mpsc, Arc, Mutex};
use std::time::{Duration, Instant};
use tauri::{Emitter, Manager};
use x25519_dalek::{EphemeralSecret, PublicKey, StaticSecret};

pub mod board;
pub mod desk;
pub mod service;

pub const PORT: u16 = 47815;
const MAX_FRAME: usize = 1 << 20;
const CHUNK: usize = 256 * 1024;
const MAX_FILE: u64 = 200 * 1024 * 1024;
const MAX_CONNS: usize = 8;
/// Lo que se espera a que la persona del otro equipo conteste.
const PAIR_WAIT: Duration = Duration::from_secs(120);
const IDLE: Duration = Duration::from_secs(120);
const PROOF: &[u8] = b"adminops-enlace";

/// En el equipo administrado: el otro es quien manda.
const CONTROLLER: &str = "controller";
/// En el equipo del técnico: el otro es el administrado.
const MANAGED: &str = "managed";

const LOST: &str = "Se cortó la conexión con el otro equipo.";
const STALE: &str = "Ese equipo no reconoce este enlace: lo quitaron allí, hay otra persona con la sesión abierta o esa dirección ya es de otro equipo. Si es el equipo correcto, quita el enlace y vuelve a enlazarlo.";
/// Lo que se espera a cada mensaje antes de que el otro demuestre quién es.
const HANDSHAKE: Duration = Duration::from_secs(20);
/// Cada cuánto dice el equipo administrado que sigue en ello mientras hace algo largo.
const BEAT: Duration = Duration::from_secs(4);
/// Cuánto aguanta el técnico sin noticias antes de dar el equipo por caído.
const QUIET: Duration = Duration::from_secs(45);
const ONLY_KEY: &str = "Ese equipo lo atiende Windows directamente, con permisos completos: solo se enlaza con el enlace de la empresa. Importa allí tu configuración de empresa con AdminOps como administrador, marcando «Enlace de la empresa», y vuelve a enlazarlo.";
const NOT_LINKED: &str = "Ese equipo no está enlazado con este.";
const NO_ANSWER: &str = "Ese equipo no responde. Tiene que tener AdminOps abierto (o su barra) y «Este equipo se puede administrar desde otro AdminOps» activado en Acceso remoto.";

// ---------- Utilidades ----------

fn now_ms() -> u64 {
    std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis() as u64).unwrap_or(0)
}

fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

fn unhex(s: &str) -> Option<Vec<u8>> {
    if !s.len().is_multiple_of(2) || !s.is_ascii() {
        return None;
    }
    (0..s.len()).step_by(2).map(|i| u8::from_str_radix(&s[i..i + 2], 16).ok()).collect()
}

fn unhex32(s: &str) -> Option<[u8; 32]> {
    unhex(s)?.try_into().ok()
}

fn random_hex(bytes: usize) -> String {
    let mut b = vec![0u8; bytes];
    OsRng.fill_bytes(&mut b);
    hex(&b)
}

fn sha(label: &str, parts: &[&[u8]]) -> [u8; 32] {
    let mut h = Sha256::new();
    h.update(label.as_bytes());
    for p in parts {
        h.update(p);
    }
    let mut out = [0u8; 32];
    out.copy_from_slice(&h.finalize());
    out
}

/// Quién dice ser cada uno en un enlace: entra en el código y en la clave, así que nadie en medio puede cambiarlo.
struct Parties<'a> {
    id_c: &'a str,
    name_c: &'a str,
    id_s: &'a str,
    name_s: &'a str,
}

/// Todo lo que se cruzaron, en un resumen: las dos claves, el número al azar y quién dice ser cada uno.
fn transcript(pub_c: &[u8; 32], pub_s: &[u8; 32], nonce: &[u8], who: &Parties) -> [u8; 32] {
    let sep: &[u8] = &[0];
    sha("adminops-cruce", &[pub_c, pub_s, nonce, who.id_c.as_bytes(), sep, who.name_c.as_bytes(), sep, who.id_s.as_bytes(), sep, who.name_s.as_bytes()])
}

/// El código que enseñan los dos equipos: seis cifras que salen de lo que se cruzaron.
fn sas(transcript: &[u8; 32]) -> String {
    let d = sha("adminops-codigo", &[transcript]);
    let n = u32::from_be_bytes([d[0], d[1], d[2], d[3]]) % 1_000_000;
    format!("{:03} {:03}", n / 1000, n % 1000)
}

fn valid_id(id: &str) -> bool {
    (16..=64).contains(&id.len()) && id.chars().all(|c| c.is_ascii_hexdigit())
}

/// El nombre que dice el otro equipo, sin nada raro y corto: se enseña en pantalla.
fn clean_name(name: &str) -> String {
    let n: String = name.chars().filter(|c| c.is_alphanumeric() || matches!(c, '-' | '_' | '.' | ' ')).take(40).collect();
    let n = n.trim().to_string();
    if n.is_empty() {
        "Equipo sin nombre".into()
    } else {
        n
    }
}

fn b64() -> base64::engine::GeneralPurpose {
    base64::engine::general_purpose::STANDARD
}

fn send(s: &mut TcpStream, bytes: &[u8]) -> Result<(), String> {
    if bytes.is_empty() || bytes.len() > MAX_FRAME {
        return Err("Mensaje demasiado grande.".into());
    }
    s.write_all(&(bytes.len() as u32).to_be_bytes()).and_then(|()| s.write_all(bytes)).and_then(|()| s.flush()).map_err(|_| LOST.to_string())
}

/// Lee hasta llenar `buf` antes de `deadline`. El plazo es del mensaje entero: mandar un byte de vez en cuando no
/// mantiene viva la conexión.
fn read_full(s: &mut TcpStream, buf: &mut [u8], deadline: Instant) -> Result<(), String> {
    let mut filled = 0;
    while filled < buf.len() {
        let left = deadline.saturating_duration_since(Instant::now());
        if left.is_zero() {
            return Err(LOST.into());
        }
        let _ = s.set_read_timeout(Some(left));
        match s.read(&mut buf[filled..]) {
            Ok(0) => return Err(LOST.into()),
            Ok(n) => filled += n,
            Err(e) if e.kind() == std::io::ErrorKind::Interrupted => {}
            Err(_) => return Err(LOST.into()),
        }
    }
    Ok(())
}

fn recv(s: &mut TcpStream, within: Duration) -> Result<Vec<u8>, String> {
    let deadline = Instant::now() + within;
    let mut len = [0u8; 4];
    read_full(s, &mut len, deadline)?;
    let n = u32::from_be_bytes(len) as usize;
    if n == 0 || n > MAX_FRAME {
        return Err("Mensaje no válido.".into());
    }
    let mut buf = vec![0u8; n];
    read_full(s, &mut buf, deadline)?;
    Ok(buf)
}

fn send_json(s: &mut TcpStream, v: &Value) -> Result<(), String> {
    send(s, v.to_string().as_bytes())
}

fn recv_json(s: &mut TcpStream, within: Duration) -> Result<Value, String> {
    serde_json::from_slice(&recv(s, within)?).map_err(|_| "Mensaje no válido.".to_string())
}

fn text<'a>(v: &'a Value, key: &str) -> &'a str {
    v.get(key).and_then(Value::as_str).unwrap_or("")
}

// ---------- Los enlaces guardados ----------

#[derive(Serialize, Deserialize, Clone, Default, Debug)]
#[serde(rename_all = "camelCase", default)]
pub struct Link {
    id: String,
    name: String,
    /// La clave del enlace, cifrada para este equipo.
    key: String,
    role: String,
    since: u64,
    last_ip: String,
    /// Última vez que contestó por el enlace (ms).
    seen: u64,
    /// Su dirección física, para encenderlo por la red.
    mac: String,
}

#[derive(Serialize, Deserialize, Default)]
#[serde(default)]
struct Book {
    id: String,
    links: Vec<Link>,
    /// La llave del técnico (su mitad privada, cifrada para este equipo): con ella enlaza sin código los equipos que
    /// confían en su mitad pública (el enlace de la empresa).
    tech: String,
}

static BOOK: Mutex<()> = Mutex::new(());

/// Dónde se guardan los enlaces y cómo se cifran sus claves.
#[derive(Clone)]
pub struct Vault {
    file: PathBuf,
    seal: fn(&str) -> Result<String, String>,
    open: fn(&str) -> Result<String, String>,
}

impl Vault {
    fn read(&self) -> Book {
        crate::paths::read_json(&self.file)
    }

    fn edit<R>(&self, f: impl FnOnce(&mut Book) -> R) -> Result<R, String> {
        let _guard = BOOK.lock().unwrap_or_else(|e| e.into_inner());
        let _across = crate::paths::CrossProcessLock::acquire("AdminOpsEnlaces");
        let mut book = self.read();
        let r = f(&mut book);
        if let Some(dir) = self.file.parent() {
            let _ = std::fs::create_dir_all(dir);
        }
        crate::paths::write_json(&self.file, &book)?;
        Ok(r)
    }

    /// Cómo se presenta este equipo a los demás: un identificador al azar, no su nombre ni nada suyo.
    fn own_id(&self) -> Result<String, String> {
        let id = self.read().id;
        if valid_id(&id) {
            return Ok(id);
        }
        self.edit(|b| {
            if !valid_id(&b.id) {
                b.id = random_hex(16);
            }
            b.id.clone()
        })
    }

    fn links(&self) -> Vec<Link> {
        self.read().links
    }

    /// La llave del técnico de este equipo. Se crea la primera vez que hace falta y no sale nunca de aquí.
    fn tech(&self) -> Result<StaticSecret, String> {
        let stored = self.read().tech;
        if !stored.is_empty() {
            // Si está y no se abre (datos traídos de otro equipo), no se cambia por otra a escondidas: los equipos que
            // confían en la de antes dejarían de reconocer a este sin que nadie supiera por qué.
            let k = (self.open)(&stored).ok().and_then(|h| unhex32(&h)).ok_or("La llave del técnico guardada no se puede abrir en este equipo.")?;
            return Ok(StaticSecret::from(k));
        }
        let mut k = [0u8; 32];
        OsRng.fill_bytes(&mut k);
        let sealed = (self.seal)(&hex(&k))?;
        // Dos que la piden a la vez por primera vez: vale la que se guardó antes, y las dos se quedan con esa.
        let kept = self.edit(|b| {
            if b.tech.is_empty() {
                b.tech = sealed;
            }
            b.tech.clone()
        })?;
        let k = (self.open)(&kept).ok().and_then(|h| unhex32(&h)).ok_or("La llave del técnico guardada no se puede abrir en este equipo.")?;
        Ok(StaticSecret::from(k))
    }

    fn has(&self, id: &str, role: &str) -> bool {
        self.links().iter().any(|l| l.id == id && l.role == role)
    }

    fn find(&self, id: &str, role: &str) -> Option<(Link, [u8; 32])> {
        let link = self.links().into_iter().find(|l| l.id == id && l.role == role)?;
        let key = unhex32(&(self.open)(&link.key).ok()?)?;
        Some((link, key))
    }

    fn put(&self, id: &str, name: &str, key: &[u8; 32], role: &str, ip: &str) -> Result<Link, String> {
        let link = Link { id: id.into(), name: name.into(), key: (self.seal)(&hex(key))?, role: role.into(), since: now_ms(), last_ip: ip.into(), seen: now_ms(), mac: String::new() };
        let saved = link.clone();
        self.edit(move |b| {
            b.links.retain(|l| !(l.id == link.id && l.role == link.role));
            b.links.push(link);
        })?;
        Ok(saved)
    }

    fn remove(&self, id: &str, role: &str) -> Result<(), String> {
        self.edit(|b| b.links.retain(|l| !(l.id == id && l.role == role)))
    }

    /// El equipo contestó en `ip`: se recuerda dónde, cuándo y (si se sabe) su dirección física. La fecha sola no
    /// reescribe el archivo cada minuto: con diez minutos de margen basta para «contestó hace…».
    fn mark(&self, id: &str, role: &str, ip: &str, mac: Option<&str>) {
        let now = now_ms();
        let stale = |l: &Link| l.last_ip != ip || mac.is_some_and(|m| l.mac != m) || now.saturating_sub(l.seen) > 600_000;
        if self.links().iter().any(|l| l.id == id && l.role == role && stale(l)) {
            let _ = self.edit(|b| {
                for l in b.links.iter_mut().filter(|l| l.id == id && l.role == role) {
                    l.last_ip = ip.into();
                    l.seen = now;
                    if let Some(m) = mac {
                        l.mac = m.into();
                    }
                }
            });
        }
    }

    fn touch(&self, id: &str, role: &str, ip: &str) {
        if self.links().iter().any(|l| l.id == id && l.role == role && l.last_ip != ip) {
            let _ = self.edit(|b| {
                for l in b.links.iter_mut().filter(|l| l.id == id && l.role == role) {
                    l.last_ip = ip.into();
                }
            });
        }
    }
}

// ---------- Lo que hace el equipo administrado ----------

/// Lo que el enlace necesita del equipo donde corre. Aparte para poder probar el protocolo entero sin ventanas.
pub trait Host: Send + Sync + 'static {
    /// ¿Un técnico activó aquí que este equipo se puede administrar?
    fn accepting(&self) -> bool;
    /// ¿Se atiende a esa dirección? (solo la red local)
    fn allowed(&self, ip: IpAddr) -> bool;
    fn name(&self) -> String;
    /// Pregunta a la persona si enlaza. Espera su respuesta.
    fn confirm(&self, peer: &str, code: &str) -> bool;
    /// Dónde se dejan los archivos que manda el técnico.
    fn inbox(&self) -> Option<PathBuf>;
    /// Una orden de la lista cerrada. `progress` va contando por dónde va lo que tarda.
    fn act(&self, peer: &Link, action: &Value, progress: &dyn Fn(&str)) -> Result<Value, String>;
    /// Quién atiende: la app, la barra o el servicio del equipo.
    fn kind(&self) -> &'static str {
        "app"
    }
    /// Cambió la lista de enlaces de este equipo (uno nuevo, o lo quitaron desde el otro lado).
    fn changed(&self) {}
    /// La llave pública del técnico en quien confía este equipo: quien demuestre tener su mitad privada se enlaza sin
    /// que nadie compare un código (el enlace de la empresa). `None`: siempre se pregunta.
    fn trusted(&self) -> Option<[u8; 32]> {
        None
    }
    /// Alguien se enlazó con la llave de la empresa: que quede dicho.
    fn linked_by_key(&self, _peer: &str) {}
    /// ¿Vale aquí enlazarse comparando el código? Donde atiende el propio equipo (con permisos completos), no: quien
    /// acepta el código puede ser una persona sin administrador, y acabaría mandando órdenes como el sistema.
    fn by_code(&self) -> bool {
        true
    }
    /// ¿Se admite ahora un archivo? (no con el modo auditoría puesto)
    fn file_allowed(&self) -> Result<(), String> {
        Ok(())
    }
    /// Llegó entero un archivo de `peer`.
    fn file_done(&self, _peer: &Link, _name: &str) {}
}

struct Shared {
    live: AtomicUsize,
    pairing: AtomicBool,
    /// Hasta cuándo no se atiende otra petición de enlace.
    pair_after: Mutex<Option<Instant>>,
}

/// Una plaza de conexión: se libera pase lo que pase en el hilo.
struct Seat(Arc<Shared>);
impl Drop for Seat {
    fn drop(&mut self) {
        self.0.live.fetch_sub(1, Ordering::SeqCst);
    }
}

/// Atiende el puerto hasta que `keep` diga que no.
pub fn serve(listener: TcpListener, vault: Vault, host: Arc<dyn Host>, keep: impl Fn() -> bool) {
    let _ = listener.set_nonblocking(true);
    let shared = Arc::new(Shared { live: AtomicUsize::new(0), pairing: AtomicBool::new(false), pair_after: Mutex::new(None) });
    let mut checked = Instant::now();
    loop {
        match listener.accept() {
            Ok((stream, addr)) => {
                if host.allowed(addr.ip()) && shared.live.load(Ordering::SeqCst) < MAX_CONNS {
                    let _ = stream.set_nonblocking(false);
                    shared.live.fetch_add(1, Ordering::SeqCst);
                    let (v, h, seat) = (vault.clone(), host.clone(), Seat(shared.clone()));
                    std::thread::spawn(move || handle(stream, addr.ip(), &v, &*h, &seat.0));
                }
            }
            Err(e) if e.kind() == std::io::ErrorKind::WouldBlock => std::thread::sleep(Duration::from_millis(150)),
            Err(_) => std::thread::sleep(Duration::from_secs(1)),
        }
        if checked.elapsed() > Duration::from_secs(2) {
            checked = Instant::now();
            if !keep() {
                return;
            }
        }
    }
}

fn handle(mut s: TcpStream, ip: IpAddr, vault: &Vault, host: &dyn Host, shared: &Shared) {
    let _ = s.set_write_timeout(Some(Duration::from_secs(30)));
    let _ = s.set_nodelay(true);
    let Ok(first) = recv_json(&mut s, HANDSHAKE) else { return };
    let r = match text(&first, "t") {
        "pair1" => pair_server(&mut s, ip, &first, vault, host, shared),
        "hello" => channel_server(&mut s, ip, &first, vault, host),
        // «¿Quién eres?»: su identificador (al azar, no dice nada del equipo) y su nombre. Sirve para reencontrar a un
        // equipo enlazado cuando el router le cambia la dirección, y para saber si en una dirección sigue estando él.
        "who" => send_json(&mut s, &json!({ "t": "me", "id": vault.own_id().unwrap_or_default(), "name": clean_name(&host.name()), "host": host.kind() })),
        _ => Ok(()),
    };
    if let Err(e) = r {
        log::debug!("Enlace: {e}");
    }
}

fn refuse(s: &mut TcpStream, why: &str) -> Result<(), String> {
    send_json(s, &json!({ "t": "err", "error": why }))
}

struct Busy<'a>(&'a AtomicBool);
impl Drop for Busy<'_> {
    fn drop(&mut self) {
        self.0.store(false, Ordering::SeqCst);
    }
}

fn pair_server(s: &mut TcpStream, ip: IpAddr, first: &Value, vault: &Vault, host: &dyn Host, shared: &Shared) -> Result<(), String> {
    if !host.accepting() {
        return refuse(s, "Ese equipo no acepta enlaces: actívalo allí, en Acceso remoto, con AdminOps como administrador.");
    }
    // Una petición a la vez en pantalla, y no una detrás de otra: nadie puede acribillar a la persona hasta que acepte.
    if shared.pairing.swap(true, Ordering::SeqCst) {
        return refuse(s, "Ese equipo ya tiene una petición de enlace en pantalla.");
    }
    let _busy = Busy(&shared.pairing);
    if shared.pair_after.lock().unwrap_or_else(|e| e.into_inner()).is_some_and(|t| Instant::now() < t) {
        return refuse(s, "Ese equipo acaba de atender otra petición de enlace: espera un minuto y vuelve a pedirlo.");
    }
    // Lo normal, unos segundos de pausa; si a la persona le llega a salir la petición y no la acepta, un minuto: nadie
    // puede ponerle una detrás de otra hasta que ceda.
    let pause = |secs: u64| *shared.pair_after.lock().unwrap_or_else(|e| e.into_inner()) = Some(Instant::now() + Duration::from_secs(secs));
    pause(5);
    let (peer_id, peer_name) = (text(first, "id").to_string(), clean_name(text(first, "name")));
    let commit = unhex32(text(first, "commit")).ok_or("Petición de enlace no válida.")?;
    if !valid_id(&peer_id) {
        return Err("Petición de enlace no válida.".into());
    }
    // De un solo uso, como siempre; del tipo que deja usarla dos veces (comprobar la llave del técnico y sacar la clave).
    let secret = StaticSecret::random_from_rng(OsRng);
    let pub_s = PublicKey::from(&secret).to_bytes();
    let (own_id, own_name) = (vault.own_id()?, clean_name(&host.name()));
    send_json(s, &json!({ "t": "pair2", "id": own_id, "name": own_name, "pub": hex(&pub_s) }))?;
    let third = recv_json(s, HANDSHAKE)?;
    let pub_c = unhex32(text(&third, "pub")).ok_or("Petición de enlace no válida.")?;
    let nonce = unhex(text(&third, "nonce")).filter(|n| n.len() == 16).ok_or("Petición de enlace no válida.")?;
    // El otro se comprometió con su clave antes de ver la nuestra: no pudo elegirla para que el código coincida.
    if sha("adminops-compromiso", &[&pub_c, &nonce]) != commit {
        return Err("Petición de enlace manipulada.".into());
    }
    let cross = transcript(&pub_c, &pub_s, &nonce, &Parties { id_c: &peer_id, name_c: &peer_name, id_s: &own_id, name_s: &own_name });
    // El enlace de la empresa: si quien pide demuestra tener la llave del técnico en quien este equipo confía, no hace
    // falta que nadie compare el código. La prueba va atada a esta conversación (a `cross` y a la clave de un solo uso
    // de este lado): copiada de otra, no vale.
    let by_key = match (unhex32(text(&third, "tech")), unhex32(text(&third, "mac")), host.trusted()) {
        (Some(tech), Some(mac), Some(trusted)) if tech == trusted => {
            let dh = secret.diffie_hellman(&PublicKey::from(tech));
            dh.was_contributory() && sha("adminops-tecnico", &[dh.as_bytes(), &cross]) == mac
        }
        _ => false,
    };
    if !by_key && !host.by_code() {
        return send_json(s, &json!({ "t": "pair4", "ok": false, "error": ONLY_KEY }));
    }
    let accepted = by_key || host.confirm(&peer_name, &sas(&cross));
    pause(if accepted { 5 } else { 60 });
    if !accepted {
        return send_json(s, &json!({ "t": "pair4", "ok": false }));
    }
    let shared_secret = secret.diffie_hellman(&PublicKey::from(pub_c));
    if !shared_secret.was_contributory() {
        return Err("Petición de enlace no válida.".into());
    }
    let key = sha("adminops-clave", &[shared_secret.as_bytes(), &cross]);
    vault.put(&peer_id, &peer_name, &key, CONTROLLER, &ip.to_string())?;
    // Si el otro ya no está (canceló mientras aquí decidían), no queda un enlace con nadie.
    let told = crate::datacrypt::seal(&key, PROOF).and_then(|proof| send_json(s, &json!({ "t": "pair4", "ok": true, "proof": hex(&proof) })));
    if told.is_err() {
        let _ = vault.remove(&peer_id, CONTROLLER);
    } else if by_key {
        host.linked_by_key(&peer_name);
    }
    host.changed();
    told
}

fn channel_server(s: &mut TcpStream, ip: IpAddr, first: &Value, vault: &Vault, host: &dyn Host) -> Result<(), String> {
    let id = text(first, "id");
    let Some((link, key)) = vault.find(id, CONTROLLER).filter(|_| valid_id(id)) else {
        return refuse(s, NOT_LINKED);
    };
    // Cada lado pone su mitad del número de un solo uso: ni una orden ni una respuesta grabadas valen en otra conversación.
    let theirs = text(first, "nonce");
    if theirs.len() != 32 || unhex(theirs).is_none() {
        return Err("Saludo no válido.".into());
    }
    let mine = random_hex(16);
    send_json(s, &json!({ "t": "challenge", "nonce": mine }))?;
    let nonce = format!("{mine}{theirs}");
    let mut incoming = Incoming::default();
    let mut expected = 1u64;
    loop {
        let Ok(frame) = recv(s, IDLE) else { return Ok(()) };
        // Quitaron el enlace o apagaron el interruptor con la conversación abierta: se acabó.
        if !host.accepting() || !vault.has(&link.id, CONTROLLER) {
            return Ok(());
        }
        // Sin la clave del enlace, o con una orden repetida o de otra conversación: se corta sin contestar.
        let msg: Value = crate::datacrypt::open(&key, &frame).and_then(|p| serde_json::from_slice(&p).ok()).ok_or("Orden que no se pudo leer.")?;
        if text(&msg, "dir") != "req" || text(&msg, "nonce") != nonce || msg.get("seq").and_then(Value::as_u64) != Some(expected) {
            return Err("Orden repetida o fuera de sitio.".into());
        }
        if expected == 1 {
            vault.touch(&link.id, CONTROLLER, &ip.to_string());
        }
        let action = msg.get("action").cloned().unwrap_or(Value::Null);
        let what = text(&action, "do").to_string();
        let result = match what.as_str() {
            "file-begin" => host.file_allowed().and_then(|()| incoming.begin(host.inbox(), &action)),
            "file-chunk" => incoming.chunk(&action),
            "file-end" => incoming.end().inspect(|r| host.file_done(&link, text(r, "name"))),
            "unlink" => vault.remove(&link.id, CONTROLLER).map(|()| Value::Null),
            _ => {
                // Lo que tarda va contando por dónde va y, si no hay nada nuevo que decir, que sigue vivo: el técnico
                // se entera en segundos de que el equipo se cayó, no al cabo de media hora.
                let writer = Mutex::new(s.try_clone().map_err(|e| e.to_string())?);
                let step = Mutex::new(String::new());
                let running = AtomicBool::new(true);
                let began = Instant::now();
                let tell = |t: &str| {
                    let m = json!({ "dir": "res", "nonce": nonce, "seq": expected, "more": true, "step": t, "secs": began.elapsed().as_secs() });
                    if let Ok(frame) = crate::datacrypt::seal(&key, m.to_string().as_bytes()) {
                        let _ = send(&mut writer.lock().unwrap_or_else(|e| e.into_inner()), &frame);
                    }
                };
                std::thread::scope(|scope| {
                    scope.spawn(|| {
                        let mut beat = Instant::now();
                        while running.load(Ordering::SeqCst) {
                            std::thread::sleep(Duration::from_millis(100));
                            if beat.elapsed() >= BEAT && running.load(Ordering::SeqCst) {
                                beat = Instant::now();
                                tell(&step.lock().unwrap_or_else(|e| e.into_inner()).clone());
                            }
                        }
                    });
                    let progress = |t: &str| {
                        *step.lock().unwrap_or_else(|e| e.into_inner()) = t.to_string();
                        tell(t);
                    };
                    // Pase lo que pase con la orden (también un pánico), el latido se para.
                    let _stop = Busy(&running);
                    host.act(&link, &action, &progress)
                })
            }
        };
        let reply = match result {
            Ok(data) => json!({ "dir": "res", "nonce": nonce, "seq": expected, "ok": true, "data": data }),
            Err(error) => json!({ "dir": "res", "nonce": nonce, "seq": expected, "ok": false, "error": error }),
        };
        send(s, &crate::datacrypt::seal(&key, reply.to_string().as_bytes())?)?;
        if what == "unlink" {
            host.changed();
            return Ok(());
        }
        expected += 1;
    }
}

// ---------- Un archivo que llega ----------

struct Part {
    file: std::fs::File,
    tmp: PathBuf,
    dest: PathBuf,
    size: u64,
    got: u64,
}

#[derive(Default)]
struct Incoming {
    part: Option<Part>,
}

impl Drop for Incoming {
    fn drop(&mut self) {
        // A medias (se cortó o se canceló): no queda nada en el Escritorio.
        if let Some(p) = self.part.take() {
            drop(p.file);
            let _ = std::fs::remove_file(&p.tmp);
        }
    }
}

/// Lo que Windows puede ejecutar: se marca como «llegado de fuera» para que avise antes de abrirlo.
const RUNNABLE: [&str; 26] = ["exe", "msi", "msp", "bat", "cmd", "ps1", "vbs", "vbe", "js", "jse", "wsf", "wsh", "scr", "com", "pif", "cpl", "msc", "lnk", "url", "reg", "hta", "jar", "msix", "appx", "chm", "dll"];

/// Solo el nombre, sin carpetas ni caracteres que Windows no admite.
fn safe_file_name(name: &str) -> String {
    let base = name.rsplit(['/', '\\']).next().unwrap_or("");
    let cleaned: String = base.chars().filter(|c| !c.is_control() && !matches!(c, '<' | '>' | ':' | '"' | '/' | '\\' | '|' | '?' | '*')).collect();
    let cleaned = cleaned.trim_matches(|c: char| c == '.' || c.is_whitespace()).to_string();
    // Los nombres largos se acortan por el nombre, no por la extensión.
    let cleaned = match cleaned.rfind('.') {
        _ if cleaned.chars().count() <= 120 => cleaned,
        Some(i) if cleaned[i..].chars().count() <= 12 => format!("{}{}", cleaned[..i].chars().take(108).collect::<String>().trim_end(), &cleaned[i..]),
        _ => cleaned.chars().take(120).collect(),
    };
    let stem = cleaned.split('.').next().unwrap_or("").to_ascii_uppercase();
    let reserved = matches!(stem.as_str(), "CON" | "PRN" | "AUX" | "NUL") || ((stem.starts_with("COM") || stem.starts_with("LPT")) && stem.len() == 4);
    match (cleaned.is_empty(), reserved) {
        (true, _) => "archivo".into(),
        (_, true) => format!("_{cleaned}"),
        _ => cleaned,
    }
}

/// Un nombre que no pise nada: «informe.pdf», «informe (2).pdf»…
fn free_path(dir: &Path, name: &str) -> PathBuf {
    let (stem, ext) = match name.rfind('.') {
        Some(i) if i > 0 => (&name[..i], &name[i..]),
        _ => (name, ""),
    };
    (1..1000)
        .map(|n| if n == 1 { dir.join(name) } else { dir.join(format!("{stem} ({n}){ext}")) })
        .find(|p| !p.exists() && !part_of(p).exists())
        .unwrap_or_else(|| dir.join(format!("{stem} {}{ext}", now_ms())))
}

fn part_of(dest: &Path) -> PathBuf {
    let mut s = dest.as_os_str().to_os_string();
    s.push(".adminops-parte");
    PathBuf::from(s)
}

/// Los trozos que quedaron de un envío que murió a medias (se apagó el equipo): fuera los de más de un día.
fn sweep_parts(dir: &Path) {
    let Ok(rd) = std::fs::read_dir(dir) else { return };
    for e in rd.flatten() {
        let old = e.metadata().ok().and_then(|m| m.modified().ok()).and_then(|t| t.elapsed().ok()).is_some_and(|d| d > Duration::from_secs(86_400));
        if old && e.file_name().to_string_lossy().ends_with(".adminops-parte") {
            let _ = std::fs::remove_file(e.path());
        }
    }
}

impl Incoming {
    fn begin(&mut self, dir: Option<PathBuf>, a: &Value) -> Result<Value, String> {
        if self.part.is_some() {
            return Err("Ya hay un archivo llegando.".into());
        }
        let size = a.get("size").and_then(Value::as_u64).ok_or("Falta el tamaño del archivo.")?;
        if size > MAX_FILE {
            return Err("El archivo pasa de 200 MB: es demasiado grande para mandarlo así.".into());
        }
        let dir = dir.filter(|d| d.is_dir()).ok_or("No se encuentra el Escritorio de ese equipo.")?;
        sweep_parts(&dir);
        let dest = free_path(&dir, &safe_file_name(text(a, "name")));
        let tmp = part_of(&dest);
        // Solo si no existe: dos envíos a la vez no escriben en el mismo sitio.
        let file = std::fs::OpenOptions::new().write(true).create_new(true).open(&tmp).map_err(|e| format!("No se pudo guardar el archivo en ese equipo: {e}"))?;
        self.part = Some(Part { file, tmp, dest, size, got: 0 });
        Ok(Value::Null)
    }

    fn chunk(&mut self, a: &Value) -> Result<Value, String> {
        let p = self.part.as_mut().ok_or("No hay ningún archivo llegando.")?;
        let data = b64().decode(text(a, "data")).map_err(|_| "Trozo de archivo dañado.".to_string())?;
        if p.got + data.len() as u64 > p.size {
            return Err("El archivo trae más de lo que dijo.".into());
        }
        p.file.write_all(&data).map_err(|e| format!("No se pudo guardar el archivo en ese equipo: {e}"))?;
        p.got += data.len() as u64;
        Ok(Value::Null)
    }

    fn end(&mut self) -> Result<Value, String> {
        let p = self.part.take().ok_or("No hay ningún archivo llegando.")?;
        let Part { file, tmp, dest, size, got } = p;
        let flushed = file.sync_all();
        drop(file);
        if got != size || flushed.is_err() {
            let _ = std::fs::remove_file(&tmp);
            return Err("El archivo llegó incompleto.".into());
        }
        // Si mientras llegaba alguien creó uno con ese nombre, este se queda con otro: no se pisa nada.
        let dest = if dest.exists() { dest.parent().zip(dest.file_name()).map_or(dest.clone(), |(d, n)| free_path(d, &n.to_string_lossy())) } else { dest };
        if let Err(e) = std::fs::rename(&tmp, &dest) {
            let _ = std::fs::remove_file(&tmp);
            return Err(format!("No se pudo guardar el archivo en ese equipo: {e}"));
        }
        let ext = dest.extension().and_then(|e| e.to_str()).unwrap_or("").to_ascii_lowercase();
        if cfg!(windows) && RUNNABLE.contains(&ext.as_str()) {
            let mut mark = dest.as_os_str().to_os_string();
            mark.push(":Zone.Identifier");
            let _ = std::fs::write(PathBuf::from(mark), "[ZoneTransfer]\r\nZoneId=3\r\n");
        }
        Ok(json!({ "name": dest.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default() }))
    }
}

// ---------- Lo que hace el equipo del técnico ----------

fn connect(addr: SocketAddr) -> Result<TcpStream, String> {
    let s = TcpStream::connect_timeout(&addr, Duration::from_secs(4)).map_err(|_| NO_ANSWER.to_string())?;
    let _ = s.set_write_timeout(Some(Duration::from_secs(30)));
    let _ = s.set_nodelay(true);
    Ok(s)
}

/// Enlaza con el equipo de `addr`. `on_code` recibe el nombre que dice el otro y el código que hay que comparar;
/// `on_conn`, la conexión, para poder cancelar la espera.
#[cfg(test)]
pub fn pair(addr: SocketAddr, vault: &Vault, my_name: &str, on_code: impl FnOnce(&str, &str), on_conn: impl FnOnce(&TcpStream)) -> Result<Link, String> {
    pair_as(addr, vault, my_name, None, on_code, on_conn)
}

/// Como `pair`, y con `tech` (la llave del técnico) el otro equipo acepta solo si confía en ella.
pub fn pair_as(addr: SocketAddr, vault: &Vault, my_name: &str, tech: Option<&StaticSecret>, on_code: impl FnOnce(&str, &str), on_conn: impl FnOnce(&TcpStream)) -> Result<Link, String> {
    let mut s = connect(addr)?;
    on_conn(&s);
    let secret = EphemeralSecret::random_from_rng(OsRng);
    let pub_c = PublicKey::from(&secret).to_bytes();
    let mut nonce = [0u8; 16];
    OsRng.fill_bytes(&mut nonce);
    let (my_id, my_name) = (vault.own_id()?, clean_name(my_name));
    send_json(&mut s, &json!({ "t": "pair1", "id": my_id, "name": my_name, "commit": hex(&sha("adminops-compromiso", &[&pub_c, &nonce])) }))?;
    let second = recv_json(&mut s, HANDSHAKE).map_err(|_| NO_ANSWER.to_string())?;
    if text(&second, "t") != "pair2" {
        return Err(match text(&second, "error") {
            "" => NO_ANSWER.to_string(),
            e => e.chars().take(200).collect(),
        });
    }
    let (peer_id, peer_name) = (text(&second, "id").to_string(), clean_name(text(&second, "name")));
    let pub_s = unhex32(text(&second, "pub")).filter(|_| valid_id(&peer_id)).ok_or("El otro equipo contestó algo que no se entiende.")?;
    let cross = transcript(&pub_c, &pub_s, &nonce, &Parties { id_c: &my_id, name_c: &my_name, id_s: &peer_id, name_s: &peer_name });
    let mut third = json!({ "t": "pair3", "pub": hex(&pub_c), "nonce": hex(&nonce) });
    if let Some(tech) = tech {
        let dh = tech.diffie_hellman(&PublicKey::from(pub_s));
        third["tech"] = json!(hex(PublicKey::from(tech).as_bytes()));
        third["mac"] = json!(hex(&sha("adminops-tecnico", &[dh.as_bytes(), &cross])));
    }
    send_json(&mut s, &third)?;
    on_code(&peer_name, &sas(&cross));
    let fourth = recv_json(&mut s, PAIR_WAIT + Duration::from_secs(15)).map_err(|_| "No se enlazó: nadie aceptó en el otro equipo, o se canceló.".to_string())?;
    if fourth.get("ok").and_then(Value::as_bool) != Some(true) {
        return Err(match text(&fourth, "error") {
            "" => "En el otro equipo dijeron que no.".to_string(),
            e => e.chars().take(400).collect(),
        });
    }
    let shared_secret = secret.diffie_hellman(&PublicKey::from(pub_s));
    if !shared_secret.was_contributory() {
        return Err("El otro equipo contestó algo que no se entiende.".into());
    }
    let key = sha("adminops-clave", &[shared_secret.as_bytes(), &cross]);
    let proof = unhex(text(&fourth, "proof")).and_then(|p| crate::datacrypt::open(&key, &p));
    if proof.as_deref() != Some(PROOF) {
        return Err("No se pudo comprobar el enlace: vuelve a intentarlo.".into());
    }
    vault.put(&peer_id, &peer_name, &key, MANAGED, &addr.ip().to_string())
}

/// Una conversación con un equipo enlazado.
pub struct Session {
    s: TcpStream,
    key: [u8; 32],
    nonce: String,
    seq: u64,
}

impl Session {
    #[cfg(test)]
    pub fn open(addr: SocketAddr, my_id: &str, key: [u8; 32]) -> Result<Self, String> {
        Self::over(connect(addr)?, my_id, key)
    }

    /// Abre la conversación sobre una conexión ya hecha.
    fn over(mut s: TcpStream, my_id: &str, key: [u8; 32]) -> Result<Self, String> {
        let _ = s.set_write_timeout(Some(Duration::from_secs(30)));
        let _ = s.set_nodelay(true);
        let mine = random_hex(16);
        send_json(&mut s, &json!({ "t": "hello", "id": my_id, "nonce": mine }))?;
        let r = recv_json(&mut s, HANDSHAKE).map_err(|_| NO_ANSWER.to_string())?;
        match text(&r, "t") {
            "challenge" if text(&r, "nonce").len() == 32 => Ok(Self { s, key, nonce: format!("{}{mine}", text(&r, "nonce")), seq: 0 }),
            // El otro equipo ya no nos conoce (quitaron el enlace allí, o es otro equipo con esa dirección).
            _ => Err(STALE.into()),
        }
    }

    pub fn call(&mut self, action: &Value, wait: Duration) -> Result<Value, String> {
        self.call_with(action, wait, wait, &mut |_, _| {})
    }

    /// Una orden que puede tardar. `quiet`: cuánto se aguanta sin noticias del otro equipo (él va diciendo que sigue
    /// en ello); `cap`: cuánto se espera en total. `on_step` recibe por dónde va y los segundos que lleva.
    pub fn call_with(&mut self, action: &Value, quiet: Duration, cap: Duration, on_step: &mut dyn FnMut(&str, u64)) -> Result<Value, String> {
        self.seq += 1;
        let msg = json!({ "dir": "req", "nonce": self.nonce, "seq": self.seq, "action": action });
        send(&mut self.s, &crate::datacrypt::seal(&self.key, msg.to_string().as_bytes())?)?;
        let until = Instant::now() + cap;
        let r = loop {
            let left = until.saturating_duration_since(Instant::now());
            if left.is_zero() {
                return Err("Ese equipo sigue en ello, pero tarda demasiado: aquí se deja de esperar.".into());
            }
            let frame = recv(&mut self.s, quiet.min(left))?;
            let r: Value = crate::datacrypt::open(&self.key, &frame).and_then(|p| serde_json::from_slice(&p).ok()).ok_or(STALE)?;
            if text(&r, "dir") != "res" || text(&r, "nonce") != self.nonce || r.get("seq").and_then(Value::as_u64) != Some(self.seq) {
                return Err(STALE.into());
            }
            if r.get("more").and_then(Value::as_bool) == Some(true) {
                on_step(text(&r, "step"), r.get("secs").and_then(Value::as_u64).unwrap_or(0));
                continue;
            }
            break r;
        };
        if r.get("ok").and_then(Value::as_bool) == Some(true) {
            Ok(r.get("data").cloned().unwrap_or(Value::Null))
        } else {
            Err(match text(&r, "error") {
                "" => "El otro equipo no pudo hacerlo.".to_string(),
                e => e.chars().take(400).collect(),
            })
        }
    }

    /// Manda un archivo. Devuelve el nombre con el que quedó en el Escritorio del otro equipo.
    pub fn send_file(&mut self, path: &Path, mut progress: impl FnMut(u64, u64)) -> Result<String, String> {
        let mut file = std::fs::File::open(path).map_err(|e| format!("No se pudo abrir el archivo: {e}"))?;
        let size = file.metadata().map_err(|e| e.to_string())?.len();
        if size > MAX_FILE {
            return Err("El archivo pasa de 200 MB: es demasiado grande para mandarlo así.".into());
        }
        let name = path.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
        let short = Duration::from_secs(60);
        self.call(&json!({ "do": "file-begin", "name": name, "size": size }), short)?;
        let mut buf = vec![0u8; CHUNK];
        let mut sent = 0u64;
        loop {
            let n = file.read(&mut buf).map_err(|e| format!("No se pudo leer el archivo: {e}"))?;
            if n == 0 {
                break;
            }
            self.call(&json!({ "do": "file-chunk", "data": b64().encode(&buf[..n]) }), short)?;
            sent += n as u64;
            progress(sent, size);
        }
        let r = self.call(&json!({ "do": "file-end" }), short)?;
        Ok(text(&r, "name").to_string())
    }
}

/// Pregunta a quien atienda en esa dirección quién es, sin enlace de por medio: su identificador y su nombre.
pub(crate) fn who(addr: SocketAddr, within: Duration) -> Option<(String, String)> {
    let mut s = TcpStream::connect_timeout(&addr, within).ok()?;
    let _ = s.set_write_timeout(Some(Duration::from_secs(3)));
    let _ = s.set_nodelay(true);
    send_json(&mut s, &json!({ "t": "who" })).ok()?;
    let r = recv_json(&mut s, Duration::from_secs(3)).ok()?;
    (text(&r, "t") == "me" && valid_id(text(&r, "id"))).then(|| (text(&r, "id").to_string(), clean_name(text(&r, "name"))))
}

// ---------- AdminOps de verdad ----------

fn vault(app: &tauri::AppHandle) -> Vault {
    // El enlace del equipo guarda los suyos en la carpeta del equipo, no en la de una cuenta.
    if let Some(v) = service::vault().filter(|_| service::active()) {
        return v;
    }
    Vault { file: crate::paths::machine_data_dir(app).join("enlaces.json"), seal: crate::secrets::seal, open: crate::secrets::open }
}

// Los enlaces, en cambio, son de la cuenta de Windows (carpeta de datos del usuario, clave cifrada para él): si en el
// equipo administrado inicia sesión otra persona, hay que enlazar también con ella.

/// El interruptor es del equipo y lo pone un administrador: vive en el registro del equipo, donde los usuarios solo
/// leen. (Una carpeta de ProgramData no sirve: en muchos equipos el usuario puede crear archivos en ella.)
const ACCEPT_KEY: &str = r"HKLM\SOFTWARE\AdminOps";
const ACCEPT_VALUE: &str = "AceptaEnlace";

fn accept_on() -> bool {
    // Solo en el .exe de depuración: deja probar el enlace sin administrador.
    if cfg!(debug_assertions) && std::env::var("ADMINOPS_LINK_TEST").is_ok_and(|v| v == "1") {
        return true;
    }
    crate::tweaks::registry::read_u32(ACCEPT_KEY, ACCEPT_VALUE) == Some(1)
}

// ---------- El enlace de la empresa ----------
//
// El técnico reparte su llave pública dentro de la configuración de la empresa. El equipo que la importa (con
// administrador) la deja en el registro del equipo, donde los usuarios solo leen, y desde entonces ese técnico lo
// enlaza sin que nadie compare un código. Solo vale para quien tenga la mitad privada, que no sale de su equipo.

const TRUST_VALUE: &str = "TecnicoEnlace";
const TRUST_NAME: &str = "TecnicoNombre";

fn trust_read() -> Option<([u8; 32], String)> {
    let key = unhex32(&crate::tweaks::registry::read_string(ACCEPT_KEY, TRUST_VALUE)?).filter(|k| k.iter().any(|b| *b != 0))?;
    Some((key, clean_name(&crate::tweaks::registry::read_string(ACCEPT_KEY, TRUST_NAME).unwrap_or_default())))
}

/// La tarjeta del técnico: lo que viaja en la configuración de la empresa. Solo su nombre y su llave pública.
#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct TechCard {
    name: String,
    key: String,
}

/// La tarjeta de este equipo, para exportarla con la configuración.
pub fn tech_card(app: &tauri::AppHandle) -> Option<TechCard> {
    let secret = vault(app).tech().inspect_err(|e| log::warn!("Enlace de la empresa: la configuración va sin la llave de este equipo ({e})")).ok()?;
    Some(TechCard { name: clean_name(&crate::paths::host()), key: hex(PublicKey::from(&secret).as_bytes()) })
}

/// Lo que se enseña de una tarjeta antes de importarla: de quién es, la huella de su llave y si aquí aporta algo
/// (no es la de este mismo equipo ni la que ya está puesta). `None`: la tarjeta no vale.
pub fn card_view(app: &tauri::AppHandle, card: &TechCard) -> Option<(String, String, bool)> {
    let key = unhex32(&card.key).filter(|k| k.iter().any(|b| *b != 0))?;
    let own = vault(app).tech().is_ok_and(|mine| PublicKey::from(&mine).to_bytes() == key);
    let already = trust_read().is_some_and(|(k, _)| k == key);
    Some((clean_name(&card.name), mark_of(&key), !own && !already))
}

/// Deja dicho en este equipo que confía en esa tarjeta. Lo hace un administrador, que lo marcó al importar.
pub fn trust_import(app: &tauri::AppHandle, card: &TechCard) -> Result<String, String> {
    use crate::tweaks::model::{RegData, RegKind};
    let key = unhex32(&card.key).filter(|k| k.iter().any(|b| *b != 0)).ok_or("El enlace de la empresa de ese archivo no es válido.")?;
    if crate::audit::active() {
        return Err("AdminOps está en modo auditoría: no cambia nada del equipo. Sal del modo auditoría para aplicar el enlace de la empresa.".into());
    }
    if !crate::elevation::is_elevated() {
        return Err("Para aplicar el enlace de la empresa hace falta abrir AdminOps como administrador (modo técnico).".into());
    }
    let name = clean_name(&card.name);
    let r = crate::tweaks::registry::write(ACCEPT_KEY, TRUST_VALUE, RegKind::String, &RegData::Str(hex(&key))).and_then(|()| crate::tweaks::registry::write(ACCEPT_KEY, TRUST_NAME, RegKind::String, &RegData::Str(name.clone())));
    crate::tweaks::record_app(app, &format!("Confiar en el técnico «{name}» para enlazar este equipo sin código (enlace de la empresa)"), &r);
    let _ = app.emit("link://changed", ());
    r.map(|()| name)
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TrustView {
    name: String,
    /// Las primeras cifras de la huella de la llave, para comprobarla de palabra con el técnico.
    mark: String,
}

fn mark_of(key: &[u8; 32]) -> String {
    let h = hex(&sha("adminops-huella", &[key]));
    format!("{} {}", &h[..4], &h[4..8])
}

/// En qué técnico confía este equipo para enlazarse sin código, si hay alguno.
#[tauri::command]
pub fn link_trust_state() -> Option<TrustView> {
    trust_read().map(|(key, name)| TrustView { name, mark: mark_of(&key) })
}

/// La huella de la llave de este equipo como técnico (para cotejarla con la que enseñan los equipos).
#[tauri::command(async)]
pub fn link_tech_mark(app: tauri::AppHandle) -> Result<String, String> {
    vault(&app).tech().map(|s| mark_of(&PublicKey::from(&s).to_bytes()))
}

#[tauri::command(async)]
pub fn link_trust_clear(app: tauri::AppHandle) -> Result<(), String> {
    if !crate::elevation::is_elevated() {
        return Err("Hace falta abrir AdminOps como administrador (modo técnico) para cambiar esto.".into());
    }
    let r = crate::tweaks::registry::delete(ACCEPT_KEY, TRUST_VALUE).and_then(|()| crate::tweaks::registry::delete(ACCEPT_KEY, TRUST_NAME));
    crate::tweaks::record_app(&app, "Dejar de confiar en el enlace de la empresa (vuelve a hacer falta el código)", &r);
    let _ = app.emit("link://changed", ());
    r
}

fn private_ip(ip: IpAddr) -> bool {
    matches!(ip, IpAddr::V4(v4) if v4.is_private() || v4.is_link_local())
}

struct Pending {
    token: String,
    name: String,
    code: String,
    tx: mpsc::Sender<bool>,
}

static PENDING: Mutex<Option<Pending>> = Mutex::new(None);
static LISTENING: AtomicBool = AtomicBool::new(false);
/// El puerto lo tiene otro AdminOps de este equipo (la barra, o la app con otra cuenta).
static ELSEWHERE: AtomicBool = AtomicBool::new(false);
static PAIR_CONN: Mutex<Option<TcpStream>> = Mutex::new(None);
static PAIR_CANCELLED: AtomicBool = AtomicBool::new(false);
/// Para cuándo está el reinicio que pidió el técnico, si hay uno.
static RESTART_AT: Mutex<Option<Instant>> = Mutex::new(None);
static POSTPONED: AtomicUsize = AtomicUsize::new(0);

fn answer(token: &str, yes: bool) {
    // Con el modo auditoría puesto este equipo no admite cambios: no se enlaza.
    let yes = yes && !crate::audit::active();
    if let Some(p) = PENDING.lock().unwrap_or_else(|e| e.into_inner()).as_ref().filter(|p| p.token == token) {
        let _ = p.tx.send(yes);
    }
}

/// Los ajustes que se pueden cambiar a distancia: pocos, conocidos y con vuelta atrás.
/// Los primeros de `REMOTE_TWEAKS` son de la persona (su cuenta); el resto, del equipo.
const USER_TWEAKS: usize = 5;

pub const REMOTE_TWEAKS: [&str; 12] = [
    // Del usuario: valen aunque AdminOps esté abierto allí sin administrador.
    "repair.default-printer-fixed",
    "privacy.start-suggestions",
    "privacy.lockscreen-ads",
    "privacy.bing-search",
    "performance.animations",
    // Del equipo: piden administrador allí.
    "performance.usb-suspend",
    "performance.hibernation",
    "performance.power-plan",
    "performance.disk-idle",
    "performance.numlock",
    "security.autorun-off",
    "security.firewall-on",
];

const AUDIT_THERE: &str = "Ese equipo tiene AdminOps en modo auditoría: no admite cambios.";
const NEEDS_ADMIN_THERE: &str = "Eso necesita administrador en ese equipo: AdminOps está abierto allí sin permisos de administrador.";

struct AppHost {
    app: tauri::AppHandle,
}

/// El enlace del equipo, sin ninguna persona con la sesión abierta: lo «del usuario» no tiene a quién aplicarse.
fn nobody() -> bool {
    service::active() && crate::target_user::get().is_none()
}

impl AppHost {
    fn clean(&self, action: &Value, progress: &dyn Fn(&str)) -> Result<Value, String> {
        let parts: Vec<String> = action.get("parts").and_then(Value::as_array).map(|a| a.iter().filter_map(Value::as_str).map(str::to_string).collect()).unwrap_or_default();
        let elevated = crate::elevation::is_elevated();
        let mut out = Vec::new();
        let mut total = 0u64;
        for part in parts {
            progress(match part.as_str() {
                "temp" => "Limpiando archivos temporales",
                "browser" => "Limpiando la caché de los navegadores",
                "recycle" => "Vaciando la papelera",
                "thumbs" => "Limpiando miniaturas",
                "update" => "Limpiando restos de Windows Update",
                _ => "Limpiando",
            });
            let (freed, note): (u64, &str) = match part.as_str() {
                "temp" | "browser" | "recycle" | "thumbs" if nobody() => (0, "No hay nadie con la sesión abierta: eso es de cada persona."),
                "temp" => {
                    let mut c = crate::rocket::Clean::default();
                    if let Some(u) = crate::target_user::user_dirs() {
                        crate::rocket::clean_dir(&u.temp, Duration::from_secs(86_400), 0, Instant::now() + Duration::from_secs(60), &mut c);
                    }
                    (c.bytes, "")
                }
                "browser" => (crate::rocketplus::deep_clean_now(&crate::rocketplus::browser_ids()), "Los navegadores abiertos se saltan."),
                "recycle" => (crate::rocketplus::deep_clean_now(&["recycle".to_string()]), ""),
                "thumbs" => (crate::rocketplus::deep_clean_now(&["thumbs".to_string()]), ""),
                "update" if elevated => (crate::rocketplus::deep_clean_now(&["update".to_string(), "delivery".to_string()]), ""),
                "update" => (0, NEEDS_ADMIN_THERE),
                _ => continue,
            };
            total += freed;
            out.push(json!({ "id": part, "freed": freed, "note": note }));
        }
        Ok(json!({ "freed": total, "parts": out }))
    }

    fn tweaks(&self) -> Result<Value, String> {
        let state = self.app.try_state::<crate::tweaks::TweakState>().ok_or("AdminOps aún está arrancando en ese equipo.")?;
        let views = serde_json::to_value(crate::tweaks::views_of(&state, &REMOTE_TWEAKS)).map_err(|e| e.to_string())?;
        // Solo lo que hace falta para la lista: lo demás del catálogo no viaja.
        let list: Vec<Value> = views
            .as_array()
            .into_iter()
            .flatten()
            .map(|v| json!({ "id": v["id"], "name": v["name"], "description": v["description"], "status": v["status"], "needsAdmin": v["needsAdmin"], "supported": v["supported"], "reboot": v["reboot"] }))
            .collect();
        Ok(json!({ "tweaks": list, "elevated": crate::elevation::is_elevated() }))
    }

    fn tweak(&self, action: &Value) -> Result<Value, String> {
        let id = text(action, "id");
        if !REMOTE_TWEAKS.contains(&id) {
            return Err("Ese ajuste no se puede cambiar a distancia.".into());
        }
        let on = action.get("on").and_then(Value::as_bool).ok_or("Falta decir si se activa o se quita.")?;
        let state = self.app.try_state::<crate::tweaks::TweakState>().ok_or("AdminOps aún está arrancando en ese equipo.")?;
        // Los del equipo valen sin nadie delante; los de la persona necesitan a alguien con la sesión abierta. Por su
        // sitio en la lista y no por si piden administrador: el plan de energía es del equipo y no lo pide.
        if REMOTE_TWEAKS[..USER_TWEAKS].contains(&id) && nobody() {
            return Err("No hay nadie con la sesión abierta en ese equipo: ese ajuste se aplica a la persona que lo esté usando.".into());
        }
        let r = if on { crate::tweaks::apply_tweak(self.app.clone(), id.to_string(), true, state) } else { crate::tweaks::revert_tweak(self.app.clone(), id.to_string(), state) };
        let v = serde_json::to_value(r.map_err(|e| if e.contains("administrador") { NEEDS_ADMIN_THERE.to_string() } else { e })?).map_err(|e| e.to_string())?;
        Ok(json!({ "status": v["status"], "message": v["message"] }))
    }

    fn notice(&self, action: &Value) -> Result<Value, String> {
        let body: String = text(action, "text").trim().chars().take(240).collect();
        if body.is_empty() {
            return Err("El aviso está vacío.".into());
        }
        if service::active() {
            service::say("Mensaje de tu técnico", &body, false, 0).ok_or("No hay nadie con la sesión abierta en ese equipo para leer el aviso.")?;
            return Ok(json!({ "text": body }));
        }
        if !crate::toast::show(&self.app, "Mensaje de tu técnico", &body, &[], |_| {}) {
            use tauri_plugin_notification::NotificationExt;
            self.app.notification().builder().title("Mensaje de tu técnico").body(&body).show().map_err(|_| "Windows no dejó enseñar el aviso en ese equipo.".to_string())?;
        }
        Ok(json!({ "text": body }))
    }

    fn dir(&self) -> PathBuf {
        // Lo que hace el técnico por el enlace del equipo se apunta donde cualquier cuenta lo pueda leer en su Panel.
        if let Some(d) = service::data_dir().filter(|_| service::active()) {
            return d;
        }
        crate::paths::machine_data_dir(&self.app)
    }

    /// La revisión completa de este equipo (la misma del Panel), para que el técnico la vea desde el suyo.
    fn review(&self, peer: &Link, progress: &dyn Fn(&str)) -> Result<Value, String> {
        let state = self.app.try_state::<crate::tweaks::TweakState>().ok_or("AdminOps aún está arrancando en ese equipo.")?;
        progress("Revisando discos, estabilidad, drivers, seguridad y actualizaciones");
        desk::acting(&self.app, "Está revisando cómo está el equipo. Puedes seguir trabajando.");
        let d = crate::diagnostics::run_and_save(&self.app, &state, false);
        desk::note_done(&self.dir(), &peer.name, "Revisó cómo está el equipo", "", true);
        let findings: Vec<Value> = d
            .findings
            .iter()
            .map(|f| json!({ "severity": f.severity, "area": f.area, "title": f.title, "detail": f.detail, "proof": f.proof.iter().take(6).collect::<Vec<_>>() }))
            .collect();
        Ok(json!({ "timestamp": d.timestamp, "findings": findings, "security": d.security.data.as_ref().map(|a| a.score), "unchecked": d.unchecked.len(), "admin": d.admin }))
    }

    fn restart(&self, action: &Value) -> Result<Value, String> {
        let minutes = action.get("minutes").and_then(Value::as_u64).unwrap_or(5).clamp(1, 120);
        schedule_restart(minutes * 60)?;
        POSTPONED.store(0, Ordering::SeqCst);
        if service::active() {
            // Sin ventanas no hay botones de aplazar: se dice claro, y Windows enseña además su propio aviso.
            let _ = service::say("Tu técnico va a reiniciar este equipo", &format!("El equipo se reinicia en {minutes} {}. Guarda lo que tengas abierto.", if minutes == 1 { "minuto" } else { "minutos" }), false, 0);
        } else {
            restart_notice(&self.app, minutes * 60);
        }
        Ok(json!({ "minutes": minutes }))
    }
}

/// El aviso del reinicio, con sus botones. Aplazar suma diez minutos a lo que quedaba (nunca lo adelanta) y vuelve a
/// avisar; tiene tope, dos veces, para que el reinicio acabe pasando.
fn restart_notice(app: &tauri::AppHandle, secs: u64) {
    let minutes = secs.div_ceil(60).max(1);
    let body = format!("En {} se reinicia este equipo. Guarda lo que tengas abierto.", if minutes == 1 { "1 minuto".to_string() } else { format!("{minutes} minutos") });
    let mut buttons: Vec<(&str, String)> = Vec::new();
    if POSTPONED.load(Ordering::SeqCst) < 2 {
        buttons.push(("Aplazar 10 min", "aplazar:reinicio".to_string()));
    }
    buttons.push(("Reiniciar ya", "ya:reinicio".to_string()));
    let a = app.clone();
    crate::toast::show(app, "Tu técnico va a reiniciar este equipo", &body, &buttons, move |arg| {
        // Un aviso que quedó de un reinicio ya cancelado no hace nada.
        let Some(at) = *RESTART_AT.lock().unwrap_or_else(|e| e.into_inner()) else { return };
        match arg.as_deref() {
            Some("aplazar:reinicio") if POSTPONED.fetch_add(1, Ordering::SeqCst) < 2 => {
                let later = at.saturating_duration_since(Instant::now()).as_secs() + 600;
                if schedule_restart(later).is_ok() {
                    restart_notice(&a, later);
                }
            }
            Some("ya:reinicio") => {
                let _ = schedule_restart(0);
            }
            _ => {}
        }
    });
}

/// Programa el reinicio con el propio Windows (que además enseña su aviso). Quita antes el que hubiera.
fn schedule_restart(secs: u64) -> Result<(), String> {
    let _ = crate::ps::exec("shutdown", &["/a"]);
    let t = secs.to_string();
    let r = crate::ps::exec("shutdown", &["/r", "/t", &t, "/c", "Reinicio pedido por tu técnico desde AdminOps."]).map(|_| ()).map_err(|e| format!("Ese equipo no dejó programar el reinicio: {e}"));
    *RESTART_AT.lock().unwrap_or_else(|e| e.into_inner()) = r.is_ok().then(|| Instant::now() + Duration::from_secs(secs));
    r
}

fn cancel_restart() -> Result<Value, String> {
    *RESTART_AT.lock().unwrap_or_else(|e| e.into_inner()) = None;
    crate::ps::exec("shutdown", &["/a"]).map(|_| Value::Null).map_err(|_| "No había ningún reinicio programado en ese equipo.".to_string())
}

/// Cómo se apunta una orden en el historial del técnico.
fn describe(action: &Value) -> String {
    let id = text(action, "id");
    match text(action, "do") {
        "clean" => "limpiar".into(),
        "install" => format!("instalar {}", crate::apps::catalog_name(id).unwrap_or_else(|| id.to_string())),
        "tweak" => format!("{} el ajuste {id}", if action.get("on").and_then(Value::as_bool) == Some(true) { "activar" } else { "quitar" }),
        "notice" => "mandar un aviso".into(),
        "restart" => "reiniciar con aviso".into(),
        "restart-cancel" => "cancelar el reinicio".into(),
        "review" => "revisión completa".into(),
        other => other.to_string(),
    }
}

impl Host for AppHost {
    fn accepting(&self) -> bool {
        accept_on()
    }

    fn allowed(&self, ip: IpAddr) -> bool {
        private_ip(ip)
    }

    fn name(&self) -> String {
        crate::paths::host()
    }

    fn confirm(&self, peer: &str, code: &str) -> bool {
        let token = random_hex(8);
        let (tx, rx) = mpsc::channel();
        *PENDING.lock().unwrap_or_else(|e| e.into_inner()) = Some(Pending { token: token.clone(), name: peer.into(), code: code.into(), tx });
        let _ = self.app.emit("link://pair", json!({ "token": token, "name": peer, "code": code }));
        // Con AdminOps a la vista, la petición sale dentro. Si está en la bandeja, o quien atiende es solo la barra,
        // sale en una ventana propia, encima de lo que haya: un aviso de Windows se pierde en una esquina.
        match self.app.get_webview_window("main").filter(|w| w.is_visible().unwrap_or(false) && !w.is_minimized().unwrap_or(false)) {
            Some(w) => {
                let _ = w.set_focus();
            }
            None => ask_window(&self.app),
        }
        let body = format!("«{peer}» pide administrar este equipo por la red. Acepta solo si en su pantalla sale este mismo código: {code}");
        let (yes, no) = (format!("enlazar:{token}"), format!("rechazar:{token}"));
        crate::toast::show(&self.app, "¿Enlazar este equipo con tu técnico?", &body, &[("Aceptar", yes), ("No", no)], |arg| {
            if let Some((what, token)) = arg.as_deref().and_then(crate::toast::parse_action) {
                answer(token, what == "enlazar");
            }
        });
        let ok = rx.recv_timeout(PAIR_WAIT).unwrap_or(false);
        *PENDING.lock().unwrap_or_else(|e| e.into_inner()) = None;
        if let Some(w) = self.app.get_webview_window(ASK_LABEL) {
            let _ = w.destroy();
        }
        let _ = self.app.emit("link://pair-done", json!({ "token": token, "ok": ok }));
        if ok {
            crate::tweaks::record_app(&self.app, &format!("Enlazar este equipo con el de «{peer}» (lo administra por la red)"), &Ok::<(), String>(()));
        }
        ok
    }

    fn inbox(&self) -> Option<PathBuf> {
        // El enlace del equipo corre como el sistema: nunca escribe en una carpeta que diga el registro de un usuario
        // (podría apuntarla a donde quisiera). Siempre al Escritorio común, que sale en el de todos.
        if service::active() {
            return std::env::var_os("PUBLIC").map(|p| PathBuf::from(p).join("Desktop")).filter(|d| d.is_dir());
        }
        crate::bartools::shell_folder("Desktop", "Desktop")
    }

    fn changed(&self) {
        let _ = self.app.emit("link://changed", ());
    }

    fn trusted(&self) -> Option<[u8; 32]> {
        // Con el modo auditoría puesto no se enlaza nadie sin que alguien lo acepte delante.
        if crate::audit::active() {
            return None;
        }
        trust_read().map(|(key, _)| key)
    }

    fn by_code(&self) -> bool {
        !service::active()
    }

    fn linked_by_key(&self, peer: &str) {
        // Nadie tuvo que aceptarlo delante: por eso queda dicho en el diario, en el Panel y en un aviso.
        crate::tweaks::record_app(&self.app, &format!("Enlazar este equipo con el de «{peer}» por el enlace de la empresa (sin código)"), &Ok::<(), String>(()));
        desk::note_done(&self.dir(), peer, "Enlazó este equipo con el suyo (enlace de la empresa)", "", true);
        if !service::active() {
            crate::toast::show(&self.app, "Este equipo queda enlazado con tu técnico", &format!("«{peer}» lo administra por la red con el enlace de la empresa. Lo que haga lo ves en tu Panel."), &[], |_| {});
        }
    }

    fn file_allowed(&self) -> Result<(), String> {
        if crate::audit::active() {
            return Err(AUDIT_THERE.into());
        }
        Ok(())
    }

    fn file_done(&self, peer: &Link, name: &str) {
        desk::note_done(&self.dir(), &peer.name, &format!("Dejó el archivo «{name}» en el Escritorio"), "", true);
        crate::tweaks::record_app(&self.app, &format!("Desde el equipo de «{}», por la red: dejar el archivo «{name}» en el Escritorio", peer.name), &Ok::<(), String>(()));
    }

    fn kind(&self) -> &'static str {
        if service::active() {
            "service"
        } else if crate::rocketplus::rocket_only() {
            "bar"
        } else {
            "app"
        }
    }

    fn act(&self, peer: &Link, action: &Value, progress: &dyn Fn(&str)) -> Result<Value, String> {
        let r = self.run(peer, action, progress);
        // El Panel de la persona se entera al momento de lo que hizo el técnico (si atiende otro proceso, lo mira cada medio minuto).
        if !matches!(text(action, "do"), "status" | "tweaks" | "apps") {
            let _ = self.app.emit("link://done", ());
        }
        r
    }
}

impl AppHost {
    fn run(&self, peer: &Link, action: &Value, progress: &dyn Fn(&str)) -> Result<Value, String> {
        let what = text(action, "do");
        match what {
            "status" => return Ok(desk::status(&self.app.package_info().version.to_string(), self.kind())),
            "tweaks" => return self.tweaks(),
            "apps" => return Ok(json!({ "installed": crate::apps::installed_apps()? })),
            "help-seen" => {
                desk::help_seen(self.kind(), text(action, "id"));
                self.changed();
                return Ok(Value::Null);
            }
            "review" => return self.review(peer, progress),
            _ => {}
        }
        // De aquí en adelante cambia el equipo: con el modo auditoría puesto allí, no se toca.
        if crate::audit::active() {
            return Err(AUDIT_THERE.into());
        }
        // `said` es lo que lee la persona en su Panel («Lo que hizo tu técnico»): hecho, y lo que se intentó si no salió.
        let (title, said, result): (String, (String, String), Result<Value, String>) = match what {
            "clean" => {
                desk::acting(&self.app, "Está limpiando archivos temporales. No cierra nada de lo que tienes abierto.");
                ("limpiar".into(), ("Limpió este equipo".into(), "Intentó limpiar este equipo".into()), self.clean(action, progress))
            }
            "install" => {
                let id = text(action, "id");
                if !crate::apps::in_catalog(id) {
                    return Err("Ese programa no está en el catálogo de AdminOps.".into());
                }
                let name = crate::apps::catalog_name(id).unwrap_or_else(|| id.to_string());
                progress(&format!("Instalando {name}"));
                desk::acting(&self.app, &format!("Está instalando {name}. Puedes seguir trabajando."));
                let r = crate::apps::install_for_user(&self.app, id, &name).map(|m| json!({ "message": m })).map_err(|e| if e == crate::userpanel::NEEDS_ADMIN { NEEDS_ADMIN_THERE.to_string() } else { e });
                (format!("instalar {name}"), (format!("Instaló {name}"), format!("Intentó instalar {name}")), r)
            }
            // Los ajustes ya se apuntan solos en el diario al aplicarse.
            "tweak" => {
                let r = self.tweak(action);
                let id = text(action, "id");
                let name = self.app.try_state::<crate::tweaks::TweakState>().and_then(|s| s.find(id).ok().map(|t| t.name.clone())).unwrap_or_else(|| id.to_string());
                let on = action.get("on").and_then(Value::as_bool) == Some(true);
                let said = if r.is_ok() { format!("{} el ajuste «{name}»", if on { "Activó" } else { "Quitó" }) } else { format!("Intentó cambiar el ajuste «{name}»") };
                desk::note_done(&self.dir(), &peer.name, &said, "", r.is_ok());
                return r;
            }
            "notice" => ("mandar un aviso".into(), ("Te mandó un aviso".into(), "Intentó mandarte un aviso".into()), self.notice(action)),
            "restart" => ("reiniciar con aviso".into(), ("Programó un reinicio con aviso".into(), "Intentó programar un reinicio".into()), self.restart(action)),
            "restart-cancel" => ("cancelar el reinicio".into(), ("Canceló el reinicio".into(), "Intentó cancelar el reinicio".into()), cancel_restart()),
            _ => return Err("Ese equipo tiene un AdminOps que no sabe hacer eso: actualízalo.".into()),
        };
        crate::tweaks::record_app(&self.app, &format!("Desde el equipo de «{}», por la red: {title}", peer.name), &result);
        let detail = match (&result, what) {
            (Ok(v), "clean") => format!("Liberó {}", desk::size(v.get("freed").and_then(Value::as_u64).unwrap_or(0))),
            (Ok(v), "notice") => text(v, "text").to_string(),
            _ => String::new(),
        };
        desk::note_done(&self.dir(), &peer.name, if result.is_ok() { &said.0 } else { &said.1 }, &detail, result.is_ok());
        result
    }
}

const ASK_LABEL: &str = "linkask";

/// La ventana de la petición de enlace: pequeña, centrada y encima de todo.
fn ask_window(app: &tauri::AppHandle) {
    if let Some(w) = app.get_webview_window(ASK_LABEL) {
        let _ = w.show();
        let _ = w.set_focus();
        return;
    }
    let mut b = tauri::WebviewWindowBuilder::new(app, ASK_LABEL, tauri::WebviewUrl::App("index.html".into()))
        .title("AdminOps · enlazar este equipo")
        .inner_size(460.0, 360.0)
        .resizable(false)
        .maximizable(false)
        .minimizable(false)
        .always_on_top(true)
        .center()
        .theme(Some(tauri::Theme::Dark))
        .disable_drag_drop_handler()
        .initialization_script("window.__ADMINOPS_LINKASK__ = true;");
    if let Some(args) = app.config().app.windows.first().and_then(|w| w.additional_browser_args.clone()) {
        b = b.additional_browser_args(&args);
    }
    if let Err(e) = b.build() {
        log::warn!("Enlace: no se pudo abrir la ventana de la petición: {e}");
    }
}

/// Quién administra este equipo: los enlaces de esta cuenta y, si está puesto, los del servicio del equipo.
pub(crate) fn controllers(app: &tauri::AppHandle) -> impl Iterator<Item = Link> {
    let mut links = vault(app).links();
    links.extend(service::links());
    links.into_iter().filter(|l| l.role == CONTROLLER)
}

/// Arranca la escucha en segundo plano. Solo abre el puerto mientras el interruptor del equipo esté puesto; si lo
/// tiene otro AdminOps de este equipo (la barra), lo reintenta por si aquel se cierra.
pub fn start(app: tauri::AppHandle) {
    // El tablero de equipos enlazados es cosa de la app entera, no de la barra sola.
    if !crate::rocketplus::rocket_only() && !service::active() {
        board::start(app.clone());
    }
    // Con el enlace del equipo puesto, el puerto es suyo: la app y la barra no lo abren.
    let mine = || accept_on() && (service::active() || !service::wanted());
    std::thread::spawn(move || loop {
        if mine() {
            match TcpListener::bind((Ipv4Addr::UNSPECIFIED, PORT)) {
                Ok(listener) => {
                    ELSEWHERE.store(false, Ordering::SeqCst);
                    LISTENING.store(true, Ordering::SeqCst);
                    log::info!("Enlace entre equipos: escuchando en el puerto {PORT}");
                    serve(listener, vault(&app), Arc::new(AppHost { app: app.clone() }), mine);
                    LISTENING.store(false, Ordering::SeqCst);
                }
                Err(e) => ELSEWHERE.store(e.kind() == std::io::ErrorKind::AddrInUse, Ordering::SeqCst),
            }
        } else {
            ELSEWHERE.store(accept_on() && service::wanted() && service::answering(), Ordering::SeqCst);
        }
        std::thread::sleep(Duration::from_secs(3));
    });
}

// ---------- Comandos ----------

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LinkView {
    id: String,
    name: String,
    /// managed: lo administro yo · controller: me administra él.
    role: String,
    since: u64,
    last_ip: String,
    seen: u64,
    /// Se le conoce la dirección física: se puede encender por la red.
    can_wake: bool,
}

fn view(l: Link) -> LinkView {
    LinkView { can_wake: !l.mac.is_empty(), id: l.id, name: l.name, role: l.role, since: l.since, last_ip: l.last_ip, seen: l.seen }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PendingView {
    token: String,
    name: String,
    code: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LinkStatus {
    accept: bool,
    listening: bool,
    elevated: bool,
    port: u16,
    links: Vec<LinkView>,
    /// Una petición de enlace esperando respuesta en este equipo.
    pending: Option<PendingView>,
}

fn status(app: &tauri::AppHandle) -> LinkStatus {
    let pending = PENDING.lock().unwrap_or_else(|e| e.into_inner()).as_ref().map(|p| PendingView { token: p.token.clone(), name: p.name.clone(), code: p.code.clone() });
    LinkStatus {
        accept: accept_on(),
        listening: LISTENING.load(Ordering::SeqCst) || ELSEWHERE.load(Ordering::SeqCst),
        elevated: crate::elevation::is_elevated(),
        port: PORT,
        links: {
            let mut links = vault(app).links();
            // Quien administra el equipo por su enlace propio también es «quien administra este equipo».
            if !service::active() {
                links.extend(service::links().into_iter().filter(|l| l.role == CONTROLLER));
            }
            links.into_iter().map(view).collect()
        },
        pending,
    }
}

#[tauri::command]
pub fn link_status(app: tauri::AppHandle) -> LinkStatus {
    status(&app)
}

const RULE: &str = "AdminOps (enlace entre equipos)";

fn firewall_script(on: bool) -> String {
    let drop = format!("Get-NetFirewallRule -DisplayName '{RULE}' -ErrorAction SilentlyContinue | Remove-NetFirewallRule -ErrorAction SilentlyContinue\n");
    if on {
        // Solo la red local y nunca en redes públicas.
        format!("{drop}try {{ New-NetFirewallRule -DisplayName '{RULE}' -Direction Inbound -Action Allow -Protocol TCP -LocalPort {PORT} -RemoteAddress LocalSubnet -Profile Private,Domain -ErrorAction Stop | Out-Null; 'ok' }} catch {{ 'sin-regla' }}")
    } else {
        format!("{drop}'ok'")
    }
}

/// «Este equipo se puede administrar desde otro AdminOps». Lo pone un administrador: abre (o cierra) el puerto en el
/// cortafuegos para la red local y deja el interruptor en el registro del equipo, donde los usuarios solo leen.
#[tauri::command(async)]
pub fn link_set_accept(app: tauri::AppHandle, on: bool) -> Result<LinkStatus, String> {
    if !crate::elevation::is_elevated() {
        return Err("Hace falta abrir AdminOps como administrador (modo técnico) para cambiar esto.".into());
    }
    use crate::tweaks::model::{RegData, RegKind};
    let r = crate::ps::powershell_opts(&firewall_script(on), crate::ps::Opts { timeout: Some(Duration::from_secs(60)), task: None })
        .and_then(|out| {
            // Con el cortafuegos de Windows parado (lo lleva otro programa) no hay regla que crear: el puerto lo abre o no ese otro.
            if out.contains("sin-regla") {
                log::warn!("Enlace entre equipos: no se pudo crear la regla del cortafuegos de Windows");
            }
            crate::tweaks::registry::write(ACCEPT_KEY, ACCEPT_VALUE, RegKind::Dword, &RegData::Int(i64::from(on)))
        });
    crate::tweaks::record_app(&app, if on { "Permitir que otro AdminOps de la red administre este equipo" } else { "Dejar de permitir que otro AdminOps administre este equipo" }, &r);
    r?;
    Ok(status(&app))
}

fn addr_of(ip: &str) -> Result<SocketAddr, String> {
    let v4: Ipv4Addr = ip.trim().parse().map_err(|_| "Esa dirección no es válida.".to_string())?;
    if !private_ip(IpAddr::V4(v4)) {
        return Err("Solo se enlaza con equipos de la red local.".into());
    }
    Ok(SocketAddr::from((v4, PORT)))
}

/// Pide el enlace al equipo de esa dirección. Mientras espera, avisa con `link://code` del código a comparar.
#[tauri::command(async)]
pub fn link_pair(app: tauri::AppHandle, ip: String) -> Result<LinkView, String> {
    let addr = addr_of(&ip)?;
    let a = app.clone();
    PAIR_CANCELLED.store(false, Ordering::SeqCst);
    // Con la llave del técnico: si aquel equipo confía en ella (enlace de la empresa), acepta sin que nadie compare.
    let tech = vault(&app).tech();
    let r = pair_as(
        addr,
        &vault(&app),
        &crate::paths::host(),
        tech.as_ref().ok(),
        |name, code| {
            let _ = a.emit("link://code", json!({ "name": name, "code": code }));
        },
        |s| {
            *PAIR_CONN.lock().unwrap_or_else(|e| e.into_inner()) = s.try_clone().ok();
            // Cancelaron antes de que hubiera conexión que cerrar.
            if PAIR_CANCELLED.load(Ordering::SeqCst) {
                let _ = s.shutdown(std::net::Shutdown::Both);
            }
        },
    );
    *PAIR_CONN.lock().unwrap_or_else(|e| e.into_inner()) = None;
    // Sin la llave se enlaza igual con código; pero si no se pudo, que se sepa que tampoco fue con la llave y por qué.
    let r = match (r, &tech) {
        (Err(e), Err(why)) => Err(format!("{e} (Además, este equipo no pudo usar su llave para el enlace de la empresa: {why})")),
        (r, _) => r,
    };
    if let Ok(l) = &r {
        crate::tweaks::record_app(&app, &format!("Enlazar con el equipo «{}» para administrarlo por la red", l.name), &Ok::<(), String>(()));
        let _ = app.emit("link://changed", ());
    }
    r.map(view)
}

/// Deja de esperar al otro equipo.
#[tauri::command]
pub fn link_pair_cancel() {
    PAIR_CANCELLED.store(true, Ordering::SeqCst);
    if let Some(s) = PAIR_CONN.lock().unwrap_or_else(|e| e.into_inner()).take() {
        let _ = s.shutdown(std::net::Shutdown::Both);
    }
}

/// La respuesta de la persona a la petición de enlace que tiene en pantalla.
#[tauri::command]
pub fn link_pair_answer(token: String, accept: bool) {
    answer(&token, accept);
}

/// Quita un enlace. Si es de un equipo que administro y responde, también se quita allí.
#[tauri::command(async)]
pub fn link_remove(app: tauri::AppHandle, id: String, role: String, ip: Option<String>) -> Result<LinkStatus, String> {
    let v = vault(&app);
    if role == MANAGED {
        if let Ok((mut s, _)) = board::reach(&app, &id, ip.as_deref().unwrap_or(""), false) {
            let _ = s.call(&json!({ "do": "unlink" }), Duration::from_secs(10));
        }
    } else if role != CONTROLLER {
        return Err("Enlace desconocido.".into());
    }
    // Un enlace del equipo (no de esta cuenta) se quita de su carpeta.
    if role == CONTROLLER && !v.has(&id, CONTROLLER) && service::links().iter().any(|l| l.id == id && l.role == CONTROLLER) {
        service::forget(&id)?;
    }
    v.remove(&id, &role)?;
    let _ = app.emit("link://changed", ());
    Ok(status(&app))
}

/// Lo que se puede pedir desde la interfaz, y cuánto se espera a cada cosa.
fn wait_for(what: &str) -> Option<Duration> {
    Some(Duration::from_secs(match what {
        "status" | "notice" | "restart" | "restart-cancel" | "help-seen" => 30,
        "tweaks" | "tweak" | "apps" => 180,
        "clean" => 660,
        "review" => 20 * 60,
        "install" => 35 * 60,
        _ => return None,
    }))
}

/// Llega al equipo enlazado (en `ip` o donde esté ahora) o dice por qué no se puede.
fn session(app: &tauri::AppHandle, id: &str, ip: &str) -> Result<Session, String> {
    board::reach(app, id, ip, false).map(|(s, _)| s).map_err(|state| board::why(state).to_string())
}

/// Una orden a un equipo enlazado. Con `job`, lo que tarda va contando por dónde va con `link://progress`.
#[tauri::command(async)]
pub fn link_call(app: tauri::AppHandle, id: String, ip: String, action: Value, job: Option<String>) -> Result<Value, String> {
    let what = text(&action, "do").to_string();
    let cap = wait_for(&what).ok_or("Orden desconocida.")?;
    let r = session(&app, &id, &ip).and_then(|mut s| {
        s.call_with(&action, QUIET.min(cap), cap, &mut |step, secs| {
            if let Some(job) = &job {
                let _ = app.emit("link://progress", json!({ "job": job, "id": id, "step": step, "secs": secs }));
            }
        })
    });
    if !matches!(what.as_str(), "status" | "tweaks" | "apps" | "help-seen") {
        let name = vault(&app).links().into_iter().find(|l| l.id == id && l.role == MANAGED).map(|l| l.name).unwrap_or_default();
        let title = describe(&action);
        // La revisión solo mira: va al historial de ese equipo, no al diario de cambios de este.
        if what != "review" {
            crate::tweaks::record_app(&app, &format!("En el equipo «{name}», por la red: {title}"), &r);
        }
        board::note(&app, &id, &title, &action, &r);
    }
    r
}

/// Manda un archivo al Escritorio de un equipo enlazado: se elige aquí, en el diálogo de Windows. Va contando con
/// `link://file`. Devuelve el nombre con el que quedó allí, o vacío si no se eligió ninguno.
#[tauri::command(async)]
pub fn link_send_file(app: tauri::AppHandle, id: String, ip: String) -> Result<String, String> {
    use tauri_plugin_dialog::DialogExt;
    let Some(path) = app.dialog().file().set_title("Archivo para mandar a ese equipo").blocking_pick_file().and_then(|p| p.into_path().ok()) else {
        return Ok(String::new());
    };
    let a = app.clone();
    let key = id.clone();
    let mut last = Instant::now();
    let _ = app.emit("link://file", json!({ "id": id, "sent": 0, "total": 0 }));
    let r = session(&app, &id, &ip)?.send_file(&path, move |sent, total| {
        if sent == total || last.elapsed() > Duration::from_millis(200) {
            last = Instant::now();
            let _ = a.emit("link://file", json!({ "id": key, "sent": sent, "total": total }));
        }
    });
    let name = vault(&app).links().into_iter().find(|l| l.id == id && l.role == MANAGED).map(|l| l.name).unwrap_or_default();
    crate::tweaks::record_app(&app, &format!("Mandar un archivo al equipo «{name}», por la red"), &r);
    let file = path.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
    board::note(&app, &id, &format!("mandar el archivo «{file}»"), &Value::Null, &r.clone().map(Value::String));
    r
}

#[cfg(test)]
mod tests {
    use super::*;

    fn plain(s: &str) -> Result<String, String> {
        Ok(format!("x{s}"))
    }
    fn unplain(s: &str) -> Result<String, String> {
        s.strip_prefix('x').map(str::to_string).ok_or_else(|| "mal".to_string())
    }

    fn temp(name: &str) -> PathBuf {
        let d = std::env::temp_dir().join(format!("adminops-link-{name}-{}-{}", std::process::id(), random_hex(4)));
        std::fs::create_dir_all(&d).unwrap();
        d
    }

    struct TestHost {
        accept: bool,
        say: bool,
        trusted: Mutex<Option<[u8; 32]>>,
        no_code: AtomicBool,
        asked: AtomicUsize,
        by_key: Mutex<Vec<String>>,
        inbox: PathBuf,
        code: Mutex<String>,
        done: Mutex<Vec<String>>,
    }

    impl Host for TestHost {
        fn accepting(&self) -> bool {
            self.accept
        }
        fn allowed(&self, ip: IpAddr) -> bool {
            ip.is_loopback()
        }
        fn name(&self) -> String {
            "PC-CAJA-02".into()
        }
        fn confirm(&self, _peer: &str, code: &str) -> bool {
            self.asked.fetch_add(1, Ordering::SeqCst);
            *self.code.lock().unwrap() = code.to_string();
            self.say
        }
        fn trusted(&self) -> Option<[u8; 32]> {
            *self.trusted.lock().unwrap()
        }
        fn linked_by_key(&self, peer: &str) {
            self.by_key.lock().unwrap().push(peer.to_string());
        }
        fn by_code(&self) -> bool {
            !self.no_code.load(Ordering::SeqCst)
        }
        fn inbox(&self) -> Option<PathBuf> {
            Some(self.inbox.clone())
        }
        fn act(&self, peer: &Link, action: &Value, progress: &dyn Fn(&str)) -> Result<Value, String> {
            self.done.lock().unwrap().push(format!("{}:{}", peer.name, text(action, "do")));
            match text(action, "do") {
                "status" => Ok(json!({ "name": "PC-CAJA-02" })),
                "steps" => {
                    progress("Paso uno");
                    progress("Paso dos");
                    Ok(json!({ "fin": true }))
                }
                _ => Err("Eso necesita administrador en ese equipo.".into()),
            }
        }
    }

    struct Rig {
        addr: SocketAddr,
        host: Arc<TestHost>,
        server: Vault,
        client: Vault,
        stop: Arc<AtomicBool>,
    }

    impl Drop for Rig {
        fn drop(&mut self) {
            self.stop.store(true, Ordering::SeqCst);
        }
    }

    fn rig(accept: bool, say: bool) -> Rig {
        let dir = temp("rig");
        let host = Arc::new(TestHost { accept, say, trusted: Mutex::new(None), no_code: AtomicBool::new(false), asked: AtomicUsize::new(0), by_key: Mutex::new(vec![]), inbox: dir.join("escritorio"), code: Mutex::new(String::new()), done: Mutex::new(vec![]) });
        std::fs::create_dir_all(&host.inbox).unwrap();
        let server = Vault { file: dir.join("s").join("enlaces.json"), seal: plain, open: unplain };
        let client = Vault { file: dir.join("c").join("enlaces.json"), seal: plain, open: unplain };
        let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).unwrap();
        let addr = listener.local_addr().unwrap();
        let stop = Arc::new(AtomicBool::new(false));
        let (v, h, st) = (server.clone(), host.clone(), stop.clone());
        std::thread::spawn(move || serve(listener, v, h, move || !st.load(Ordering::SeqCst)));
        Rig { addr, host, server, client, stop }
    }

    fn paired(r: &Rig) -> (Link, [u8; 32]) {
        pair(r.addr, &r.client, "PC-TECNICO", |_, _| {}, |_| {}).unwrap();
        let id = r.client.links()[0].id.clone();
        r.client.find(&id, MANAGED).unwrap()
    }

    #[test]
    fn enlazar_ensena_el_mismo_codigo_en_los_dos_y_deja_la_misma_clave() {
        let r = rig(true, true);
        let seen = Mutex::new((String::new(), String::new()));
        let link = pair(r.addr, &r.client, "PC-TECNICO", |name, code| *seen.lock().unwrap() = (name.to_string(), code.to_string()), |_| {}).unwrap();
        let (name, code) = seen.lock().unwrap().clone();
        assert_eq!(name, "PC-CAJA-02");
        assert_eq!(code, *r.host.code.lock().unwrap());
        assert!(code.len() == 7 && code.chars().filter(char::is_ascii_digit).count() == 6, "{code}");
        assert_eq!((link.role.as_str(), link.name.as_str()), (MANAGED, "PC-CAJA-02"));
        let (_, kc) = r.client.find(&link.id, MANAGED).unwrap();
        let (peer, ks) = r.server.find(&r.client.own_id().unwrap(), CONTROLLER).unwrap();
        assert_eq!(kc, ks);
        assert_eq!(peer.name, "PC-TECNICO");
        // La clave pasa por el cifrado del almacén antes de guardarse (aquí, el de mentira de las pruebas).
        assert_eq!(r.client.links()[0].key, plain(&hex(&kc)).unwrap());
    }

    #[test]
    fn con_la_llave_de_la_empresa_se_enlaza_sin_preguntar_y_queda_dicho() {
        // Allí dirían que no: si se enlaza, es por la llave y no porque alguien aceptara.
        let r = rig(true, false);
        let tech = r.client.tech().unwrap();
        *r.host.trusted.lock().unwrap() = Some(PublicKey::from(&tech).to_bytes());
        let link = pair_as(r.addr, &r.client, "PC-TECNICO", Some(&tech), |_, _| {}, |_| {}).unwrap();
        assert_eq!(r.host.asked.load(Ordering::SeqCst), 0);
        assert_eq!(*r.host.by_key.lock().unwrap(), vec!["PC-TECNICO".to_string()]);
        // Y el enlace sirve: las dos partes sacaron la misma clave.
        let (_, key) = r.client.find(&link.id, MANAGED).unwrap();
        let mut s = Session::open(r.addr, &r.client.own_id().unwrap(), key).unwrap();
        assert_eq!(s.call(&json!({ "do": "status" }), Duration::from_secs(5)).unwrap()["name"], "PC-CAJA-02");
        // La llave es siempre la misma en ese equipo.
        assert_eq!(PublicKey::from(&r.client.tech().unwrap()).to_bytes(), PublicKey::from(&tech).to_bytes());
    }

    #[test]
    fn donde_atiende_el_propio_equipo_no_vale_el_codigo_solo_la_llave() {
        // Allí dirían que sí a todo: aun así, sin la llave no se enlaza y ni siquiera se pregunta.
        let r = rig(true, true);
        r.host.no_code.store(true, Ordering::SeqCst);
        let e = pair(r.addr, &r.client, "PC-TECNICO", |_, _| {}, |_| {}).unwrap_err();
        assert!(e.contains("enlace de la empresa"), "{e}");
        assert_eq!(r.host.asked.load(Ordering::SeqCst), 0);
        assert!(r.server.links().is_empty() && r.client.links().is_empty());
        // Con la llave en la que confía, sí.
        let tech = r.client.tech().unwrap();
        *r.host.trusted.lock().unwrap() = Some(PublicKey::from(&tech).to_bytes());
        std::thread::sleep(Duration::from_secs(6));
        pair_as(r.addr, &r.client, "PC-TECNICO", Some(&tech), |_, _| {}, |_| {}).unwrap();
        assert_eq!(r.host.asked.load(Ordering::SeqCst), 0);
    }

    #[test]
    fn pedir_la_llave_a_la_vez_por_primera_vez_da_la_misma() {
        let r = rig(true, true);
        let keys: Vec<[u8; 32]> = std::thread::scope(|s| {
            let hs: Vec<_> = (0..6).map(|_| s.spawn(|| PublicKey::from(&r.client.tech().unwrap()).to_bytes())).collect();
            hs.into_iter().map(|h| h.join().unwrap()).collect()
        });
        assert!(keys.iter().all(|k| *k == keys[0]));
        assert_eq!(PublicKey::from(&r.client.tech().unwrap()).to_bytes(), keys[0]);
    }

    #[test]
    fn la_llave_del_tecnico_no_se_cambia_sola_si_no_se_puede_abrir() {
        let r = rig(true, true);
        let first = PublicKey::from(&r.client.tech().unwrap()).to_bytes();
        // Datos traídos de otro equipo: lo guardado no se abre aquí.
        r.client.edit(|b| b.tech = "roto".into()).unwrap();
        assert!(r.client.tech().is_err());
        r.client.edit(|b| b.tech = String::new()).unwrap();
        assert_ne!(PublicKey::from(&r.client.tech().unwrap()).to_bytes(), first);
    }

    #[test]
    fn una_llave_que_no_es_la_de_confianza_tiene_que_pasar_por_el_codigo() {
        let r = rig(true, false);
        let tech = r.client.tech().unwrap();
        // El equipo confía en otra llave: la de este técnico no le dice nada.
        *r.host.trusted.lock().unwrap() = Some(PublicKey::from(&StaticSecret::random_from_rng(OsRng)).to_bytes());
        assert!(pair_as(r.addr, &r.client, "PC-TECNICO", Some(&tech), |_, _| {}, |_| {}).is_err());
        assert_eq!(r.host.asked.load(Ordering::SeqCst), 1);
        assert!(r.host.by_key.lock().unwrap().is_empty());
        assert!(r.server.links().is_empty());
    }

    #[test]
    fn decir_la_llave_publica_sin_tener_la_privada_no_basta() {
        let r = rig(true, false);
        // El atacante conoce la llave pública del técnico (viaja en la configuración), pero firma con otra.
        let real = StaticSecret::random_from_rng(OsRng);
        *r.host.trusted.lock().unwrap() = Some(PublicKey::from(&real).to_bytes());
        let mut s = connect(r.addr).unwrap();
        let secret = StaticSecret::random_from_rng(OsRng);
        let pub_c = PublicKey::from(&secret).to_bytes();
        let nonce = [7u8; 16];
        let id = "0123456789abcdef0123456789abcdef";
        send_json(&mut s, &json!({ "t": "pair1", "id": id, "name": "PC-TECNICO", "commit": hex(&sha("adminops-compromiso", &[&pub_c, &nonce])) })).unwrap();
        let second = recv_json(&mut s, HANDSHAKE).unwrap();
        let pub_s = unhex32(text(&second, "pub")).unwrap();
        let cross = transcript(&pub_c, &pub_s, &nonce, &Parties { id_c: id, name_c: "PC-TECNICO", id_s: text(&second, "id"), name_s: text(&second, "name") });
        let fake = StaticSecret::random_from_rng(OsRng).diffie_hellman(&PublicKey::from(pub_s));
        send_json(&mut s, &json!({ "t": "pair3", "pub": hex(&pub_c), "nonce": hex(&nonce), "tech": hex(PublicKey::from(&real).as_bytes()), "mac": hex(&sha("adminops-tecnico", &[fake.as_bytes(), &cross])) })).unwrap();
        let fourth = recv_json(&mut s, Duration::from_secs(10)).unwrap();
        assert_eq!(fourth["ok"], false);
        // Cayó en el camino de siempre: se preguntó, y allí dijeron que no.
        assert_eq!(r.host.asked.load(Ordering::SeqCst), 1);
        assert!(r.server.links().is_empty());
    }

    #[test]
    fn si_dicen_que_no_no_queda_enlace_en_ninguno() {
        let r = rig(true, false);
        let e = pair(r.addr, &r.client, "PC-TECNICO", |_, _| {}, |_| {}).unwrap_err();
        assert_eq!(e, "En el otro equipo dijeron que no.");
        assert!(r.client.links().is_empty() && r.server.links().is_empty());
    }

    #[test]
    fn sin_el_interruptor_del_equipo_no_se_enlaza() {
        let r = rig(false, true);
        let e = pair(r.addr, &r.client, "PC-TECNICO", |_, _| {}, |_| {}).unwrap_err();
        assert!(e.contains("no acepta enlaces"), "{e}");
        assert!(r.host.code.lock().unwrap().is_empty());
    }

    #[test]
    fn las_ordenes_van_y_vuelven_y_el_error_llega_tal_cual() {
        let r = rig(true, true);
        let (link, key) = paired(&r);
        let mut s = Session::open(r.addr, &r.client.own_id().unwrap(), key).unwrap();
        assert_eq!(s.call(&json!({ "do": "status" }), Duration::from_secs(5)).unwrap()["name"], "PC-CAJA-02");
        assert_eq!(s.call(&json!({ "do": "tweak" }), Duration::from_secs(5)).unwrap_err(), "Eso necesita administrador en ese equipo.");
        assert_eq!(*r.host.done.lock().unwrap(), vec!["PC-TECNICO:status", "PC-TECNICO:tweak"]);
        assert_eq!(link.last_ip, "127.0.0.1");
    }

    #[test]
    fn sin_enlace_o_con_otra_clave_no_se_obedece() {
        let r = rig(true, true);
        let (_, key) = paired(&r);
        let me = r.client.own_id().unwrap();
        // Un desconocido.
        assert_eq!(Session::open(r.addr, &random_hex(16), key).err().unwrap(), STALE);
        // Dice ser el técnico, pero no tiene su clave: se le corta sin hacer nada.
        let mut bad = Session::open(r.addr, &me, [7u8; 32]).unwrap();
        assert!(bad.call(&json!({ "do": "status" }), Duration::from_secs(5)).is_err());
        assert!(r.host.done.lock().unwrap().is_empty());
    }

    #[test]
    fn una_orden_copiada_no_vale_otra_vez() {
        let r = rig(true, true);
        let (_, key) = paired(&r);
        let me = r.client.own_id().unwrap();
        let mine = random_hex(16);
        let hello = |s: &mut TcpStream| {
            send_json(s, &json!({ "t": "hello", "id": me, "nonce": mine })).unwrap();
            format!("{}{mine}", text(&recv_json(s, HANDSHAKE).unwrap(), "nonce"))
        };
        let mut a = connect(r.addr).unwrap();
        let nonce = hello(&mut a);
        let order = crate::datacrypt::seal(&key, json!({ "dir": "req", "nonce": nonce, "seq": 1, "action": { "do": "status" } }).to_string().as_bytes()).unwrap();
        send(&mut a, &order).unwrap();
        assert!(recv(&mut a, HANDSHAKE).is_ok());
        // La misma, en la misma conversación (ya no toca ese número)…
        send(&mut a, &order).unwrap();
        assert!(recv(&mut a, HANDSHAKE).is_err());
        // …y en otra (el equipo administrado puso otro número de un solo uso).
        let mut b = connect(r.addr).unwrap();
        assert_ne!(hello(&mut b), nonce);
        send(&mut b, &order).unwrap();
        assert!(recv(&mut b, HANDSHAKE).is_err());
        assert_eq!(r.host.done.lock().unwrap().len(), 1);
    }

    #[test]
    fn un_archivo_llega_entero_al_escritorio_sin_pisar_nada() {
        let r = rig(true, true);
        let (_, key) = paired(&r);
        let src = temp("src").join("informe.pdf");
        let data: Vec<u8> = (0..CHUNK * 2 + 777).map(|i| (i % 251) as u8).collect();
        std::fs::write(&src, &data).unwrap();
        std::fs::write(r.host.inbox.join("informe.pdf"), b"el de antes").unwrap();
        let mut s = Session::open(r.addr, &r.client.own_id().unwrap(), key).unwrap();
        let mut steps = 0;
        let name = s.send_file(&src, |_, _| steps += 1).unwrap();
        assert_eq!(name, "informe (2).pdf");
        assert_eq!(steps, 3);
        assert_eq!(std::fs::read(r.host.inbox.join(&name)).unwrap(), data);
        assert_eq!(std::fs::read(r.host.inbox.join("informe.pdf")).unwrap(), b"el de antes");
        assert!(std::fs::read_dir(&r.host.inbox).unwrap().flatten().all(|e| !e.file_name().to_string_lossy().ends_with(".adminops-parte")));
    }

    #[test]
    fn un_archivo_a_medias_no_deja_nada() {
        let r = rig(true, true);
        let (_, key) = paired(&r);
        {
            let mut s = Session::open(r.addr, &r.client.own_id().unwrap(), key).unwrap();
            s.call(&json!({ "do": "file-begin", "name": "a.txt", "size": 10 }), Duration::from_secs(5)).unwrap();
            s.call(&json!({ "do": "file-chunk", "data": b64().encode(b"hola") }), Duration::from_secs(5)).unwrap();
            assert!(s.call(&json!({ "do": "file-chunk", "data": b64().encode(b"demasiado largo") }), Duration::from_secs(5)).is_err());
            assert_eq!(s.call(&json!({ "do": "file-end" }), Duration::from_secs(5)).unwrap_err(), "El archivo llegó incompleto.");
            // Otro, que se corta a la mitad.
            s.call(&json!({ "do": "file-begin", "name": "b.txt", "size": 10 }), Duration::from_secs(5)).unwrap();
        }
        let gone = (0..50).any(|_| {
            std::thread::sleep(Duration::from_millis(100));
            std::fs::read_dir(&r.host.inbox).unwrap().count() == 0
        });
        assert!(gone);
    }

    #[test]
    fn quitar_el_enlace_lo_quita_tambien_alli() {
        let r = rig(true, true);
        let (_, key) = paired(&r);
        let me = r.client.own_id().unwrap();
        Session::open(r.addr, &me, key).unwrap().call(&json!({ "do": "unlink" }), Duration::from_secs(5)).unwrap();
        assert!(r.server.links().is_empty());
        assert_eq!(Session::open(r.addr, &me, key).err().unwrap(), STALE);
    }

    #[test]
    fn nombres_de_archivo_sin_carpetas_ni_trampas() {
        assert_eq!(safe_file_name(r"..\..\Windows\System32\cosa.dll"), "cosa.dll");
        assert_eq!(safe_file_name("../../etc/passwd"), "passwd");
        assert_eq!(safe_file_name("in<for>me: \"final\"?.pdf"), "informe final.pdf");
        assert_eq!(safe_file_name("  .. "), "archivo");
        assert_eq!(safe_file_name("CON.txt"), "_CON.txt");
        assert_eq!(safe_file_name("com1"), "_com1");
        assert_eq!(safe_file_name("comida.txt"), "comida.txt");
        assert_eq!(safe_file_name("Presupuesto año 2026.xlsx"), "Presupuesto año 2026.xlsx");
    }

    #[test]
    fn el_codigo_depende_de_las_dos_claves() {
        let (a, b, n) = ([1u8; 32], [2u8; 32], [3u8; 16]);
        let who = |id_c: &'static str, name_c: &'static str, id_s: &'static str, name_s: &'static str| Parties { id_c, name_c, id_s, name_s };
        let base = who("aa", "PC-TECNICO", "bb", "PC-CAJA");
        let code = sas(&transcript(&a, &b, &n, &base));
        assert_eq!(code, sas(&transcript(&a, &b, &n, &base)));
        // Cambia con cualquiera de las claves, con el número al azar y con quién dice ser cada uno.
        for other in [
            transcript(&a, &[9u8; 32], &n, &base),
            transcript(&[9u8; 32], &b, &n, &base),
            transcript(&a, &b, &[4u8; 16], &base),
            transcript(&a, &b, &n, &who("ab", "PC-TECNICO", "bb", "PC-CAJA")),
            transcript(&a, &b, &n, &who("aa", "PC-OTRO", "bb", "PC-CAJA")),
            transcript(&a, &b, &n, &who("aa", "PC-TECNICO", "bc", "PC-CAJA")),
            transcript(&a, &b, &n, &who("aa", "PC-TECNICO", "bb", "PC-CAJB")),
            // Los campos no se pueden correr de uno a otro.
            transcript(&a, &b, &n, &who("aaP", "C-TECNICO", "bb", "PC-CAJA")),
        ] {
            assert_ne!(transcript(&a, &b, &n, &base), other);
        }
        assert_eq!(clean_name("PC-CAJA<script>\u{7}"), "PC-CAJAscript");
        assert_eq!(clean_name("   "), "Equipo sin nombre");
    }

    #[test]
    fn una_clave_que_no_es_la_del_compromiso_no_llega_a_preguntar() {
        let r = rig(true, true);
        let mut s = connect(r.addr).unwrap();
        let (real, nonce) = ([5u8; 32], [6u8; 16]);
        send_json(&mut s, &json!({ "t": "pair1", "id": random_hex(16), "name": "PC-TECNICO", "commit": hex(&sha("adminops-compromiso", &[&real, &nonce])) })).unwrap();
        assert_eq!(text(&recv_json(&mut s, HANDSHAKE).unwrap(), "t"), "pair2");
        // Visto lo que contestó el otro, manda una clave distinta de la prometida.
        send_json(&mut s, &json!({ "t": "pair3", "pub": hex(&[7u8; 32]), "nonce": hex(&nonce) })).unwrap();
        assert!(recv_json(&mut s, HANDSHAKE).is_err());
        assert!(r.host.code.lock().unwrap().is_empty() && r.server.links().is_empty());
    }

    #[test]
    fn tras_un_no_hay_que_esperar_para_volver_a_pedirlo() {
        let r = rig(true, false);
        assert_eq!(pair(r.addr, &r.client, "PC-TECNICO", |_, _| {}, |_| {}).unwrap_err(), "En el otro equipo dijeron que no.");
        r.host.code.lock().unwrap().clear();
        let again = pair(r.addr, &r.client, "PC-TECNICO", |_, _| {}, |_| {}).unwrap_err();
        assert!(again.contains("espera un minuto"), "{again}");
        // A la persona no le salió nada la segunda vez.
        assert!(r.host.code.lock().unwrap().is_empty());
    }

    #[test]
    fn quitar_el_enlace_alli_corta_la_conversacion_abierta() {
        let r = rig(true, true);
        let (_, key) = paired(&r);
        let me = r.client.own_id().unwrap();
        let mut s = Session::open(r.addr, &me, key).unwrap();
        s.call(&json!({ "do": "status" }), Duration::from_secs(5)).unwrap();
        r.server.remove(&me, CONTROLLER).unwrap();
        assert!(s.call(&json!({ "do": "status" }), Duration::from_secs(5)).is_err());
        assert_eq!(r.host.done.lock().unwrap().len(), 1);
    }

    #[test]
    fn quien_no_termina_su_mensaje_pierde_la_conexion() {
        let r = rig(true, true);
        let mut s = connect(r.addr).unwrap();
        // Promete un mensaje y lo manda a gotas: el plazo es del mensaje entero.
        s.write_all(&1000u32.to_be_bytes()).unwrap();
        let mut buf = [0u8; 4];
        assert!(read_full(&mut s, &mut buf, Instant::now() + HANDSHAKE + Duration::from_secs(5)).is_err());
    }

    #[test]
    fn un_nombre_largo_conserva_su_extension() {
        let long = format!("{}.xlsx", "informe ".repeat(30));
        let name = safe_file_name(&long);
        assert!(name.ends_with(".xlsx") && name.chars().count() <= 120, "{name}");
    }

    #[test]
    fn solo_la_red_local_y_ordenes_de_la_lista() {
        assert!(addr_of("192.168.1.20").is_ok() && addr_of("10.0.0.5").is_ok() && addr_of("169.254.3.4").is_ok());
        assert!(addr_of("8.8.8.8").is_err() && addr_of("127.0.0.1").is_err() && addr_of("pc-caja").is_err());
        for ok in ["status", "clean", "apps", "install", "tweaks", "tweak", "notice", "restart", "restart-cancel"] {
            assert!(wait_for(ok).is_some(), "{ok}");
        }
        for no in ["unlink", "file-begin", "file-chunk", "file-end", "run", ""] {
            assert!(wait_for(no).is_none(), "{no}");
        }
    }

    #[test]
    fn los_ajustes_a_distancia_existen_y_los_primeros_no_piden_administrador() {
        let state = crate::tweaks::TweakState::with_data_dir(temp("ajustes"));
        for id in REMOTE_TWEAKS {
            assert!(state.find(id).is_ok(), "{id}");
        }
        for id in &REMOTE_TWEAKS[..USER_TWEAKS] {
            assert!(!state.find(id).unwrap().needs_admin(), "{id}");
        }
        assert!(state.find(REMOTE_TWEAKS[5]).unwrap().needs_admin());
    }

    #[test]
    fn el_cortafuegos_solo_se_abre_a_la_red_local() {
        let on = firewall_script(true);
        assert!(on.contains("-RemoteAddress LocalSubnet") && on.contains("-Profile Private,Domain") && on.contains("-LocalPort 47815"));
        assert!(!firewall_script(false).contains("New-NetFirewallRule"));
    }

    #[test]
    fn lo_largo_va_contando_por_donde_va() {
        let r = rig(true, true);
        let (link, key) = paired(&r);
        let mut s = Session::open(r.addr, &r.client.own_id().unwrap(), key).unwrap();
        let mut steps = Vec::new();
        let done = s.call_with(&json!({ "do": "steps" }), Duration::from_secs(5), Duration::from_secs(10), &mut |step, _| steps.push(step.to_string())).unwrap();
        assert_eq!(done["fin"], true);
        assert_eq!(steps, ["Paso uno", "Paso dos"]);
        // Y la conversación sigue valiendo para la orden siguiente.
        assert_eq!(s.call(&json!({ "do": "status" }), Duration::from_secs(5)).unwrap()["name"], "PC-CAJA-02");
        let _ = link;
    }

    #[test]
    fn quien_eres_dice_el_identificador_y_sirve_para_reencontrarlo() {
        let r = rig(true, true);
        let (link, _) = paired(&r);
        let (id, name) = who(r.addr, Duration::from_secs(2)).unwrap();
        assert_eq!(id, link.id);
        assert_eq!(name, "PC-CAJA-02");
        let here = [Ipv4Addr::new(127, 0, 0, 3), Ipv4Addr::LOCALHOST];
        assert_eq!(board::find_by_id(&link.id, &here, r.addr.port()), Some(Ipv4Addr::LOCALHOST));
        assert_eq!(board::find_by_id("0123456789abcdef0123456789abcdef", &here, r.addr.port()), None);
        // Donde no hay nadie atendiendo, nadie contesta.
        let empty = TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).unwrap().local_addr().unwrap();
        assert!(who(empty, Duration::from_millis(300)).is_none());
    }

    #[test]
    fn se_recuerda_donde_y_cuando_contesto() {
        let r = rig(true, true);
        let (link, _) = paired(&r);
        r.client.mark(&link.id, MANAGED, "192.168.1.71", Some("AA:BB:CC:00:11:22"));
        let l = r.client.links().into_iter().find(|l| l.id == link.id).unwrap();
        assert_eq!((l.last_ip.as_str(), l.mac.as_str()), ("192.168.1.71", "AA:BB:CC:00:11:22"));
        assert!(l.seen >= link.seen);
    }
}
