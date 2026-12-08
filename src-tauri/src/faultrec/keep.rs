//! Dónde se deja la copia del vídeo al parar de grabar: el Escritorio (de fábrica), Documentos › AdminOps, otra
//! carpeta o ninguna. La grabación sigue siempre en la lista de «Grabar el fallo»; esto solo decide la copia suelta.

use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use std::sync::Mutex;

pub const PLACES: [&str; 4] = ["desktop", "documents", "folder", "none"];

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct KeepSettings {
    /// «desktop», «documents», «folder» o «none».
    pub place: String,
    /// La carpeta elegida (ruta completa); se recuerda aunque ahora se use otro sitio.
    pub folder: Option<String>,
}

impl Default for KeepSettings {
    fn default() -> Self {
        Self { place: "desktop".into(), folder: None }
    }
}

/// La copia que se dejó al parar: el nombre del archivo y dónde («el Escritorio»).
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Default)]
#[serde(rename_all = "camelCase")]
pub struct Copied {
    pub name: String,
    pub place: String,
}

/// Lo guardado, puesto en orden: un sitio desconocido vuelve al Escritorio, y «otra carpeta» sin carpeta también.
pub fn normalize(mut s: KeepSettings) -> KeepSettings {
    s.folder = s.folder.map(|f| f.trim().to_string()).filter(|f| !f.is_empty() && f.chars().count() <= 260 && Path::new(f).is_absolute());
    if !PLACES.contains(&s.place.as_str()) || (s.place == "folder" && s.folder.is_none()) {
        s.place = "desktop".into();
    }
    s
}

static CACHE: Mutex<Option<KeepSettings>> = Mutex::new(None);

fn path(app: &tauri::AppHandle) -> PathBuf {
    crate::paths::machine_data_dir(app).join("grabacion-copia.json")
}

pub fn get(app: &tauri::AppHandle) -> KeepSettings {
    let mut g = CACHE.lock().unwrap_or_else(|e| e.into_inner());
    g.get_or_insert_with(|| normalize(crate::paths::read_json::<KeepSettings>(&path(app)))).clone()
}

pub fn set(app: &tauri::AppHandle, s: KeepSettings) -> Result<KeepSettings, String> {
    let s = normalize(s);
    if s.place == "folder" && !s.folder.as_deref().is_some_and(|f| Path::new(f).is_dir()) {
        return Err("Esa carpeta no existe o no se puede abrir.".into());
    }
    let mut g = CACHE.lock().unwrap_or_else(|e| e.into_inner());
    crate::paths::write_json(&path(app), &s)?;
    *g = Some(s.clone());
    Ok(s)
}

/// La carpeta donde va la copia y cómo se le llama en el aviso. `None`: no se deja copia.
pub fn target(s: &KeepSettings) -> Result<Option<(PathBuf, String)>, String> {
    match s.place.as_str() {
        "none" => Ok(None),
        "documents" => {
            let docs = crate::bartools::shell_folder("Personal", "Documents").ok_or("No se encontró la carpeta Documentos.")?;
            let dir = docs.join("AdminOps");
            std::fs::create_dir_all(&dir).map_err(|e| format!("No se pudo crear Documentos › AdminOps: {e}."))?;
            Ok(Some((dir, "Documentos › AdminOps".into())))
        }
        "folder" => {
            let dir = PathBuf::from(s.folder.as_deref().unwrap_or_default());
            if !dir.is_dir() {
                return Err("La carpeta elegida para las grabaciones ya no está.".into());
            }
            Ok(Some((dir, "la carpeta elegida".into())))
        }
        _ => {
            let desk = crate::bartools::shell_folder("Desktop", "Desktop").ok_or("No se encontró la carpeta del Escritorio.")?;
            Ok(Some((desk, "el Escritorio".into())))
        }
    }
}

/// «48 s», «1 min 05 s».
pub fn length_label(secs: u32) -> String {
    if secs < 60 {
        format!("{secs} s")
    } else {
        format!("{} min {:02} s", secs / 60, secs % 60)
    }
}

/// «0,4 MB», «12 MB».
pub fn size_label(bytes: u64) -> String {
    let mb = bytes as f64 / 1_048_576.0;
    if mb < 10.0 {
        format!("{mb:.1} MB").replace('.', ",")
    } else {
        format!("{mb:.0} MB")
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn s(place: &str, folder: Option<&str>) -> KeepSettings {
        KeepSettings { place: place.into(), folder: folder.map(String::from) }
    }

    #[test]
    fn de_fabrica_va_al_escritorio() {
        assert_eq!(KeepSettings::default().place, "desktop");
        assert_eq!(normalize(serde_json::from_str::<KeepSettings>("{}").unwrap()).place, "desktop");
        assert_eq!(normalize(s("lo-que-sea", None)).place, "desktop");
    }

    #[test]
    fn otra_carpeta_necesita_una_ruta_completa() {
        assert_eq!(normalize(s("folder", None)).place, "desktop");
        assert_eq!(normalize(s("folder", Some("  "))).place, "desktop");
        assert_eq!(normalize(s("folder", Some("videos"))).place, "desktop");
        let ok = normalize(s("folder", Some(r" D:\Soporte\Videos ")));
        assert_eq!((ok.place.as_str(), ok.folder.as_deref()), ("folder", Some(r"D:\Soporte\Videos")));
        // La carpeta se recuerda aunque ahora se use otro sitio.
        assert_eq!(normalize(s("none", Some(r"D:\Soporte"))).folder.as_deref(), Some(r"D:\Soporte"));
    }

    #[test]
    fn sin_copia_no_hay_carpeta_y_la_que_falta_se_dice() {
        assert_eq!(target(&s("none", None)), Ok(None));
        let gone = std::env::temp_dir().join(format!("adminops-no-existe-{}", std::process::id()));
        assert!(target(&s("folder", Some(&gone.to_string_lossy()))).is_err());
        let here = std::env::temp_dir();
        let (dir, place) = target(&s("folder", Some(&here.to_string_lossy()))).unwrap().unwrap();
        assert_eq!((dir, place.as_str()), (here, "la carpeta elegida"));
    }

    #[test]
    fn duracion_y_tamano() {
        assert_eq!(length_label(48), "48 s");
        assert_eq!(length_label(65), "1 min 05 s");
        assert_eq!(size_label(400_000), "0,4 MB");
        assert_eq!(size_label(12 * 1_048_576), "12 MB");
    }
}
