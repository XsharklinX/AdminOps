//! Mandar a la papelera sin que nada se borre para siempre: lo comparten «¿Qué está llenando el disco?» (Descargas
//! viejas) y el analizador (lo marcado en el análisis).
//!
//! * Solo se manda lo que cabe en la papelera de su unidad: la «capacidad máxima» de Propiedades de la papelera del
//!   usuario de la sesión, sumando lo que ya se manda antes en la misma unidad. Lo que pasa de ahí Windows no lo guarda
//!   (con `OnlyErrorDialogs` lo borra para siempre sin preguntar): no se manda y se devuelve aparte.
//! * Los enlaces y las uniones no se mandan (se borraría o se seguiría lo de otro sitio).
//! * Con la cuenta de otro (modo técnico), se manda como el usuario de la sesión: a su papelera, no a la del técnico.

use super::FILE_ATTRIBUTE_REPARSE_POINT;
use std::collections::HashMap;
use std::path::Path;
use std::time::Duration;

/// Algo para mandar a la papelera: su ruta, su nombre para enseñarlo y lo que mide (medido antes de mandarlo).
#[derive(Debug, Clone, PartialEq)]
pub(super) struct ToRecycle {
    pub path: String,
    pub name: String,
    pub size: u64,
}

/// Lo que pasó al mandar: lo que cabía (y se intentó mandar), lo que no cabía (no se mandó) y cómo fue el envío.
pub(super) struct Sending<'a> {
    pub fits: Vec<&'a ToRecycle>,
    pub too_big: Vec<&'a ToRecycle>,
    pub result: Result<(), String>,
}

#[cfg(windows)]
pub(super) fn is_reparse(meta: &std::fs::Metadata) -> bool {
    use std::os::windows::fs::MetadataExt;
    meta.file_attributes() & FILE_ATTRIBUTE_REPARSE_POINT != 0
}

/// ¿Es `path` un enlace o una unión (sin seguirlo)? `None` si no existe.
pub(super) fn link_state(path: &Path) -> Option<bool> {
    std::fs::symlink_metadata(path).ok().map(|m| is_reparse(&m))
}

/// ¿Está apagada la papelera por directiva (para todas las unidades)?
fn recycle_off_by_policy() -> bool {
    use crate::tweaks::registry::read_u32;
    ["HKCU", "HKLM"]
        .iter()
        .any(|hive| read_u32(&format!(r"{hive}\Software\Microsoft\Windows\CurrentVersion\Policies\Explorer"), "NoRecycleFiles") == Some(1))
}

/// Cuánto admite la papelera del usuario de la sesión en el volumen `guid`, en bytes. `Some(0)`: esa unidad borra sin
/// papelera. `None`: no se sabe (y entonces se trata como que no cabe nada).
///
/// Es la «capacidad máxima» de Propiedades de la papelera: `HKCU\…\Explorer\BitBucket\Volume\{GUID}` (`MaxCapacity` en
/// MB y `NukeOnDelete`). Con la cuenta de otro, `HKCU` es la del usuario de la sesión (`tweaks::registry`).
fn volume_capacity(guid: &str) -> Option<u64> {
    use crate::tweaks::registry::read_u32;
    let key = format!(r"HKCU\Software\Microsoft\Windows\CurrentVersion\Explorer\BitBucket\Volume\{guid}");
    if read_u32(&key, "NukeOnDelete") == Some(1) {
        return Some(0);
    }
    read_u32(&key, "MaxCapacity").map(|mb| u64::from(mb) * 1024 * 1024)
}

/// El `{GUID}` del volumen en el que está `path` (como lo nombra el registro de la papelera).
#[cfg(windows)]
fn volume_guid(path: &Path) -> Option<String> {
    use std::os::windows::ffi::OsStrExt;
    use windows_sys::Win32::Storage::FileSystem::{GetVolumeNameForVolumeMountPointW, GetVolumePathNameW};
    let wide: Vec<u16> = path.as_os_str().encode_wide().chain(Some(0)).collect();
    let mut mount = [0u16; 260];
    let mut name = [0u16; 64];
    // SAFETY: cadenas terminadas en cero y búferes con su tamaño, vivos durante la llamada.
    unsafe {
        if GetVolumePathNameW(wide.as_ptr(), mount.as_mut_ptr(), mount.len() as u32) == 0 {
            return None;
        }
        if GetVolumeNameForVolumeMountPointW(mount.as_ptr(), name.as_mut_ptr(), name.len() as u32) == 0 {
            return None;
        }
    }
    let len = name.iter().position(|&c| c == 0).unwrap_or(name.len());
    guid_of_volume_name(&String::from_utf16_lossy(&name[..len]))
}

#[cfg(not(windows))]
fn volume_guid(_: &Path) -> Option<String> {
    None
}

