//! Navegador secuestrado: lista las extensiones de Chrome, Edge y Brave del usuario con la sesión abierta (de dónde
//! vinieron y qué permisos tienen), el buscador predeterminado y la página de inicio, y marca lo sospechoso.
//!
//! Todo sale de los archivos de preferencias de cada perfil (`Preferences` y `Secure Preferences`), que se leen y
//! **nunca se editan**: Chrome y Edge les ponen una firma y descartan lo que se toque a mano. Los arreglos son:
//! quitar una extensión (cerrando antes el navegador y borrando su carpeta; las que impone una directiva no se tocan)
//! y restablecer buscador e inicio con el propio navegador (`chrome://settings/resetProfileSettings`).

use crate::fixes::browsers::{self, CHROMIUM};
use crate::tweaks::journal::Op;
use crate::tweaks::TweakState;
use serde::Serialize;
use serde_json::Value;
use std::path::Path;
use tauri::State;

#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct BrowserExt {
    pub browser: String,
    pub profile: String,
    pub id: String,
    pub name: String,
    /// Cómo llegó al navegador, en palabras.
    pub install: String,
    pub from_store: bool,
    /// La impone una directiva (de la empresa, o puesta por un programa): no se quita desde aquí.
    pub by_policy: bool,
    pub enabled: bool,
    /// Permisos amplios, en palabras.
    pub broad: Vec<String>,
    pub suspicious: bool,
    /// Por qué es sospechosa.
    pub why: Vec<String>,
}

#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct BrowserSearch {
    pub browser: String,
    pub profile: String,
    /// Dónde busca (el servidor de su dirección); vacío = el de fábrica del navegador.
    pub search_host: String,
    pub search_odd: bool,
    /// Servidores de la página de inicio y de las páginas que abre al arrancar (sin las propias del navegador).
    pub start_hosts: Vec<String>,
    pub start_odd: bool,
}

#[derive(Serialize, Debug, Default)]
#[serde(rename_all = "camelCase")]
pub struct BrowserAudit {
    pub extensions: Vec<BrowserExt>,
    pub searches: Vec<BrowserSearch>,
    /// El equipo lo gestiona una empresa (dominio o MDM): las directivas son normales.
    pub managed: bool,
    /// Navegadores encontrados.
    pub browsers: Vec<String>,
}

/// Palabras de nombres que no dicen nada («PDF Converter», «New Tab», «Search Tools»…): el truco de las extensiones de
/// adware es llamarse como una función y no como una marca.
const GENERIC_WORDS: &[&str] = &[
    "converter", "convert", "pdf", "search", "tab", "coupon", "deal", "shopping", "helper", "tools", "toolbar", "free", "download", "saver", "weather", "maps", "player", "manager", "viewer", "editor", "assistant", "booster", "cleaner", "protect", "secure", "extension", "addon", "app",
];

/// ¿El nombre es genérico? Vacío o igual al identificador, o hecho de palabras corrientes y pocas.
pub(crate) fn generic_name(name: &str, id: &str) -> bool {
    let n = name.trim().to_lowercase();
    if n.is_empty() || n == id.to_lowercase() || n.starts_with("__msg_") {
        return true;
    }
    let words: Vec<&str> = n.split(|c: char| !c.is_alphanumeric()).filter(|w| !w.is_empty()).collect();
    !words.is_empty() && words.len() <= 4 && words.iter().any(|w| GENERIC_WORDS.contains(w))
}

/// Los permisos amplios que lleva, en palabras. `perms`: la unión de permisos de la API y de sitios.
pub(crate) fn broad_permissions(perms: &[String]) -> Vec<String> {
    let has = |p: &str| perms.iter().any(|x| x.eq_ignore_ascii_case(p));
    let all_sites = ["<all_urls>", "*://*/*", "http://*/*", "https://*/*", "*://*/", "http://*/", "https://*/"].iter().any(|p| has(p));
    let mut out = Vec::new();
    if all_sites {
        out.push("lee y cambia todas las páginas que abres".to_string());
    }
    if has("tabs") {
        out.push("ve todas tus pestañas y sus direcciones".to_string());
    }
    if has("webRequest") || has("webRequestBlocking") {
        out.push("ve (y puede cambiar) lo que envía y recibe el navegador".to_string());
    }
    out
}

