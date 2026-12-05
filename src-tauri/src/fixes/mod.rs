//! Más problemas con respuesta (1.2.8): Outlook y Office, OneDrive y Teams, el
//! perfil temporal, los navegadores, licencias, USB que se desconectan, y lo
//! que se añade a Windows Update e impresoras. Cada módulo mira el equipo,
//! explica lo que encuentra y ofrece el arreglo que toca, con el mismo formato
//! de «Solucionar problemas» (`troubleshoot.rs`).

pub mod accesskeys;
pub mod alerts;
pub mod browsers;
pub mod explorerhang;
pub mod licenses;
pub mod maildns;
pub mod onedrive;
pub mod outlook;
pub mod printdeep;
pub mod searchindex;
pub mod secdeep;
pub mod tempprofile;
pub mod usbdrop;
pub mod winapps;
pub mod wudeep;

use crate::troubleshoot::Finding;
use crate::tweaks::TweakState;

/// Comprobación de un síntoma nuevo, o None si no es de aquí.
pub fn check(symptom: &str) -> Option<Result<Vec<Finding>, String>> {
    Some(match symptom {
        "outlook" => outlook::check(),
        "onedrive" => onedrive::check(),
        "profile" => tempprofile::check(),
        "browser" => browsers::check(),
        "license" => licenses::check(),
        "usb" => usbdrop::check(),
        "security" => secdeep::check(),
        "keyboard" => accesskeys::check(),
        "explorer" => explorerhang::check(),
        "alerts" => alerts::check(),
        "search" => searchindex::check(),
        "winapps" => winapps::check(),
        "shortcuts" => crate::shortcutfix::check(),
        _ => return None,
    })
}

/// Arreglo de uno de estos módulos, o None si la clave no es de aquí.
pub fn run(tweaks: &TweakState, kind: &str, arg: &str) -> Option<Result<String, String>> {
    let module = kind.split('.').next().unwrap_or("");
    match module {
        "ol" => outlook::run(kind, arg),
        "od" | "teams" => onedrive::run(kind, arg),
        "prof" => tempprofile::run(kind, arg),
        "br" => browsers::run(kind, arg),
        "usb" => usbdrop::run(tweaks, kind, arg),
        "wu" => wudeep::run(tweaks, kind, arg),
        "pr" => printdeep::run(kind, arg),
        "sec" => secdeep::run(tweaks, kind, arg),
        "acc" => accesskeys::run(kind, arg),
        "exp" => explorerhang::run(kind, arg),
        "ntf" => alerts::run(kind, arg),
        "idx" => searchindex::run(kind, arg),
        "apx" => winapps::run(kind, arg),
        "reveal" => Some(crate::uxio::reveal_path(arg.to_string()).map(|()| String::new())),
        _ => None,
    }
}

/// Nombre del arreglo para el diario («Desactivar un complemento de Outlook»…).
pub fn title(kind: &str) -> &'static str {
    outlook::title(kind)
        .or_else(|| onedrive::title(kind))
        .or_else(|| tempprofile::title(kind))
        .or_else(|| browsers::title(kind))
        .or_else(|| usbdrop::title(kind))
        .or_else(|| wudeep::title(kind))
        .or_else(|| printdeep::title(kind))
        .or_else(|| secdeep::title(kind))
        .or_else(|| accesskeys::title(kind))
        .or_else(|| explorerhang::title(kind))
        .or_else(|| alerts::title(kind))
        .or_else(|| searchindex::title(kind))
        .or_else(|| winapps::title(kind))
        .unwrap_or("")
}

thread_local! {
    /// Lo que el arreglo en curso cambió y se puede deshacer (los renombrados, los complementos desactivados):
    /// `troubleshoot_fix` lo recoge para apuntarlo en el Historial con su «Deshacer».
    static BACKUPS: std::cell::RefCell<Vec<crate::tweaks::journal::Backup>> = const { std::cell::RefCell::new(Vec::new()) };
}

/// Apunta cómo deshacer lo que acaba de cambiar el arreglo en curso.
pub(crate) fn note_backup(b: crate::tweaks::journal::Backup) {
    BACKUPS.with(|v| v.borrow_mut().push(b));
}