/// `\\?\Volume{GUID}\` → `{GUID}`.
fn guid_of_volume_name(v: &str) -> Option<String> {
    let start = v.find('{')?;
    let end = v[start..].find('}')? + start;
    Some(v[start..=end].to_string())
}

/// Reparte lo elegido entre lo que cabe en la papelera y lo que no. `bin` dice en qué volumen está cada cosa y cuánto
/// admite su papelera (`None`: no se sabe). Cabe si, sumado a lo que ya se manda antes al mismo volumen, no pasa de
/// su capacidad: si se pasara, Windows haría sitio borrando para siempre lo recién mandado. Sin capacidad conocida, o
/// con capacidad 0, no cabe nada.
fn split_by_capacity<'a>(chosen: &[&'a ToRecycle], mut bin: impl FnMut(&ToRecycle) -> Option<(String, u64)>) -> (Vec<&'a ToRecycle>, Vec<&'a ToRecycle>) {
    let mut fits = Vec::new();
    let mut not = Vec::new();
    let mut used: HashMap<String, u64> = HashMap::new();
    for i in chosen {
        match bin(i) {
            Some((volume, cap)) if cap > 0 => {
                let u = used.entry(volume).or_insert(0);
                if u.saturating_add(i.size) <= cap {
                    *u += i.size;
                    fits.push(*i);
                } else {
                    not.push(*i);
                }
            }
            _ => not.push(*i),
        }
    }
    (fits, not)
}

/// El script que manda a la papelera las rutas de `$datos` (una lista JSON). La lista va aparte (ver
/// `shellopen::run_script_as_user_with_data`): con cientos de rutas no cabría en la línea de órdenes. Sin `@(…)`: en
/// Windows PowerShell 5.1 `ConvertFrom-Json` saca la lista entera como un solo objeto y `@(…)` daría una sola vuelta.
const RECYCLE_SCRIPT: &str = "Add-Type -AssemblyName Microsoft.VisualBasic\nforeach ($p in (ConvertFrom-Json $datos)) {\n  if (Test-Path -LiteralPath $p -PathType Container) { [Microsoft.VisualBasic.FileIO.FileSystem]::DeleteDirectory($p, 'OnlyErrorDialogs', 'SendToRecycleBin') }\n  elseif (Test-Path -LiteralPath $p) { [Microsoft.VisualBasic.FileIO.FileSystem]::DeleteFile($p, 'OnlyErrorDialogs', 'SendToRecycleBin') }\n}\n'ok'";

/// Texto cuando no se pudo mandar como el usuario de la sesión (en vez del genérico, que habla de comprobaciones).
const NOT_AS_USER_RECYCLE: &str = "No se pudo mandar a la papelera del usuario de la sesión (¿tiene la sesión abierta?).";