/// De dónde viene una extensión, según el código `location` de Chrome.
pub(crate) fn install_text(location: i64, from_store: bool) -> &'static str {
    match location {
        1 if from_store => "De la tienda del navegador",
        1 => "Instalada por la persona, pero no viene de la tienda",
        2 | 6 => "La puso un programa",
        3 => "La puso un programa (por el registro de Windows)",
        4 => "Cargada a mano (modo desarrollador)",
        7 | 9 => "La impone una directiva",
        8 => "Cargada desde la línea de comandos",
        _ => "De origen desconocido",
    }
}

fn strings(v: Option<&Value>) -> Vec<String> {
    v.and_then(Value::as_array).map(|a| a.iter().filter_map(|x| x.as_str().map(String::from)).collect()).unwrap_or_default()
}

/// Permisos de una extensión: los activos (`active_permissions`) o, si no constan, los de su manifest.
pub(crate) fn permissions_of(entry: &Value) -> Vec<String> {
    let mut p: Vec<String> = Vec::new();
    for key in ["api", "explicit_host", "scriptable_host"] {
        p.extend(strings(entry.pointer(&format!("/active_permissions/{key}"))));
    }
    if p.is_empty() {
        p.extend(strings(entry.pointer("/manifest/permissions")));
        p.extend(strings(entry.pointer("/manifest/host_permissions")));
    }
    p
}

/// Una extensión del mapa `extensions.settings`, o `None` si es un componente del propio navegador.
pub(crate) fn audit_extension(browser: &str, profile: &str, id: &str, entry: &Value, name_fallback: Option<String>, managed: bool, forced: bool) -> Option<BrowserExt> {
    let location = entry.get("location").and_then(Value::as_i64).unwrap_or(1);
    // Componentes del propio navegador y apuntes sin datos de una extensión que ya no está.
    if matches!(location, 5 | 10) || (entry.get("manifest").is_none() && entry.get("location").is_none()) {
        return None;
    }
    let from_store = entry.get("from_webstore").and_then(Value::as_bool).unwrap_or(false);
    let mut name = entry.pointer("/manifest/name").and_then(Value::as_str).unwrap_or("").to_string();
    if name.is_empty() || name.starts_with("__MSG_") {
        name = name_fallback.unwrap_or_default();
    }
    let by_policy = matches!(location, 7 | 9) || forced;
    let disabled = entry.get("state").and_then(Value::as_i64) == Some(0) || entry.get("disable_reasons").is_some_and(|r| r.as_i64().is_some_and(|n| n != 0) || r.as_array().is_some_and(|a| !a.is_empty()));
    let broad = broad_permissions(&permissions_of(entry));

    let mut why = Vec::new();
    // Una directiva en un equipo de empresa es lo normal; en uno que no lo es, es el truco del adware.
    if by_policy && !managed {
        why.push("la impone una directiva y este equipo no es de una empresa".to_string());
    } else if !by_policy && !from_store {
        why.push(match location {
            2 | 3 | 6 => "la puso un programa, no la persona".to_string(),
            4 | 8 => "cargada a mano, sin pasar por la tienda".to_string(),
            _ => "no viene de la tienda del navegador".to_string(),
        });
    }
    if !broad.is_empty() && generic_name(&name, id) {
        why.push("tiene permisos amplios y un nombre que no dice qué hace".to_string());
    }
    let shown = if name.is_empty() { id.to_string() } else { name };
    Some(BrowserExt {
        browser: browser.into(),
        profile: profile.into(),
        id: id.into(),
        name: shown,
        install: install_text(location, from_store).into(),
        from_store,
        by_policy,
        enabled: !disabled,
        broad,
        suspicious: !why.is_empty(),
        why,
    })
}

fn pointer_str<'a>(prefs: &'a Value, secure: &'a Value, path: &str) -> Option<&'a str> {
    prefs.pointer(path).or_else(|| secure.pointer(path)).and_then(Value::as_str).filter(|s| !s.is_empty())
}