/// Recoge (y vacía) lo apuntado con `note_backup` en este hilo.
pub fn take_backups() -> Vec<crate::tweaks::journal::Backup> {
    BACKUPS.with(|v| std::mem::take(&mut *v.borrow_mut()))
}

/// ¿Hay un proceso con ese nombre (`OUTLOOK.EXE`) en marcha?
pub(crate) fn running(exe: &str) -> bool {
    use sysinfo::{ProcessRefreshKind, ProcessesToUpdate, System};
    let mut sys = System::new();
    sys.refresh_processes_specifics(ProcessesToUpdate::All, true, ProcessRefreshKind::nothing());
    sys.processes().values().any(|p| p.name().to_string_lossy().eq_ignore_ascii_case(exe))
}

/// Cierra a la fuerza los procesos con esos nombres y espera (hasta unos segundos) a que no quede ninguno.
pub(crate) fn kill_and_wait(names: &[&str]) {
    for n in names {
        let _ = crate::ps::exec("taskkill.exe", &["/IM", n, "/F"]);
    }
    for _ in 0..20 {
        if !names.iter().any(|n| running(n)) {
            return;
        }
        std::thread::sleep(std::time::Duration::from_millis(250));
    }
}

/// Renombra `from` a `to` (sin pisar nada) y apunta cómo devolverlo.
pub(crate) fn rename_noted(from: &std::path::Path, to: &std::path::Path) -> Result<(), String> {
    if to.exists() {
        return Err(format!("Ya existe «{}» en esa carpeta.", to.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default()));
    }
    std::fs::rename(from, to).map_err(|e| format!("No se pudo renombrar: {e}"))?;
    note_backup(crate::tweaks::journal::Backup::FileRename { from: from.display().to_string(), to: to.display().to_string() });
    Ok(())
}

/// Deshace un renombrado: `to` vuelve a llamarse `from`.
pub(crate) fn undo_rename(from: &str, to: &str) -> Result<(), String> {
    let (from, to) = (std::path::Path::new(from), std::path::Path::new(to));
    if !to.exists() {
        return Err(format!("«{}» ya no está en su sitio: no se puede devolver su nombre.", to.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default()));
    }
    if from.exists() {
        return Err(format!("Ya hay otro archivo llamado «{}»: no se pisa. Renómbralo a mano.", from.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default()));
    }
    std::fs::rename(to, from).map_err(|e| format!("No se pudo devolver el nombre: {e}"))
}

/// La clave de una ruta para el id de un arreglo (`exp.repin:<clave>`, `idx.add:<clave>`): la interfaz no recibe
/// rutas que pueden llevar el nombre del usuario; el arreglo busca la ruta que tiene esa clave. FNV-1a de 64 bits de
/// la ruta en minúsculas, en hexadecimal (16 cifras).
pub(crate) fn path_key(path: &str) -> String {
    let mut h: u64 = 0xcbf2_9ce4_8422_2325;
    for b in path.to_lowercase().bytes() {
        h ^= u64::from(b);
        h = h.wrapping_mul(0x0100_0000_01b3);
    }
    format!("{h:016x}")
}

/// ¿Es una clave de `path_key`?
pub(crate) fn is_path_key(arg: &str) -> bool {
    arg.len() == 16 && arg.bytes().all(|b| b.is_ascii_hexdigit())
}

/// Lee un JSON de un script de PowerShell, con un error comprensible.
pub(crate) fn parse<T: serde::de::DeserializeOwned>(out: &str) -> Result<T, String> {
    serde_json::from_str(out.trim()).map_err(|e| format!("Respuesta inesperada: {e}"))
}

/// «12,3 GB»
pub(crate) fn gb(bytes: u64) -> String {
    format!("{:.1} GB", bytes as f64 / 1024f64.powi(3)).replace('.', ",")
}

/// Carpeta de las copias del registro hechas antes de tocarlo (junto a los datos de AdminOps).
pub(crate) fn backup_dir() -> std::path::PathBuf {
    crate::paths::shared_data_dir_early().unwrap_or_else(std::env::temp_dir).join("copias-registro")
}

