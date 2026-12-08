//! Iconos de los programas instalados, pedidos por nombre (Instalar, Desinstalar y Actualizar).
//!
//! La ventana solo manda nombres: las rutas de los iconos salen del registro de Windows, nunca de la
//! interfaz. Un programa que no está instalado no tiene icono aquí; la interfaz pone entonces el de su
//! juego de iconos o la inicial.

use std::collections::HashMap;
use std::sync::{LazyLock, Mutex};
use std::time::{Duration, Instant};

/// Cada cuánto se vuelve a leer del registro qué hay instalado.
const SOURCES_TTL: Duration = Duration::from_secs(60);
/// Tope de nombres por petición y de letras por nombre: lo que cabe en una pantalla, con margen.
const MAX_NAMES: usize = 400;
const MAX_NAME_LEN: usize = 200;

/// Un programa instalado: las palabras de su nombre y de dónde sale su icono.
type Source = (Vec<String>, String);

/// Cuándo se leyeron y qué programas instalados había.
type Read = Option<(Instant, Vec<Source>)>;
static SOURCES: LazyLock<Mutex<Read>> = LazyLock::new(|| Mutex::new(None));
/// Iconos ya sacados, por ruta. `None`: ese archivo no dio icono.
static ICONS: LazyLock<Mutex<HashMap<String, Option<String>>>> = LazyLock::new(|| Mutex::new(HashMap::new()));

/// Las palabras de un nombre, en minúsculas: «7-Zip 26.04 (x64)» → 7, zip, 26, 04, x64.
pub fn tokens(name: &str) -> Vec<String> {
    name.to_lowercase().split(|c: char| !c.is_alphanumeric()).filter(|t| !t.is_empty()).map(String::from).collect()
}

/// Palabras que un instalador añade al nombre sin que sea otro programa: versión, arquitectura, idioma.
fn is_suffix_word(t: &str) -> bool {
    t.chars().any(|c| c.is_ascii_digit())
        || matches!(
            t,
            "x64" | "x86" | "bit" | "bits" | "version" | "user" | "system" | "machine" | "installer" | "setup" | "stable" | "release" | "es" | "en" | "us" | "mx" | "edition" | "desktop" | "app" | "for" | "windows"
        )
}

/// Cuántas palabras de más lleva `have` respecto a `want`, si es el mismo programa. `None`: es otro.
/// «Opera» no es «Opera GX», ni «Mozilla Firefox» es «Mozilla Firefox ESR»: lo que sobra tiene que ser versión,
/// arquitectura o idioma. Delante se admite el «Microsoft» que algunos nombres llevan y otros no.
fn extra_words(want: &[String], have: &[String]) -> Option<usize> {
    if want.is_empty() {
        return None;
    }
    let have = if have.first().is_some_and(|t| t == "microsoft") && want.first().is_some_and(|t| t != "microsoft") { &have[1..] } else { have };
    if have.len() < want.len() || have[..want.len()] != *want {
        return None;
    }
    let rest = &have[want.len()..];
    rest.iter().all(|t| is_suffix_word(t)).then_some(rest.len())
}

/// La ruta del icono del programa instalado que corresponde a `name`; entre varios, el de nombre más parecido.
pub fn best_match<'a>(name: &str, installed: &'a [Source]) -> Option<&'a str> {
    let want = tokens(name);
    installed.iter().filter_map(|(have, path)| extra_words(&want, have).map(|extra| (extra, path.as_str()))).min_by_key(|(extra, _)| *extra).map(|(_, p)| p)
}

fn sources() -> Vec<Source> {
    let mut guard = SOURCES.lock().unwrap_or_else(|e| e.into_inner());
    if let Some((at, list)) = guard.as_ref() {
        if at.elapsed() < SOURCES_TTL {
            return list.clone();
        }
    }
    let list: Vec<Source> = crate::programs::icon_sources().into_iter().map(|(name, path)| (tokens(&name), path)).collect();
    *guard = Some((Instant::now(), list.clone()));
    list
}

