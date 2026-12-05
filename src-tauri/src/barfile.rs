//! Un archivo soltado en el cohete: qué le pasa. Qué programa lo tiene abierto (con `filelocks`), si está solo en
//! OneDrive o también en el equipo, cuánto ocupa y su ruta sin el nombre de usuario. Solo mira: liberarlo (cerrar
//! el programa que lo tiene) va por `close_holder`, como en «Archivos en uso».

use serde::Serialize;

#[derive(Serialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct BarFile {
    pub name: String,
    /// La ruta para enseñar, sin el nombre de usuario.
    pub shown: String,
    pub dir: bool,
    /// Tamaño en bytes (los archivos; una carpeta no se mide aquí).
    pub size: Option<u64>,
    /// Dónde está de verdad, en palabras.
    pub place: String,
    /// "local" · "both" (en el equipo y en OneDrive) · "cloud" (solo en OneDrive: abrirlo lo descarga).
    pub where_kind: &'static str,
    /// Los programas de este equipo que lo tienen abierto.
    pub holders: Vec<crate::filelocks::Holder>,
    /// Lo tienen abierto desde otros equipos (carpeta compartida de este equipo).
    pub network: usize,
}

const ATTR_OFFLINE: u32 = 0x1000;
const ATTR_PINNED: u32 = 0x8_0000;
const ATTR_RECALL_ON_OPEN: u32 = 0x4_0000;
const ATTR_RECALL_ON_DATA_ACCESS: u32 = 0x40_0000;

/// ¿Está dentro de una carpeta de OneDrive (personal o de empresa)?
pub fn in_onedrive(path: &str) -> bool {
    // Solo las carpetas: un archivo que se llame «OneDrive…» no cuenta.
    let parts: Vec<&str> = path.split(['\\', '/']).collect();
    parts[..parts.len().saturating_sub(1)].iter().any(|p| p.to_ascii_lowercase().starts_with("onedrive"))
}

/// Dónde está, por sus atributos: solo en la nube, en la nube y en el equipo, o solo en el equipo.
pub fn place_of(path: &str, attrs: u32) -> (&'static str, &'static str) {
    if attrs & (ATTR_RECALL_ON_DATA_ACCESS | ATTR_RECALL_ON_OPEN | ATTR_OFFLINE) != 0 {
        return ("cloud", "Solo en OneDrive: no ocupa espacio en el equipo y se descarga al abrirlo");
    }
    if in_onedrive(path) {
        return ("both", if attrs & ATTR_PINNED != 0 { "En OneDrive y siempre en el equipo" } else { "En el equipo y en OneDrive" });
    }
    ("local", "Solo en este equipo")
}

#[cfg(windows)]
fn attributes(meta: &std::fs::Metadata) -> u32 {
    use std::os::windows::fs::MetadataExt;
    meta.file_attributes()
}

#[cfg(not(windows))]
fn attributes(_: &std::fs::Metadata) -> u32 {
    0
}

#[tauri::command(async)]
pub fn bar_file_info(path: String) -> Result<BarFile, String> {
    let path = crate::filelocks::normalize(&path)?;
    // symlink_metadata: no abre el archivo, así uno que solo está en OneDrive no se descarga por mirarlo.
    let meta = std::fs::symlink_metadata(&path).map_err(|_| "No se encuentra ese archivo: ¿se movió o era de una unidad que ya no está?".to_string())?;
    let (where_kind, place) = place_of(&path, attributes(&meta));
    let name = std::path::Path::new(&path).file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_else(|| path.clone());
    // Quién lo tiene: si falla (sin permisos para mirar), se dice que no se sabe en vez de cortar todo.
    let (holders, network) = match crate::filelocks::file_holders(path.clone()) {
        Ok(r) => (r.local, r.network.len()),
        Err(_) => (Vec::new(), 0),
    };
    Ok(BarFile {
        name,
        shown: crate::escalate::scrub(&path),
        dir: meta.is_dir(),
        size: (!meta.is_dir()).then_some(meta.len()),
        place: place.into(),
        where_kind,
        holders,
        network,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn where_a_file_really_is() {
        assert_eq!(place_of(r"C:\Users\ana\OneDrive - Empresa\Nómina.xlsx", ATTR_RECALL_ON_DATA_ACCESS).0, "cloud");
        assert_eq!(place_of(r"C:\Users\ana\OneDrive\Nómina.xlsx", 0).0, "both");
        assert_eq!(place_of(r"C:\Users\ana\OneDrive\Nómina.xlsx", ATTR_PINNED).1, "En OneDrive y siempre en el equipo");
        assert_eq!(place_of(r"D:\Datos\Nómina.xlsx", 0).0, "local");
        // Un archivo que se llama así no es una carpeta de OneDrive.
        assert!(!in_onedrive(r"C:\Users\ana\Documentos\OneDrive notas.txt"));
        assert!(in_onedrive(r"C:\Users\ana\OneDrive - Empresa\Informe.docx"));
    }
}