/// Manda `items` a la papelera: solo lo que cabe en la de su unidad (lo demás vuelve en `too_big`, sin tocar). Un
/// enlace o una unión es un error y no se manda nada; lo que ya no existe se salta. `label` es lo que sale en el
/// registro de PowerShell y `journal` el texto del diario (recibe cuántos se mandan). Con la cuenta de otro, como el
/// usuario de la sesión (`shellopen::run_script_as_user`).
pub(super) fn send_to_recycle_bin<'a>(
    items: &'a [ToRecycle],
    label: &str,
    journal: &dyn Fn(usize) -> String,
    state: &crate::tweaks::TweakState,
) -> Result<Sending<'a>, String> {
    let mut chosen: Vec<&ToRecycle> = Vec::new();
    for i in items {
        match link_state(Path::new(&i.path)) {
            None => continue,
            Some(true) => return Err(format!("«{}» es un enlace o una unión: no se manda nada a la papelera.", i.name)),
            Some(false) => {}
        }
        if !chosen.iter().any(|c| c.path.eq_ignore_ascii_case(&i.path)) {
            chosen.push(i);
        }
    }
    let off = recycle_off_by_policy();
    let mut capacities: HashMap<String, Option<u64>> = HashMap::new();
    let (fits, too_big) = split_by_capacity(&chosen, |i| {
        if off {
            return Some((String::new(), 0));
        }
        let guid = volume_guid(Path::new(&i.path))?;
        let cap = *capacities.entry(guid.clone()).or_insert_with(|| volume_capacity(&guid));
        cap.map(|c| (guid, c))
    });
    if fits.is_empty() {
        return Ok(Sending { fits, too_big, result: Ok(()) });
    }
    let list: Vec<&str> = fits.iter().map(|i| i.path.as_str()).collect();
    let json = serde_json::to_string(&list).unwrap_or_default();
    let result = if crate::target_user::hkcu_redirect().is_some() {
        // La papelera es de cada cuenta: elevado con la del técnico, iría a la suya. Se manda como el usuario.
        crate::shellopen::run_script_as_user_with_data(RECYCLE_SCRIPT, &json, Duration::from_secs(300))
            .map(|_| ())
            .map_err(|e| if e == crate::shellopen::NOT_AS_USER { NOT_AS_USER_RECYCLE.to_string() } else { e })
    } else {
        let script = format!("{}{RECYCLE_SCRIPT}", crate::ps::text_var("datos", &json));
        crate::pspool::query(&script, Some(Duration::from_secs(300)), label).map(|_| ())
    };
    state.record(crate::tweaks::journal::Op::Run, &journal(fits.len()), &result);
    Ok(Sending { fits, too_big, result })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn item(name: &str, size: u64) -> ToRecycle {
        ToRecycle { path: format!(r"C:\x\{name}"), name: name.into(), size }
    }

    fn names(v: &[&ToRecycle]) -> Vec<String> {
        v.iter().map(|i| i.name.clone()).collect()
    }

    #[test]
    fn lo_que_no_cabe_en_la_papelera_se_deja() {
        let (a, b, c) = (item("a", 600), item("b", 500), item("c", 300));
        let chosen = vec![&a, &b, &c];
        // 1000 bytes: a (600) cabe; b (600 + 500) ya no; c (600 + 300) sí.
        let (fits, not) = split_by_capacity(&chosen, |_| Some(("v".into(), 1000)));
        assert_eq!(names(&fits), ["a", "c"]);
        assert_eq!(names(&not), ["b"]);
        // Sin papelera en esa unidad, o sin saber cuánto admite: no cabe nada.
        assert!(split_by_capacity(&chosen, |_| Some(("v".into(), 0))).0.is_empty());
        assert_eq!(split_by_capacity(&chosen, |_| None).1.len(), 3);
    }

    #[test]
    fn cada_unidad_cuenta_aparte() {
        let (a, b, c) = (item("a", 600), item("b", 600), item("c", 600));
        let chosen = vec![&a, &b, &c];
        // a y c en la misma unidad (1000 bytes): c ya no cabe; b en otra, con su propia papelera.
        let (fits, not) = split_by_capacity(&chosen, |i| Some((if i.name == "b" { "D".into() } else { "C".into() }, 1000)));
        assert_eq!(names(&fits), ["a", "b"]);
        assert_eq!(names(&not), ["c"]);
    }

    #[test]
    fn guid_del_volumen() {
        assert_eq!(guid_of_volume_name(r"\\?\Volume{1234abcd-0000-1111-2222-333344445555}\").as_deref(), Some("{1234abcd-0000-1111-2222-333344445555}"));
        assert_eq!(guid_of_volume_name("C:\\"), None);
    }

    /// La unidad del sistema tiene un volumen con GUID (lo que nombra la clave de la papelera).
    #[cfg(windows)]
    #[test]
    fn la_unidad_del_sistema_tiene_guid() {
        let g = volume_guid(&std::env::temp_dir()).expect("GUID del volumen");
        assert!(g.starts_with('{') && g.ends_with('}') && g.len() == 38, "{g}");
    }

    #[test]
    fn el_script_de_la_papelera_es_powershell_valido() {
        let json = serde_json::to_string(&[r"C:\x\a b.zip", "C:\\x\\'raro'.exe"]).unwrap();
        assert_eq!(crate::ps::parse_errors(&format!("{}{RECYCLE_SCRIPT}", crate::ps::text_var("datos", &json))), "");
        assert_eq!(crate::ps::parse_errors(RECYCLE_SCRIPT), "");
    }

    /// En Windows PowerShell 5.1 el bucle da una vuelta por ruta (con `@(ConvertFrom-Json …)` daba una sola con todas).
    /// `Test-Path` se cambia por una función de la prueba que solo apunta la ruta y dice que no existe: no se toca nada.
    #[test]
    fn la_papelera_da_una_vuelta_por_ruta() {
        let json = serde_json::to_string(&[r"C:\adminops-no-existe\a.zip", r"C:\adminops-no-existe\b.zip"]).unwrap();
        let probe = format!(
            "$vistas = New-Object System.Collections.ArrayList\nfunction Test-Path {{ param([string]$LiteralPath, $PathType) [void]$vistas.Add($LiteralPath); $false }}\n{}{RECYCLE_SCRIPT}\n@($vistas | Sort-Object -Unique).Count\n",
            crate::ps::text_var("datos", &json)
        );
        // Un PowerShell propio: la función de la prueba no queda en el de las consultas.
        let out = crate::ps::powershell_process(&probe, crate::ps::Opts { timeout: Some(Duration::from_secs(30)), task: None }).unwrap();
        assert_eq!(out.lines().map(str::trim).filter(|l| !l.is_empty()).collect::<Vec<_>>(), ["ok", "2"], "{out}");
    }
}