fn icon_of(path: &str) -> Option<String> {
    if let Some(hit) = ICONS.lock().unwrap_or_else(|e| e.into_inner()).get(path) {
        return hit.clone();
    }
    let url = crate::netusage::icon_url_any(path);
    ICONS.lock().unwrap_or_else(|e| e.into_inner()).insert(path.to_string(), url.clone());
    url
}

fn icons_for(names: Vec<String>) -> HashMap<String, String> {
    let installed = sources();
    let mut out = HashMap::new();
    for name in names.into_iter().take(MAX_NAMES).filter(|n| n.len() <= MAX_NAME_LEN) {
        if let Some(url) = best_match(&name, &installed).and_then(icon_of) {
            out.insert(name, url);
        }
    }
    out
}

/// El icono (PNG en base 64) de cada programa de la lista que esté instalado. Los que faltan no vienen.
#[tauri::command]
pub async fn program_icons(names: Vec<String>) -> HashMap<String, String> {
    tauri::async_runtime::spawn_blocking(move || icons_for(names)).await.unwrap_or_default()
}

// ---------- Apps de Windows (Bloatware): su logo viene en un PNG dentro del paquete ----------

const APPX_REPOSITORY: &str = r"Software\Classes\Local Settings\Software\Microsoft\Windows\CurrentVersion\AppModel\Repository\Packages";
/// Un logo de app mide pocos KB; más que esto no es un logo.
const MAX_LOGO_BYTES: u64 = 300 * 1024;

/// El logo pequeño que declara el manifiesto del paquete: `Square44x44Logo="Assets\Logo.png"`.
pub fn manifest_logo(manifest: &str) -> Option<String> {
    let at = manifest.find("Square44x44Logo=\"")? + "Square44x44Logo=\"".len();
    let rest = &manifest[at..];
    let logo = &rest[..rest.find('"')?];
    // Dentro del paquete y nada más: ni rutas absolutas ni subir de carpeta.
    (!logo.is_empty() && !logo.contains("..") && !logo.contains(':') && !logo.starts_with('\\') &&!logo.starts_with('/')).then(|| logo.to_string())
}

/// Las variantes del logo que Windows guarda, de la mejor a la peor para pintarlo a 20–40 px sobre cualquier fondo.
pub fn logo_variants(logo: &str) -> Vec<String> {
    let (stem, ext) = logo.rsplit_once('.').unwrap_or((logo, "png"));
    ["targetsize-48_altform-unplated", "targetsize-48", "targetsize-32_altform-unplated", "scale-200", "targetsize-32", "scale-100"]
        .iter()
        .map(|v| format!("{stem}.{v}.{ext}"))
        .chain(std::iter::once(logo.to_string()))
        .collect()
}

/// `Microsoft.BingNews` solo: letras, números, punto y guion. Es lo que se busca en el registro.
fn valid_package(name: &str) -> bool {
    !name.is_empty() && name.len() <= 120 && name.chars().all(|c| c.is_ascii_alphanumeric() || c == '.' || c == '-')
}

#[cfg(windows)]
fn appx_roots() -> Vec<(String, String)> {
    use winreg::enums::{HKEY_CURRENT_USER, KEY_READ};
    use winreg::RegKey;
    let Ok(repo) = RegKey::predef(HKEY_CURRENT_USER).open_subkey_with_flags(APPX_REPOSITORY, KEY_READ) else { return Vec::new() };
    repo.enum_keys()
        .filter_map(Result::ok)
        .filter_map(|full| {
            let root: String = repo.open_subkey_with_flags(&full, KEY_READ).ok()?.get_value("PackageRootFolder").ok()?;
            Some((full, root))
        })
        .collect()
}

#[cfg(not(windows))]
fn appx_roots() -> Vec<(String, String)> {
    Vec::new()
}

fn appx_logo(root: &str) -> Option<String> {
    let dir = std::path::Path::new(root);
    let manifest = std::fs::read_to_string(dir.join("AppxManifest.xml")).ok()?;
    let logo = manifest_logo(&manifest)?;
    let file = logo_variants(&logo).into_iter().map(|v| dir.join(v)).find(|p| p.is_file())?;
    if std::fs::metadata(&file).ok()?.len() > MAX_LOGO_BYTES {
        return None;
    }
    let bytes = std::fs::read(&file).ok()?;
    use base64::Engine;
    Some(format!("data:image/png;base64,{}", base64::engine::general_purpose::STANDARD.encode(bytes)))
}