/// El buscador y el inicio de un perfil.
pub(crate) fn audit_search(browser: &str, profile: &str, prefs: &Value, secure: &Value) -> BrowserSearch {
    let url = pointer_str(prefs, secure, "/default_search_provider_data/template_url_data/url").unwrap_or("");
    let host = if url.is_empty() { String::new() } else { browsers::host_of(url) };
    let mut starts: Vec<String> = Vec::new();
    let newtab = prefs.get("homepage_is_newtabpage").and_then(Value::as_bool).unwrap_or(true);
    if !newtab {
        starts.extend(pointer_str(prefs, secure, "/homepage").map(String::from));
    }
    if prefs.pointer("/session/restore_on_startup").and_then(Value::as_i64) == Some(4) {
        starts.extend(strings(prefs.pointer("/session/startup_urls")));
    }
    let mut start_hosts: Vec<String> = starts
        .iter()
        .filter(|u| !u.is_empty() && !["chrome://", "edge://", "about:", "brave://"].iter().any(|p| u.starts_with(p)))
        .map(|u| browsers::host_of(u))
        .filter(|h| !h.is_empty())
        .collect();
    start_hosts.sort();
    start_hosts.dedup();
    BrowserSearch {
        browser: browser.into(),
        profile: profile.into(),
        search_odd: !url.is_empty() && !browsers::known_engine(url),
        start_odd: start_hosts.iter().any(|h| !browsers::known_engine(&format!("https://{h}/"))),
        search_host: host,
        start_hosts,
    }
}

/// Identificadores que una directiva instala a la fuerza (`ExtensionInstallForcelist`, valores «id;url»).
fn forced_ids(policy_key: &str) -> Vec<String> {
    use crate::tweaks::registry;
    let mut out = Vec::new();
    for hive in ["HKLM", "HKCU"] {
        let key = format!(r"{hive}\{policy_key}\ExtensionInstallForcelist");
        for (_, raw) in registry::values(&key) {
            if let Some(v) = registry::raw_to_string(&raw) {
                out.push(v.split(';').next().unwrap_or("").trim().to_string());
            }
        }
    }
    out
}

pub(crate) fn valid_profile(p: &str) -> bool {
    p == "Default" || p.strip_prefix("Profile ").is_some_and(|n| !n.is_empty() && n.len() <= 3 && n.chars().all(|c| c.is_ascii_digit()))
}

/// Los identificadores de extensión de Chrome: 32 letras de la «a» a la «p».
pub(crate) fn valid_ext_id(id: &str) -> bool {
    id.len() == 32 && id.chars().all(|c| ('a'..='p').contains(&c))
}

#[tauri::command(async)]
pub fn browser_audit() -> Result<BrowserAudit, String> {
    let Some(d) = crate::target_user::user_dirs() else { return Err("No se encuentra el perfil del usuario.".into()) };
    let managed = browsers::managed_machine();
    let mut out = BrowserAudit { managed, ..Default::default() };
    for (browser, data, _, policy) in CHROMIUM {
        let root = d.local_app_data.join(data);
        let Ok(rd) = std::fs::read_dir(&root) else { continue };
        let forced = forced_ids(policy);
        let mut dirs: Vec<_> = rd.flatten().filter(|e| valid_profile(&e.file_name().to_string_lossy())).collect();
        dirs.sort_by_key(|e| e.file_name());
        for e in dirs {
            let profile = e.file_name().to_string_lossy().into_owned();
            let dir = e.path();
            let prefs = browsers::read_json(&dir.join("Preferences"));
            let secure = browsers::read_json(&dir.join("Secure Preferences"));
            if prefs.is_null() && secure.is_null() {
                continue;
            }
            if !out.browsers.iter().any(|b| b == browser) {
                out.browsers.push(browser.to_string());
            }
            out.searches.push(audit_search(browser, &profile, &prefs, &secure));
            let mut seen: Vec<String> = Vec::new();
            for src in [&secure, &prefs] {
                let Some(map) = src.pointer("/extensions/settings").and_then(Value::as_object) else { continue };
                for (id, entry) in map {
                    if seen.contains(id) {
                        continue;
                    }
                    seen.push(id.clone());
                    let fallback = browsers::manifest_name(&dir, id);
                    if let Some(x) = audit_extension(browser, &profile, id, entry, fallback, managed, forced.iter().any(|f| f == id)) {
                        out.extensions.push(x);
                    }
                }
            }
        }
    }
    // Lo sospechoso primero, y dentro de cada grupo por navegador y nombre.
    out.extensions.sort_by(|a, b| b.suspicious.cmp(&a.suspicious).then_with(|| a.browser.cmp(&b.browser)).then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase())));
    Ok(out)
}

