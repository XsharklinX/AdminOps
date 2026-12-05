//! Detectar, aplicar y revertir ajustes. Sin estado: el diario y la política
//! de puntos de restauración viven en `mod.rs`.

use super::journal::Backup;
use super::model::{Kind, RegData, Startup, Tweak};
use super::{registry, service};
use crate::ps;
use crate::task::Task;
use serde::Serialize;
use std::time::Duration;

const DETECT_TIMEOUT: Duration = Duration::from_secs(30);

/// Límite de un script del ajuste: el declarado en el catálogo (`timeout`,
/// 0 = sin límite) o 2 min para ajustes y 15 min para tareas.
fn timeout_of(t: &Tweak) -> Option<Duration> {
    match t.timeout {
        Some(0) => None,
        Some(s) => Some(Duration::from_secs(s)),
        None if t.kind == Kind::Action => Some(Duration::from_secs(15 * 60)),
        None => Some(ps::DEFAULT_TIMEOUT),
    }
}

/// Ejecuta un script del catálogo con las variables del usuario destino
/// (`$UserTemp`, `$UserHive`…) y el límite y la cancelación de la tarea.
fn run_script(body: &str, task: Option<&Task>, timeout: Option<Duration>) -> Result<String, String> {
    let script = format!("{}{body}", crate::target_user::script_prelude());
    match task {
        // Con tarea: PowerShell reutilizable en modo trabajo (cancelable, ver pspool).
        Some(task) => ps::powershell_job(&script, task.opts(timeout)),
        None => ps::powershell_opts(&script, ps::Opts { timeout, task: None }),
    }
}

#[derive(Serialize, Clone, Copy, PartialEq, Eq, Debug)]
#[serde(rename_all = "camelCase")]
pub enum Status {
    Applied,
    NotApplied,
    /// Solo parte de las acciones coinciden (alguien cambió algo a mano, o una actualización lo revirtió).
    Partial,
    /// Los servicios que toca no existen en este equipo.
    Unavailable,
    /// No se pudo determinar (falló el script de detección).
    Unknown,
    /// Tarea puntual, sin estado.
    Action,
}

fn script_true(out: &str) -> bool {
    out.lines().last().is_some_and(|l| l.trim().eq_ignore_ascii_case("true"))
}

pub fn detect(t: &Tweak) -> Status {
    if t.kind == Kind::Action {
        return Status::Action;
    }
    let mut checks: Vec<bool> = t.registry.iter().map(registry::is_applied).collect();
    for s in &t.service {
        if let Some(current) = service::startup(&s.name) {
            checks.push(current == s.startup);
        }
    }
    if let Some(script) = t.script.as_ref().and_then(|s| s.detect.as_deref()) {
        match run_script(script, None, Some(DETECT_TIMEOUT)) {
            Ok(out) => checks.push(script_true(&out)),
            Err(_) => return Status::Unknown,
        }
    }
    match (checks.is_empty(), checks.iter().filter(|&&c| c).count()) {
        (true, _) if !t.service.is_empty() => Status::Unavailable,
        (true, _) => Status::Unknown,
        (_, 0) => Status::NotApplied,
        (_, n) if n == checks.len() => Status::Applied,
        _ => Status::Partial,
    }
}

/// Aplica el ajuste. Si algo falla a mitad, deshace lo ya hecho antes de devolver el error.
pub fn apply(t: &Tweak, task: Option<&Task>) -> Result<Vec<Backup>, String> {
    let mut done: Vec<Backup> = Vec::new();
    let result = (|| {
        for r in &t.registry {
            done.push(Backup::Registry {
                path: r.path.clone(),
                name: r.name.clone(),
                previous: registry::read_raw(&r.path, &r.name),
            });
            registry::write(&r.path, &r.name, r.kind, &r.value)?;
        }
        for s in &t.service {
            let Some(current) = service::startup(&s.name) else { continue };
            let was_running = service::is_running(&s.name);
            service::set_startup(&s.name, s.startup)?;
            done.push(Backup::Service { name: s.name.clone(), startup: current, was_running });
            if s.stop {
                service::stop(&s.name);
            }
        }
        if let Some(script) = t.script.as_ref().and_then(|s| s.apply.as_deref()) {
            let out = run_script(script, task, timeout_of(t)).map_err(|e| format!("Script: {e}"))?;
            let previous = out.lines().last().map(|l| l.trim().to_string()).filter(|l| !l.is_empty());
            done.push(Backup::Script { previous });
        }
        Ok(())
    })();

    match result {
        Ok(()) => Ok(done),
        Err(e) => {
            // `Backup::Script` solo se añade si el script tuvo éxito, así que esto
            // restaura únicamente el registro y los servicios ya tocados.
            let _ = restore(Some(t), &done, None);
            Err(e)
        }
    }
}