/// Copia de una clave del registro antes de tocarla (`reg export`). Devuelve el archivo.
pub(crate) fn reg_backup(reg_path: &str, label: &str) -> Result<std::path::PathBuf, String> {
    let dir = backup_dir();
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let file = dir.join(format!("{label}-{}.reg", chrono::Local::now().format("%Y%m%d-%H%M%S")));
    crate::ps::exec("reg.exe", &["export", &crate::tweaks::registry::reg_exe_path(reg_path), &file.display().to_string(), "/y"])?;
    Ok(file)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Cada botón «trouble» de las soluciones apunta a un arreglo que existe y que queda en el Historial
    /// (salvo abrir los perfiles de correo, que no cambia nada).
    #[test]
    fn solution_trouble_buttons_point_to_real_fixes() {
        let ts = include_str!("../../../src/lib/solutionsCatalog.ts");
        let mut n = 0;
        let mut bad = Vec::new();
        for line in ts.lines().map(str::trim).filter(|l| l.contains("kind: \"trouble\"")) {
            let Some((_, rest)) = line.split_once("id: \"") else { continue };
            let Some((id, _)) = rest.split_once('"') else { continue };
            let kind = id.split(':').next().unwrap_or("");
            n += 1;
            if kind != "ol.profiles" && title(kind).is_empty() {
                bad.push(id.to_string());
            }
        }
        assert!(n >= 10, "solo {n} botones de este tipo");
        assert!(bad.is_empty(), "arreglos sin título en el Historial: {bad:?}");
    }

    /// Las comprobaciones de los arreglos de oficina, de verdad y solo leyendo, en este equipo:
    /// `cargo test --lib en_vivo_oficina -- --ignored --nocapture`.
    #[test]
    #[ignore]
    fn en_vivo_oficina() {
        for s in ["keyboard", "explorer", "alerts", "search", "winapps"] {
            let t = std::time::Instant::now();
            match check(s).unwrap() {
                Ok(f) => {
                    for x in f {
                        println!("{s} [{}] {} — {} {:?}", x.level, x.title, x.detail, x.fixes.iter().map(|f| &f.id).collect::<Vec<_>>());
                    }
                }
                Err(e) => println!("{s} ERROR {e}"),
            }
            println!("{s}: {:?}", t.elapsed());
        }
        let r = crate::shortcutfix::shortcuts_broken().unwrap();
        println!("{} revisados, {:?}", r.scanned, r.groups);
        if let Some(g) = r.groups.iter().find(|g| !g.root.is_empty()) {
            let idx: Vec<usize> = g.items.iter().map(|i| i.idx).collect();
            println!("vista previa {} → C: {:?}", g.root, crate::shortcutfix::shortcuts_preview(idx, "C:".into()));
        }
        println!("{:?}", crate::printprefs::print_prefs().map(|v| v.into_iter().map(|p| (p.name, p.paper, p.duplex, p.color)).collect::<Vec<_>>()));
    }

    #[test]
    fn deshacer_un_renombrado_no_pisa_nada() {
        let dir = std::env::temp_dir().join(format!("adminops-undo-rn-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let (a, b) = (dir.join("a.ost"), dir.join("a.ost.viejo"));
        std::fs::write(&a, "x").unwrap();
        let _ = take_backups();
        rename_noted(&a, &b).unwrap();
        assert_eq!(take_backups().len(), 1);
        // Ya hay otro con el nombre original (Outlook creó uno nuevo): no se pisa.
        std::fs::write(&a, "nuevo").unwrap();
        assert!(undo_rename(&a.display().to_string(), &b.display().to_string()).is_err());
        assert_eq!(std::fs::read_to_string(&a).unwrap(), "nuevo");
        std::fs::remove_file(&a).unwrap();
        undo_rename(&a.display().to_string(), &b.display().to_string()).unwrap();
        assert!(a.is_file() && !b.exists());
        // Ya no está en su sitio: error claro.
        assert!(undo_rename(&a.display().to_string(), &b.display().to_string()).is_err());
        // Renombrar no pisa un destino que existe, ni apunta nada.
        std::fs::write(&b, "y").unwrap();
        assert!(rename_noted(&a, &b).is_err());
        assert!(take_backups().is_empty());
        let _ = std::fs::remove_dir_all(&dir);
    }
}