/// Quita una extensión: cierra el navegador y borra la carpeta de la extensión en ese perfil. No toca los archivos de
/// preferencias. Las que impone una directiva se dejan y se explica por qué.
#[tauri::command(async)]
pub fn browser_remove_extension(browser: String, profile: String, id: String, tweaks: State<'_, TweakState>) -> Result<String, String> {
    let Some((name, data, exe, policy)) = CHROMIUM.iter().find(|(b, _, _, _)| *b == browser) else { return Err("Navegador no válido.".into()) };
    if !valid_profile(&profile) || !valid_ext_id(&id) {
        return Err("Extensión no válida.".into());
    }
    let d = crate::target_user::user_dirs().ok_or("No se encuentra el perfil del usuario.")?;
    let dir = d.local_app_data.join(data).join(&profile);
    if !dir.join("Preferences").is_file() {
        return Err("No se encuentra ese perfil del navegador.".into());
    }
    let secure = browsers::read_json(&dir.join("Secure Preferences"));
    let prefs = browsers::read_json(&dir.join("Preferences"));
    let entry = secure.pointer(&format!("/extensions/settings/{id}")).or_else(|| prefs.pointer(&format!("/extensions/settings/{id}"))).ok_or("Esa extensión ya no está en el perfil.")?;
    let location = entry.get("location").and_then(Value::as_i64).unwrap_or(1);
    if matches!(location, 5 | 10) {
        return Err("Esa extensión es parte del propio navegador: no se quita.".into());
    }
    if matches!(location, 7 | 9) || forced_ids(policy).contains(&id) {
        let who = if browsers::managed_machine() { "Es de tu empresa: quítala desde quien administra los equipos." } else { "Este equipo no es de una empresa, así que la puso un programa: usa «Quitar las directivas» en Solucionar problemas → Navegador." };
        return Err(format!("Esa extensión la impone una directiva y desde aquí no se toca. {who}"));
    }
    let label = entry.pointer("/manifest/name").and_then(Value::as_str).filter(|n| !n.is_empty() && !n.starts_with("__MSG_")).map(String::from).or_else(|| browsers::manifest_name(&dir, &id)).unwrap_or_else(|| id.clone());
    let ext_dir = dir.join("Extensions").join(&id);
    let r = (|| {
        // Antes de cerrar nada: si algo del camino es un enlace, no se toca.
        refuse_links(&d.local_app_data, &ext_dir)?;
        close_browser_of_session_user(exe)?;
        std::thread::sleep(std::time::Duration::from_millis(1500));
        remove_extension_dir(&d.local_app_data, &ext_dir)
    })();
    tweaks.record(Op::Run, &format!("{name}: quitar la extensión «{label}»"), &r);
    r?;
    Ok(format!("Extensión «{label}» quitada de {name}. Abre {name} y mira en Extensiones: si todavía sale, pulsa «Quitar» ahí."))
}

/// Cierra el navegador del usuario con la sesión abierta, no el de todos: elevado, `taskkill /IM` mataría también el
/// de otras cuentas con sesión en el equipo (y el del técnico). Sin elevar, Windows ya solo deja cerrar los propios.
fn close_browser_of_session_user(exe: &str) -> Result<(), String> {
    if !crate::elevation::is_elevated() && crate::target_user::hkcu_redirect().is_none() {
        let _ = crate::ps::exec("taskkill.exe", &["/IM", exe, "/F"]);
        return Ok(());
    }
    let account = crate::target_user::account_name().ok_or("No se pudo saber quién tiene la sesión abierta, así que no se cierra el navegador de nadie. Cierra el navegador a mano y vuelve a intentarlo.")?;
    let filter = format!("USERNAME eq {account}");
    let _ = crate::ps::exec("taskkill.exe", &["/FI", &filter, "/IM", exe, "/F"]);
    Ok(())
}

#[cfg(windows)]
fn is_link(p: &Path) -> Option<bool> {
    use std::os::windows::fs::MetadataExt;
    const FILE_ATTRIBUTE_REPARSE_POINT: u32 = 0x400;
    std::fs::symlink_metadata(p).ok().map(|m| m.file_attributes() & FILE_ATTRIBUTE_REPARSE_POINT != 0)
}

#[cfg(not(windows))]
fn is_link(p: &Path) -> Option<bool> {
    std::fs::symlink_metadata(p).ok().map(|m| m.file_type().is_symlink())
}

/// ¿Alguna carpeta entre `base` (sin contarla) y `target` (contándola) es un enlace o una unión? Lo que no existe
/// corta el camino (no hay nada debajo que borrar).
fn link_on_the_way(base: &Path, target: &Path) -> bool {
    let Ok(rest) = target.strip_prefix(base) else { return true };
    let mut cur = base.to_path_buf();
    for c in rest.components() {
        cur.push(c);
        match is_link(&cur) {
            Some(true) => return true,
            Some(false) => {}
            None => return false,
        }
    }
    false
}