/// Restaura un conjunto de copias guardadas en el diario. `t` es el ajuste del
/// catálogo que las generó, si lo hay (cambios de Inicio o apps no tienen).
pub fn restore(t: Option<&Tweak>, backups: &[Backup], task: Option<&Task>) -> Result<(), String> {
    let mut errors = Vec::new();
    for b in backups.iter().rev() {
        let r = match b {
            Backup::Registry { path, name, previous: Some(raw) } => registry::write_raw(path, name, raw),
            Backup::Registry { path, name, previous: None } => registry::delete(path, name),
            Backup::Service { name, startup, was_running } => {
                let r = service::set_startup(name, *startup);
                if r.is_ok() && *was_running {
                    service::start(name);
                }
                r
            }
            Backup::Script { previous } => match t {
                Some(t) => run_revert_script(t, previous.as_deref(), task),
                None => Err("Falta el ajuste de origen del script".into()),
            },
            Backup::Task { path, name, was_enabled } => super::startup::set_task_enabled(path, name, *was_enabled),
            Backup::Appx { name, store_id: Some(id) } => super::appx::reinstall(name, id, task),
            Backup::Appx { name, store_id: None } => Err(format!("{name} no se puede reinstalar automáticamente")),
            Backup::Languages { list } => crate::kbdlang::restore_languages(list),
            Backup::UsbMode { previous } => crate::usbpolicy::restore_mode(previous),
            Backup::PowerSides { ac, dc } => crate::power::restore_sides(*ac, *dc),
            Backup::DefaultAppsPolicy { previous } => crate::defapps::restore_policy(previous.as_deref()),
            Backup::AudioDefault { id } => crate::audiofix::restore_default(id),
            Backup::OneDrivePause { exe, sid, .. } => crate::onedrive::resume(exe, sid.as_deref()),
            Backup::ScanFolder { created_user, firewall, share_existed, share_access, folder_created, user_prev, client_sid } => {
                crate::scanfolder::undo_entry(*created_user, firewall, *share_existed, share_access, *folder_created, user_prev.as_ref(), client_sid.as_deref())
            }
            Backup::SmbSigning { previous } => crate::scanfolder::restore_signing(*previous),
            Backup::NetworkCategory { interface_index, previous } => crate::scanfolder::restore_network_category(*interface_index, previous),
            Backup::FileRename { from, to } => crate::fixes::undo_rename(from, to),
            Backup::Shortcuts { items } => crate::shortcutfix::undo_shortcuts(items),
            Backup::PrintPrefs { printer, all, paper, duplex, color } => crate::printprefs::restore(printer, *all, paper, duplex, color),
        };
        if let Err(e) = r {
            errors.push(e);
        }
    }
    // Si se devolvió el atajo de cambio de idioma, Windows tiene que enterarse (si no, no hasta otro inicio de sesión).
    if backups.iter().any(|b| matches!(b, Backup::Registry { path, .. } if path.eq_ignore_ascii_case(crate::kbdlang::TOGGLE_KEY))) {
        crate::kbdlang::apply_toggle_change();
    }
    if errors.is_empty() { Ok(()) } else { Err(errors.join(" · ")) }
}

/// Revierte a los valores de fábrica declarados en el catálogo (sin historial).
pub fn revert_to_defaults(t: &Tweak, task: Option<&Task>) -> Result<(), String> {
    let mut errors = Vec::new();
    for r in &t.registry {
        let res = match &r.default {
            Some(d) => registry::write(&r.path, &r.name, r.kind, d),
            None => registry::delete(&r.path, &r.name),
        };
        if let Err(e) = res {
            errors.push(e);
        }
    }
    for s in &t.service {
        if service::exists(&s.name) {
            if let Err(e) = service::set_startup(&s.name, s.default) {
                errors.push(e);
            } else if s.default != Startup::Disabled && s.default != Startup::Manual {
                service::start(&s.name);
            }
        }
    }
    if t.script.as_ref().is_some_and(|s| s.revert.is_some()) {
        if let Err(e) = run_revert_script(t, None, task) {
            errors.push(e);
        }
    }
    if errors.is_empty() { Ok(()) } else { Err(errors.join(" · ")) }
}

