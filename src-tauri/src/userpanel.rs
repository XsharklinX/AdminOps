//! Qué ve el usuario de este equipo en su Panel (modo usuario): herramientas, arreglos rápidos y los
//! «Programas de la oficina» que puede instalar. Lo decide el técnico en Ajustes → Modo usuario.
//!
//! Vive en ProgramData, igual para todos los usuarios del equipo, como la barra de los usuarios
//! (`rocketbar::bar_set_user_tools`). Cualquiera lo lee; solo el técnico (elevado) lo cambia.

use serde::{Deserialize, Serialize};

/// Las herramientas que el Panel del usuario sabe mostrar, en su orden de fábrica.
pub const TOOLS: [&str; 7] = ["rec", "clip", "speed", "note", "help", "teams", "mail"];
/// Los arreglos rápidos del Panel del usuario: todos funcionan sin administrador.
pub const FIXES: [&str; 4] = ["space", "dns", "explorer", "printer"];
/// Tope de «Programas de la oficina»: una pantalla, no un catálogo entero.
const MAX_APPS: usize = 60;

#[derive(Serialize, Deserialize, Clone, Debug, Default, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct UserPanel {
    /// Herramientas a la vista, en orden. `None`: todas las de fábrica.
    pub tools: Option<Vec<String>>,
    /// Arreglos rápidos a la vista. `None`: todos.
    pub fixes: Option<Vec<String>>,
    /// Esconde «¿Qué le pasa al equipo?» (los problemas más comunes).
    pub hide_symptoms: bool,
    /// Esconde la tarjeta «Datos de este equipo».
    pub hide_data: bool,
    /// Programas de la oficina: ids del catálogo que el usuario puede instalar por su cuenta.
    pub apps: Vec<String>,
}

fn file() -> Option<std::path::PathBuf> {
    std::env::var_os("ProgramData").map(|p| std::path::PathBuf::from(p).join("AdminOps").join("panel-usuarios.json"))
}

/// Una lista sin repetidos y solo con valores conocidos.
fn subset(list: &[String], known: &[&str]) -> bool {
    let mut seen = std::collections::HashSet::new();
    list.iter().all(|t| known.contains(&t.as_str()) && seen.insert(t))
}

/// Lo que se puede guardar: herramientas y arreglos conocidos, y programas que están en el catálogo.
pub fn valid(p: &UserPanel, in_catalog: impl Fn(&str) -> bool) -> bool {
    let mut seen = std::collections::HashSet::new();
    p.tools.as_deref().is_none_or(|t| subset(t, &TOOLS)) && p.fixes.as_deref().is_none_or(|f| subset(f, &FIXES)) && p.apps.len() <= MAX_APPS && p.apps.iter().all(|a| in_catalog(a) && seen.insert(a))
}

/// Lo guardado, o lo de fábrica si no hay nada o el archivo no vale (dañado, o con algo que esta versión no conoce).
pub fn load() -> UserPanel {
    file()
        .and_then(|f| std::fs::read(f).ok())
        .and_then(|b| serde_json::from_slice::<UserPanel>(&b).ok())
        .filter(|p| valid(p, crate::apps::in_catalog))
        .unwrap_or_default()
}

/// Qué ve el usuario en su Panel en este equipo.
#[tauri::command(async)]
pub fn user_panel_get() -> UserPanel {
    load()
}

/// Ajustes → Modo usuario. Lo de fábrica (todo a la vista, sin programas) borra el archivo.
#[tauri::command(async)]
pub fn user_panel_set(panel: UserPanel) -> Result<(), String> {
    // Es el Panel de todos los usuarios del equipo: lo decide el técnico.
    if !crate::elevation::is_elevated() {
        return Err("Hace falta modo técnico (administrador) para esto.".into());
    }
    if !valid(&panel, crate::apps::in_catalog) {
        return Err("Hay algo en la lista que esta versión de AdminOps no conoce.".into());
    }
    let f = file().ok_or("No se encuentra la carpeta de datos de programas (ProgramData).")?;
    if panel == UserPanel::default() {
        return match std::fs::remove_file(&f) {
            Err(e) if e.kind() != std::io::ErrorKind::NotFound => Err(e.to_string()),
            _ => Ok(()),
        };
    }
    crate::paths::write_json(&f, &panel).map_err(|e| format!("No se pudo guardar el Panel de los usuarios: {e}"))
}

