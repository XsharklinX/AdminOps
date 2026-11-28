//! Esquema declarativo de un ajuste ("tweak"). Los ajustes viven en
//! `src-tauri/tweaks/*.toml` y se incrustan en el binario al compilar.
//!
//! Un ajuste combina cualquier número de acciones de registro y de servicio
//! (que el motor sabe detectar, respaldar y revertir solo) y, como vía de
//! escape, un script de PowerShell con `detect`/`apply`/`revert` o `run`.

use serde::{Deserialize, Serialize};

#[derive(Deserialize, Serialize, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Debug)]
#[serde(rename_all = "lowercase")]
pub enum Risk {
    Low,
    Medium,
    High,
}

#[derive(Deserialize, Serialize, Clone, Copy, PartialEq, Eq, Debug, Default)]
#[serde(rename_all = "lowercase")]
pub enum Kind {
    /// Estado persistente que se puede activar y desactivar.
    #[default]
    Toggle,
    /// Tarea puntual (limpiar, vaciar caché…). No tiene estado ni se deshace.
    Action,
}

#[derive(Deserialize, Clone, Debug)]
#[serde(untagged)]
pub enum RegData {
    Int(i64),
    Str(String),
}

#[derive(Deserialize, Clone, Copy, Debug)]
#[serde(rename_all = "lowercase")]
pub enum RegKind {
    Dword,
    Qword,
    String,
    Expand,
}

#[derive(Deserialize, Clone, Debug)]
pub struct RegistryAction {
    /// Ruta completa, p. ej. `HKLM\SOFTWARE\Policies\...` o `HKCU\Software\...`.
    pub path: String,
    pub name: String,
    #[serde(rename = "type")]
    pub kind: RegKind,
    pub value: RegData,
    /// Valor de fábrica de Windows. Si falta, revertir sin historial borra el valor.
    #[serde(default)]
    pub default: Option<RegData>,
}

#[derive(Deserialize, Serialize, Clone, Copy, PartialEq, Eq, Debug)]
#[serde(rename_all = "lowercase")]
pub enum Startup {
    Automatic,
    Delayed,
    Manual,
    Disabled,
}

#[derive(Deserialize, Clone, Debug)]
pub struct ServiceAction {
    pub name: String,
    pub startup: Startup,
    /// Tipo de inicio de fábrica, usado si no hay copia de seguridad.
    pub default: Startup,
    /// Detener el servicio al aplicar (además de cambiar su inicio).
    #[serde(default)]
    pub stop: bool,
}

#[derive(Deserialize, Clone, Debug, Default)]
pub struct ScriptAction {
    /// Debe imprimir `True` si el ajuste ya está aplicado.
    pub detect: Option<String>,
    /// Su última línea de salida se guarda y `revert` la recibe como `$Previous`.
    pub apply: Option<String>,
    /// `$Previous` es `$null` si se revierte sin historial.
    pub revert: Option<String>,
    /// Para `kind = "action"`: lo que se ejecuta. Su última línea se muestra al usuario.
    pub run: Option<String>,
}

#[derive(Deserialize, Clone, Debug)]
pub struct Tweak {
    pub id: String,
    pub name: String,
    pub description: String,
    pub category: String,
    pub risk: Risk,
    #[serde(default)]
    pub kind: Kind,
    /// Aviso visible (efectos secundarios, ediciones de Windows donde no aplica…).
    #[serde(default)]
    pub note: Option<String>,
    #[serde(default)]
    pub reboot: bool,
    /// Cuánto tarda, para decirlo antes de pulsar («unos 15 min»). Sin esto: al momento si solo toca el registro o
    /// servicios, «unos segundos» si lleva script.
    #[serde(default)]
    pub eta: Option<String>,
    /// Lo que cierra o corta mientras se hace («cierra las carpetas abiertas», «corta la red unos segundos»).
    #[serde(default)]
    pub closes: Option<String>,
    #[serde(default)]
    pub min_build: u32,
    #[serde(default)]
    pub max_build: Option<u32>,
    /// Límite en segundos para sus scripts (0 = sin límite; el usuario puede cancelar).
    /// Por defecto 120 s en ajustes y 900 s en tareas.
    #[serde(default)]
    pub timeout: Option<u64>,
    /// Forzar que requiera admin (para scripts; registro HKLM y servicios lo infieren solos).
    #[serde(default)]
    pub admin: bool,
    /// Qué mide al ejecutarse (`espacio`, `cola`, `ping`, `servicio:<nombre>`…): se lee antes y
    /// después y el aviso dice la diferencia. Ver `measure.rs`. Sin esto, no se mide nada.
    #[serde(default)]
    pub measure: Option<String>,
    #[serde(default)]
    pub registry: Vec<RegistryAction>,
    #[serde(default)]
    pub service: Vec<ServiceAction>,
    #[serde(default)]
    pub script: Option<ScriptAction>,
}

impl Tweak {
    pub fn needs_admin(&self) -> bool {
        self.admin
            || !self.service.is_empty()
            || self.registry.iter().any(|r| !r.path.to_ascii_uppercase().starts_with("HKCU"))
    }

    /// Cambia algo del usuario (HKCU o los `$User…` de los scripts), no del equipo.
    pub fn is_user_scoped(&self) -> bool {
        let user_text = |s: &Option<String>| s.as_deref().is_some_and(|t| t.contains("$User") || t.to_ascii_uppercase().contains("HKCU"));
        self.registry.iter().any(|r| r.path.to_ascii_uppercase().starts_with("HKCU"))
            || self.script.as_ref().is_some_and(|s| user_text(&s.detect) || user_text(&s.apply) || user_text(&s.revert))
    }

    pub fn supported_on(&self, build: u32) -> bool {
        build >= self.min_build && self.max_build.is_none_or(|max| build <= max)
    }
}

#[derive(Deserialize)]
pub struct CatalogFile {
    pub tweak: Vec<Tweak>,
}