fn run_revert_script(t: &Tweak, previous: Option<&str>, task: Option<&Task>) -> Result<(), String> {
    match t.script.as_ref().and_then(|s| s.revert.as_deref()) {
        Some(script) => {
            let prelude = match previous {
                Some(p) => format!("$Previous = {}\n", crate::ps::ps_literal(p)),
                None => "$Previous = $null\n".to_string(),
            };
            run_script(&format!("{prelude}{script}"), task, timeout_of(t)).map(|_| ()).map_err(|e| format!("Script: {e}"))
        }
        None => Err("Este ajuste no tiene script para deshacer".into()),
    }
}

/// Ejecuta una tarea puntual y devuelve la última línea de su salida como resumen.
pub fn run_action(t: &Tweak, task: Option<&Task>) -> Result<String, String> {
    let script = t
        .script
        .as_ref()
        .and_then(|s| s.run.as_deref())
        .ok_or("Esta tarea no tiene nada que ejecutar")?;
    let out = run_script(script, task, timeout_of(t))?;
    Ok(out.lines().last().unwrap_or("Completado").trim().to_string())
}

/// Descripción legible de lo que toca el ajuste, para que el técnico vea exactamente qué cambia.
pub fn describe(t: &Tweak) -> Vec<String> {
    let startup = |s: Startup| match s {
        Startup::Automatic => "Automático",
        Startup::Delayed => "Automático (retrasado)",
        Startup::Manual => "Manual",
        Startup::Disabled => "Deshabilitado",
    };
    let data = |d: &RegData| match d {
        RegData::Int(n) => n.to_string(),
        RegData::Str(s) => format!("\"{s}\""),
    };
    let mut out: Vec<String> = t
        .registry
        .iter()
        .map(|r| format!("{}\\{} = {}", r.path, r.name, data(&r.value)))
        .collect();
    out.extend(t.service.iter().map(|s| {
        format!("Servicio {} → {}{}", s.name, startup(s.startup), if s.stop { " y detener" } else { "" })
    }));
    if let Some(s) = &t.script {
        if s.apply.is_some() || s.run.is_some() {
            out.push("Script de PowerShell".into());
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::tweaks::model::{CatalogFile, RegKind};

    const KEY: &str = r"HKCU\Software\AdminOpsTest";

    fn tweak() -> Tweak {
        let src = format!(
            r#"
[[tweak]]
id = "test.roundtrip"
name = "t"
description = "t"
category = "test"
risk = "low"

[[tweak.registry]]
path = '{KEY}'
name = "Existing"
type = "dword"
value = 0

[[tweak.registry]]
path = '{KEY}'
name = "Missing"
type = "string"
value = "on"
"#
        );
        toml::from_str::<CatalogFile>(&src).unwrap().tweak.remove(0)
    }

    #[test]
    fn scripts_receive_target_user_variables() {
        let out = run_script("\"$UserTemp|$UserLocalAppData|$UserHive|$UserSid\"", None, Some(DETECT_TIMEOUT)).unwrap();
        let parts: Vec<&str> = out.split('|').collect();
        assert_eq!(parts.len(), 4, "{out}");
        assert!(parts.iter().all(|p| !p.trim().is_empty()), "variable vacía: {out}");
        assert!(std::path::Path::new(parts[0]).is_dir(), "$UserTemp no existe: {}", parts[0]);
    }

    #[test]
    fn apply_then_restore_is_exact() {
        let _ = registry::delete(KEY, "Missing");
        // Valor previo con un tipo distinto al del ajuste: debe volver tal cual.
        registry::write(KEY, "Existing", RegKind::Qword, &RegData::Int(7)).unwrap();
        let t = tweak();
        assert_eq!(detect(&t), Status::NotApplied);

        let backups = apply(&t, None).unwrap();
        assert_eq!(detect(&t), Status::Applied);

        restore(Some(&t), &backups, None).unwrap();
        assert_eq!(detect(&t), Status::NotApplied);
        let raw = registry::read_raw(KEY, "Existing").unwrap();
        assert_eq!(raw.vtype, 11); // REG_QWORD
        assert_eq!(raw.bytes, 7u64.to_le_bytes());
        assert!(registry::read_raw(KEY, "Missing").is_none());

        let _ = winreg::RegKey::predef(winreg::enums::HKEY_CURRENT_USER).delete_subkey_all(r"Software\AdminOpsTest");
    }
}