/// Con la configuración de la empresa: el Panel de los usuarios que traía el archivo. Sin modo técnico no se toca
/// (es de todos los usuarios del equipo) y se dice, en vez de fallar toda la importación.
pub fn import(panel: UserPanel) -> Option<String> {
    match user_panel_set(panel) {
        Ok(()) => None,
        Err(e) => Some(format!("El Panel de los usuarios no se cambió: {e}")),
    }
}

/// Lo que respondió winget cuando el programa pide administrador (o no tiene instalador para un usuario).
pub const NEEDS_ADMIN: &str = "Este programa necesita administrador para instalarse: pídeselo a tu técnico.";

/// winget terminó mal por falta de permisos, o no hay instalador que sirva sin administrador.
pub fn needs_admin(code: Option<i64>, out: &str) -> bool {
    // 0x8A150056 el instalador pide administrador · 0x8A150010 no hay instalador aplicable ·
    // 0x8A15010B/0x8A150109 se canceló o se denegó la elevación · 1925/1603/5 de los .msi y .exe.
    const CODES: [i64; 8] = [-1978335146, -1978335216, -1978334965, -1978334967, 1925, 1603, 5, 740];
    let l = out.to_lowercase();
    code.is_some_and(|c| CODES.contains(&c)) || l.contains("administrador") || l.contains("administrator") || l.contains("elevat") || l.contains("0x80070005") || l.contains("access is denied") || l.contains("acceso denegado")
}

/// «Programas de la oficina»: el usuario instala uno de los que eligió su técnico. Solo esos, y sin pedir
/// administrador: si el programa lo necesita, no sale la ventana de Windows; se le dice que lo pida.
#[tauri::command(async)]
pub fn user_app_install(app: tauri::AppHandle, id: String, state: tauri::State<'_, crate::tweaks::TweakState>) -> Result<String, String> {
    if !load().apps.contains(&id) {
        return Err("Ese programa no está en la lista de tu técnico.".into());
    }
    let name = crate::apps::catalog_name(&id).unwrap_or_else(|| id.clone());
    let r = crate::apps::install_for_user(&app, &id, &name);
    state.record(crate::tweaks::journal::Op::Run, &format!("Instalar {name}"), &r);
    r
}

#[cfg(test)]
mod tests {
    use super::*;

    fn known(id: &str) -> bool {
        matches!(id, "Zoom.Zoom" | "7zip.7zip")
    }

    #[test]
    fn de_fabrica_todo_a_la_vista() {
        let p = UserPanel::default();
        assert!(p.tools.is_none() && p.fixes.is_none() && !p.hide_symptoms && !p.hide_data && p.apps.is_empty());
        assert!(valid(&p, known));
    }

    #[test]
    fn solo_lo_que_se_conoce_y_sin_repetir() {
        let ok = UserPanel { tools: Some(vec!["clip".into(), "rec".into()]), fixes: Some(vec![]), apps: vec!["Zoom.Zoom".into()], ..Default::default() };
        assert!(valid(&ok, known));
        assert!(!valid(&UserPanel { tools: Some(vec!["cmd".into()]), ..Default::default() }, known));
        assert!(!valid(&UserPanel { tools: Some(vec!["rec".into(), "rec".into()]), ..Default::default() }, known));
        assert!(!valid(&UserPanel { fixes: Some(vec!["sfc".into()]), ..Default::default() }, known));
        assert!(!valid(&UserPanel { apps: vec!["Otro.Programa".into()], ..Default::default() }, known));
        assert!(!valid(&UserPanel { apps: vec!["Zoom.Zoom".into(), "Zoom.Zoom".into()], ..Default::default() }, known));
    }

    #[test]
    fn reconoce_cuando_el_programa_pide_administrador() {
        assert!(needs_admin(Some(-1978335146), ""));
        assert!(needs_admin(Some(1603), ""));
        assert!(needs_admin(Some(1), "The installer requires administrator privileges"));
        assert!(needs_admin(None, "Acceso denegado."));
        assert!(!needs_admin(Some(0), "Instalado correctamente"));
        assert!(!needs_admin(Some(-1978335212), "No se encontró ningún paquete"));
    }

    #[test]
    fn un_archivo_viejo_o_con_campos_de_menos_se_lee() {
        let p: UserPanel = serde_json::from_str(r#"{"hideData":true}"#).unwrap();
        assert!(p.hide_data && p.tools.is_none() && p.apps.is_empty());
    }
}