fn refuse_links(base: &Path, ext_dir: &Path) -> Result<(), String> {
    if link_on_the_way(base, ext_dir) {
        return Err("La carpeta de la extensión (o una de las de encima, hasta el perfil del navegador) es un enlace a otro sitio: no se borra nada desde aquí. Quítala desde Extensiones en el propio navegador.".into());
    }
    Ok(())
}

/// Borra la carpeta de una extensión (sin seguir enlaces: ni ella, ni Extensions, ni las de encima hasta la carpeta
/// local del usuario, `base`, pueden serlo). Que no exista ya no es un fallo.
fn remove_extension_dir(base: &Path, ext_dir: &Path) -> Result<(), String> {
    refuse_links(base, ext_dir)?;
    if is_link(ext_dir).is_none() {
        return Ok(());
    }
    std::fs::remove_dir_all(ext_dir).map_err(|e| format!("No se pudo borrar la carpeta de la extensión (¿sigue abierto el navegador?): {e}"))
}

/// Abre el restablecimiento del propio navegador (lo soportado para el buscador y el inicio).
#[tauri::command(async)]
pub fn browser_open_reset(browser: String) -> Result<String, String> {
    if !CHROMIUM.iter().any(|(b, _, _, _)| *b == browser) {
        return Err("Navegador no válido.".into());
    }
    browsers::reset(&browser)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn nombres_genericos() {
        assert!(generic_name("PDF Converter Pro", "x"));
        assert!(generic_name("New Tab", "x"));
        assert!(generic_name("", "abc"));
        assert!(generic_name("abc", "ABC"));
        assert!(generic_name("Free Search Tools", "x"));
        assert!(!generic_name("uBlock Origin", "x"));
        assert!(!generic_name("Bitwarden - Gestor de contraseñas para empresas y familias", "x"));
        assert!(!generic_name("Grammarly", "x"));
    }

    #[test]
    fn permisos_amplios() {
        let p = |v: &[&str]| v.iter().map(|s| s.to_string()).collect::<Vec<_>>();
        assert!(broad_permissions(&p(&["storage", "alarms"])).is_empty());
        assert_eq!(broad_permissions(&p(&["<all_urls>"])).len(), 1);
        assert_eq!(broad_permissions(&p(&["tabs", "webRequest", "https://*/*"])).len(), 3);
        assert_eq!(broad_permissions(&p(&["https://ejemplo.com/*"])).len(), 0);
    }

    fn entry(location: i64, store: bool, name: &str, perms: &[&str]) -> Value {
        json!({ "location": location, "from_webstore": store, "manifest": { "name": name }, "active_permissions": { "api": perms, "explicit_host": [] } })
    }

    #[test]
    fn marca_las_sospechosas() {
        let id = "a".repeat(32);
        let audit = |e: &Value, managed, forced| audit_extension("Chrome", "Default", &id, e, None, managed, forced).unwrap();
        // De la tienda, nombre claro: bien aunque pida permisos.
        assert!(!audit(&entry(1, true, "uBlock Origin", &["tabs", "webRequest"]), false, false).suspicious);
        // De la tienda pero genérica y con permisos amplios: sospechosa.
        let x = audit(&entry(1, true, "PDF Converter", &["tabs"]), false, false);
        assert!(x.suspicious && x.why.len() == 1 && x.broad.len() == 1);
        // Puesta por un programa, fuera de la tienda.
        let y = audit(&entry(3, false, "Algo", &[]), false, false);
        assert!(y.suspicious && y.why[0].contains("programa"));
        // Impuesta por directiva: normal en una empresa, sospechosa si no lo es.
        let z = entry(7, true, "Antivirus Web", &[]);
        assert!(!audit(&z, true, false).suspicious);
        assert!(audit(&z, false, false).suspicious);
        assert!(audit(&z, false, false).by_policy);
        // Forzada por la lista de directivas aunque su código diga otra cosa.
        assert!(audit(&entry(1, true, "Otra", &[]), true, true).by_policy);
        // Componentes del navegador: no salen.
        assert!(audit_extension("Chrome", "Default", &id, &entry(5, false, "Chrome PDF", &[]), None, false, false).is_none());
    }

    #[test]
    fn nombre_del_manifest_si_las_preferencias_no_lo_dicen() {
        let id = "b".repeat(32);
        let e = json!({ "location": 1, "from_webstore": true, "manifest": { "name": "__MSG_appName__" } });
        let x = audit_extension("Edge", "Profile 1", &id, &e, Some("Mi extensión".into()), false, false).unwrap();
        assert_eq!(x.name, "Mi extensión");
        let sin = audit_extension("Edge", "Profile 1", &id, &e, None, false, false).unwrap();
        assert_eq!(sin.name, id);
    }

    #[test]
    fn buscador_e_inicio() {
        let prefs = json!({
            "default_search_provider_data": { "template_url_data": { "url": "https://search-nova.xyz/?q={searchTerms}" } },
            "homepage": "https://inicio-raro.example/", "homepage_is_newtabpage": false,
            "session": { "restore_on_startup": 4, "startup_urls": ["https://inicio-raro.example/", "chrome://newtab"] }
        });
        let s = audit_search("Chrome", "Default", &prefs, &Value::Null);
        assert!(s.search_odd && s.start_odd);
        assert_eq!(s.search_host, "search-nova.xyz");
        assert_eq!(s.start_hosts, vec!["inicio-raro.example"]);
        // De fábrica: sin buscador propio y con la página nueva: nada raro.
        let limpio = audit_search("Edge", "Default", &json!({}), &json!({}));
        assert!(!limpio.search_odd && !limpio.start_odd && limpio.search_host.is_empty() && limpio.start_hosts.is_empty());
        // Google y Bing no se marcan.
        let g = json!({ "default_search_provider_data": { "template_url_data": { "url": "https://www.google.com/search?q={searchTerms}" } } });
        assert!(!audit_search("Chrome", "Default", &g, &Value::Null).search_odd);
        // La página de inicio solo cuenta si no es la pestaña nueva.
        let h = json!({ "homepage": "https://inicio-raro.example/", "homepage_is_newtabpage": true });
        assert!(!audit_search("Chrome", "Default", &h, &Value::Null).start_odd);
    }

    #[test]
    fn solo_perfiles_e_identificadores_validos() {
        assert!(valid_profile("Default") && valid_profile("Profile 12"));
        assert!(!valid_profile("Profile ") && !valid_profile("..") && !valid_profile(r"Default\..\x") && !valid_profile("Profile 1x"));
        assert!(valid_ext_id(&"p".repeat(32)));
        assert!(!valid_ext_id("short") && !valid_ext_id(&"q".repeat(32)) && !valid_ext_id(&format!("{}..", "a".repeat(30))));
    }

    #[test]
    fn borrar_una_extension_que_no_existe_no_falla() {
        let base = std::env::temp_dir().join(format!("adminops-ext-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&base);
        let dir = base.join("Default").join("Extensions").join("x");
        assert!(remove_extension_dir(&base, &dir).is_ok());
        std::fs::create_dir_all(dir.join("1.0")).unwrap();
        std::fs::write(dir.join("1.0").join("manifest.json"), "{}").unwrap();
        assert!(remove_extension_dir(&base, &dir).is_ok());
        assert!(!dir.exists());
        let _ = std::fs::remove_dir_all(&base);
    }

    /// Una unión en el camino (aquí, «Extensions» apunta a otra carpeta): no se borra nada de la de destino.
    #[cfg(windows)]
    #[test]
    fn con_un_enlace_en_el_camino_no_se_borra_nada() {
        let base = std::env::temp_dir().join(format!("adminops-ext-link-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&base);
        let fuera = base.join("fuera");
        std::fs::create_dir_all(fuera.join("x")).unwrap();
        std::fs::write(fuera.join("x").join("importante.txt"), "no borrar").unwrap();
        std::fs::create_dir_all(base.join("perfil").join("Default")).unwrap();
        let ext = base.join("perfil").join("Default").join("Extensions");
        let ok = std::process::Command::new("cmd").args(["/c", "mklink", "/J"]).arg(&ext).arg(&fuera).output().is_ok_and(|o| o.status.success());
        if !ok {
            eprintln!("no se pudo crear la unión de prueba; se salta");
            let _ = std::fs::remove_dir_all(&base);
            return;
        }
        let target = ext.join("x");
        assert!(remove_extension_dir(&base.join("perfil"), &target).is_err());
        assert!(fuera.join("x").join("importante.txt").is_file());
        let _ = std::fs::remove_dir(&ext);
        let _ = std::fs::remove_dir_all(&base);
    }
}