fn appx_icons_for(packages: Vec<String>) -> HashMap<String, String> {
    let roots = appx_roots();
    let mut out = HashMap::new();
    for pkg in packages.into_iter().take(MAX_NAMES).filter(|p| valid_package(p)) {
        let prefix = format!("{}_", pkg.to_lowercase());
        let Some((_, root)) = roots.iter().find(|(full, _)| full.to_lowercase().starts_with(&prefix)) else { continue };
        let cached = ICONS.lock().unwrap_or_else(|e| e.into_inner()).get(root).cloned();
        let url = match cached {
            Some(hit) => hit,
            None => {
                let url = appx_logo(root);
                ICONS.lock().unwrap_or_else(|e| e.into_inner()).insert(root.clone(), url.clone());
                url
            }
        };
        if let Some(url) = url {
            out.insert(pkg, url);
        }
    }
    out
}

/// El logo de cada app de Windows de la lista (por nombre de paquete) que esté instalada para este usuario.
#[tauri::command]
pub async fn appx_icons(packages: Vec<String>) -> HashMap<String, String> {
    tauri::async_runtime::spawn_blocking(move || appx_icons_for(packages)).await.unwrap_or_default()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn installed(names: &[&str]) -> Vec<Source> {
        names.iter().map(|n| (tokens(n), format!("C:\\{n}.exe"))).collect()
    }

    #[test]
    fn el_nombre_del_catalogo_encuentra_al_instalado_con_version() {
        let list = installed(&["7-Zip 26.04 (x64)", "Mozilla Firefox (x64 es-ES)", "VLC media player", "Microsoft Visual Studio Code (User)"]);
        assert_eq!(best_match("7-Zip", &list), Some("C:\\7-Zip 26.04 (x64).exe"));
        assert_eq!(best_match("Mozilla Firefox", &list), Some("C:\\Mozilla Firefox (x64 es-ES).exe"));
        assert_eq!(best_match("VLC media player", &list), Some("C:\\VLC media player.exe"));
        assert_eq!(best_match("Visual Studio Code", &list), Some("C:\\Microsoft Visual Studio Code (User).exe"));
    }

    #[test]
    fn otro_programa_con_el_mismo_principio_no_vale() {
        let list = installed(&["Opera GX Stable 105.0", "Mozilla Firefox ESR (x64 es-ES)", "Python Launcher"]);
        assert_eq!(best_match("Opera", &list), None);
        assert_eq!(best_match("Mozilla Firefox", &list), None);
        assert_eq!(best_match("Python 3.12", &list), None);
        assert_eq!(best_match("", &list), None);
    }

    #[test]
    fn entre_varios_gana_el_mas_parecido() {
        let list = installed(&["Git version 2.44.0", "Git"]);
        assert_eq!(best_match("Git", &list), Some("C:\\Git.exe"));
    }

    #[test]
    fn el_logo_del_manifiesto_y_sus_variantes() {
        let m = r#"<uap:VisualElements DisplayName="Noticias" Square150x150Logo="Assets\Med.png" Square44x44Logo="Assets\AppList.png" BackgroundColor="transparent">"#;
        assert_eq!(manifest_logo(m).as_deref(), Some(r"Assets\AppList.png"));
        let v = logo_variants(r"Assets\AppList.png");
        assert_eq!(v.first().map(String::as_str), Some(r"Assets\AppList.targetsize-48_altform-unplated.png"));
        assert_eq!(v.last().map(String::as_str), Some(r"Assets\AppList.png"));
        // Nada que salga del paquete.
        assert_eq!(manifest_logo(r#"Square44x44Logo="..\..\otro.png""#), None);
        assert_eq!(manifest_logo(r#"Square44x44Logo="C:\otro.png""#), None);
        assert_eq!(manifest_logo("<Package/>"), None);
    }

    #[test]
    fn solo_nombres_de_paquete() {
        assert!(valid_package("Microsoft.BingNews"));
        assert!(!valid_package(r"..\Otro"));
        assert!(!valid_package("a*"));
        assert!(!valid_package(""));
    }
}
