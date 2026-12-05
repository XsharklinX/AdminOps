//! «La búsqueda de Windows no encuentra los archivos»: el archivo está, pero el menú Inicio o el Explorador no lo
//! encuentran. O el servicio de búsqueda está parado, o el índice está vacío o dañado, o la carpeta no está incluida.
//!
//! Se pregunta al propio índice (ISearchManager → catálogo «SystemIndex»: estado, elementos, pendientes y si cada
//! carpeta entra), en un PowerShell propio: si la interfaz COM fallase, no arrastra a nadie. Reconstruir e incluir una
//! carpeta piden administrador (modo técnico); el índice se rehace por detrás, sin cortar el trabajo.

use super::parse;
use crate::troubleshoot::{finding, fix, fix_confirm, Finding};
use serde::Deserialize;
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};

/// La interfaz del índice. Los huecos (M1…) son métodos que no se usan: solo importa su sitio en la tabla.
const CS: &str = r#"if (-not ('AdminOpsIdx' -as [type])) {
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
[ComImport, Guid("AB310581-AC80-11D1-8DF3-00C04FB6EF69"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface ISearchManager {
  void M1(); void M2(); void M3(); void M4(); void M5(); void M6(); void M7();
  [return: MarshalAs(UnmanagedType.Interface)] ISearchCatalogManager GetCatalog([MarshalAs(UnmanagedType.LPWStr)] string name);
}
[ComImport, Guid("AB310581-AC80-11D1-8DF3-00C04FB6EF50"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface ISearchCatalogManager {
  void M1(); void M2(); void M3();
  void GetCatalogStatus(out int status, out int paused);
  void Reset();
  void M6(); void M7(); void M8(); void M9(); void M10(); void M11(); void M12();
  int NumberOfItems();
  void NumberOfItemsToIndex(out int incremental, out int notifications, out int high);
  void M15(); void M16(); void M17(); void M18(); void M19(); void M20(); void M21(); void M22(); void M23(); void M24(); void M25();
  [return: MarshalAs(UnmanagedType.Interface)] ISearchCrawlScopeManager GetCrawlScopeManager();
}
[ComImport, Guid("AB310581-AC80-11D1-8DF3-00C04FB6EF55"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface ISearchCrawlScopeManager {
  void M1(); void M2(); void M3(); void M4(); void M5();
  void AddUserScopeRule([MarshalAs(UnmanagedType.LPWStr)] string url, int include, int overrideChildren, uint follow);
  void M7(); void M8(); void M9(); void M10();
  int IncludedInCrawlScope([MarshalAs(UnmanagedType.LPWStr)] string url);
  void M12(); void M13();
  void SaveAll();
}
public static class AdminOpsIdx {
  static ISearchCatalogManager Cat() {
    var t = Type.GetTypeFromCLSID(new Guid("7D096C5F-AC08-4F1F-BEB7-5C22C517CE39"));
    return ((ISearchManager)Activator.CreateInstance(t)).GetCatalog("SystemIndex");
  }
  public static int[] Status() { var c = Cat(); int s, p; c.GetCatalogStatus(out s, out p); int a, b, h; c.NumberOfItemsToIndex(out a, out b, out h); return new int[] { s, p, c.NumberOfItems(), a + b + h }; }
  public static bool Included(string path) { return Cat().GetCrawlScopeManager().IncludedInCrawlScope("file:///" + path) != 0; }
  public static void Reset() { Cat().Reset(); }
  public static void Include(string path) { var m = Cat().GetCrawlScopeManager(); m.AddUserScopeRule("file:///" + path, 1, 0, 0); m.SaveAll(); }
}
'@
}
"#;

/// Estado del servicio y del índice, y si entran las carpetas de `$carpetas` (JSON).
const READ_PS: &str = r#"$ErrorActionPreference = 'Stop'
$svc = Get-CimInstance Win32_Service -Filter "Name='WSearch'" -ErrorAction SilentlyContinue
$st = $null; $err = $null; $inc = @()
if ($svc -and $svc.State -eq 'Running') {
  try {
    $st = [AdminOpsIdx]::Status()
    $inc = @(foreach ($c in (ConvertFrom-Json $carpetas)) { [AdminOpsIdx]::Included("$c") })
  } catch { $err = $_.Exception.Message }
}
[pscustomobject]@{ exists = [bool]$svc; state = "$($svc.State)"; start = "$($svc.StartMode)"; status = $st; included = $inc; error = $err } | ConvertTo-Json -Compress
"#;

const SERVICE_PS: &str = r#"$ErrorActionPreference = 'Stop'
Set-Service WSearch -StartupType Automatic
Start-Service WSearch
'ok'
"#;

const RESET_PS: &str = "$ErrorActionPreference = 'Stop'\n[AdminOpsIdx]::Reset()\n'ok'\n";
const INCLUDE_PS: &str = "$ErrorActionPreference = 'Stop'\nforeach ($c in (ConvertFrom-Json $carpetas)) { [AdminOpsIdx]::Include(\"$c\") }\n'ok'\n";

#[derive(Deserialize, Debug, Default, Clone)]
#[serde(default)]
pub struct Raw {
    pub exists: bool,
    pub state: String,
    pub start: String,
    pub status: Option<Vec<i64>>,
    pub included: Vec<bool>,
    pub error: Option<String>,
}

/// Una carpeta que se mira, con su nombre para la interfaz.
#[derive(Debug, Clone, PartialEq)]
pub struct Folder {
    pub path: String,
    pub label: String,
}

/// Escritorio, Documentos y Descargas del usuario de la sesión (también si OneDrive se los llevó) y la raíz de los
/// demás discos del equipo (D:\…), que es donde suelen estar las carpetas de trabajo.
fn folders() -> Vec<Folder> {
    let mut out = Vec::new();
    if let Some(u) = crate::target_user::user_dirs() {
        for (sub, label) in [("Desktop", "Escritorio"), ("Documents", "Documentos"), ("Downloads", "Descargas")] {
            let p = u.profile.join(sub);
            if p.is_dir() {
                out.push(Folder { path: dir_url(&p), label: label.into() });
            }
            if let Ok(rd) = std::fs::read_dir(&u.profile) {
                for e in rd.flatten() {
                    let n = e.file_name().to_string_lossy().into_owned();
                    let od = e.path().join(sub);
                    if n.starts_with("OneDrive") && od.is_dir() {
                        out.push(Folder { path: dir_url(&od), label: format!("{label} (OneDrive)") });
                    }
                }
            }
        }
    }
    let sys = std::env::var("SystemDrive").unwrap_or_else(|_| "C:".into()).to_ascii_uppercase();
    for d in fixed_drives() {
        if !d.eq_ignore_ascii_case(&sys) {
            out.push(Folder { path: format!("{d}\\"), label: format!("{d}\\ (otro disco)") });
        }
    }
    out
}

/// Los discos fijos del equipo («D:»), sin las unidades de red ni las memorias.
#[cfg(windows)]
pub fn fixed_drives() -> Vec<String> {
    use windows_sys::Win32::Storage::FileSystem::{GetDriveTypeW, GetLogicalDrives};
    // SAFETY: GetLogicalDrives no tiene argumentos; GetDriveTypeW recibe una ruta terminada en cero que vive durante la llamada.
    let mask = unsafe { GetLogicalDrives() };
    (0..26u8)
        .filter(|i| mask & (1 << i) != 0)
        .map(|i| (b'A' + i) as char)
        .filter(|c| {
            let root: Vec<u16> = format!("{c}:\\").encode_utf16().chain(Some(0)).collect();
            unsafe { GetDriveTypeW(root.as_ptr()) == 3 }
        })
        .map(|c| format!("{c}:"))
        .collect()
}

#[cfg(not(windows))]
pub fn fixed_drives() -> Vec<String> {
    vec![]
}

fn dir_url(p: &Path) -> String {
    let s = p.display().to_string();
    if s.ends_with('\\') {
        s
    } else {
        format!("{s}\\")
    }
}

/// Minutos aproximados de reconstruir: unos 3.000 elementos por minuto, nunca menos de 5.
pub fn minutes(items: u64) -> u64 {
    (items / 3000).max(5)
}

/// Archivos de las carpetas (con tope de cantidad y de tiempo), para estimar cuando el índice no lo sabe.
fn count_files(dirs: &[PathBuf]) -> u64 {
    let start = Instant::now();
    let mut n = 0u64;
    let mut stack: Vec<PathBuf> = dirs.to_vec();
    while let Some(d) = stack.pop() {
        if n > 400_000 || start.elapsed() > Duration::from_secs(3) {
            break;
        }
        let Ok(rd) = std::fs::read_dir(&d) else { continue };
        for e in rd.flatten() {
            match e.file_type() {
                Ok(t) if t.is_dir() => stack.push(e.path()),
                Ok(t) if t.is_file() => n += 1,
                _ => {}
            }
        }
    }
    n
}

fn rebuild_confirm(mins: u64) -> String {
    format!("Windows borra el índice y lo vuelve a hacer entero, por detrás. Tardará unos {mins} minutos (más si el equipo se usa mucho): mientras, la búsqueda encontrará solo parte de los archivos. No se borra ningún archivo.")
}

pub fn findings(raw: &Raw, folders: &[Folder], estimate: u64) -> Vec<Finding> {
    let mut out = Vec::new();
    let options = fix("idx.options", "Abrir las opciones de indización", false);
    if !raw.exists {
        out.push(finding("bad", "Este Windows no tiene el servicio de búsqueda", "Falta Windows Search (en algunas ediciones de servidor no viene). La búsqueda solo recorre las carpetas, sin índice: es lenta e incompleta."));
        return out;
    }
    if raw.state != "Running" {
        let why = if raw.start.eq_ignore_ascii_case("Disabled") { "está deshabilitado (alguien lo apagó para «acelerar» el equipo)" } else { "está parado" };
        out.push(finding("bad", "El servicio de búsqueda no funciona", format!("Windows Search {why}: sin él, la búsqueda del menú Inicio y del Explorador no encuentra casi nada.")).fixes(vec![fix("idx.service", "Encenderlo", true)]));
        return out;
    }
    if let Some(e) = &raw.error {
        out.push(finding("warn", "No se pudo preguntar al índice", format!("El servicio está en marcha, pero el índice no contesta ({e}). Reconstruirlo suele arreglarlo.")).fixes(vec![fix_confirm("idx.rebuild", "Reconstruir el índice", true, &rebuild_confirm(minutes(estimate))), options]));
        return out;
    }
    let st = raw.status.clone().unwrap_or_default();
    let (status, items, pending) = (st.first().copied().unwrap_or(0), st.get(2).copied().unwrap_or(0).max(0) as u64, st.get(3).copied().unwrap_or(0).max(0) as u64);
    // Si el índice no contestó por cada carpeta, no se da ninguna por incluida ni por fuera.
    let known = raw.included.len() == folders.len();
    let missing: Vec<&Folder> = if known { folders.iter().zip(&raw.included).filter(|(_, inc)| !**inc).map(|(f, _)| f).collect() } else { vec![] };
    let mins = minutes(items.max(estimate));
    // Estado del catálogo: 0 en reposo, 1 en pausa, 2 recuperándose de un daño, 3 rehaciéndose entero (tras
    // «Reconstruir», con 0 elementos al principio), 4–5 poniéndose al día.
    let rebuilding = status == 3;
    let damaged = status == 2 || (items == 0 && !rebuilding);
    if rebuilding {
        out.push(finding(
            "info",
            "El índice se está rehaciendo",
            format!(
                "Windows lo está volviendo a hacer entero: lleva {} elementos{}. Mientras termina (unos {mins} minutos), la búsqueda encuentra solo parte de los archivos. No hace falta hacer nada.",
                thousands(items),
                if pending > 0 { format!(" y le faltan {} por revisar", thousands(pending)) } else { String::new() }
            ),
        ));
    } else if damaged {
        let what = if status == 2 { "se está recuperando de un daño".to_string() } else { "está vacío (0 elementos)".to_string() };
        let mut fixes = vec![fix_confirm("idx.rebuild", "Reconstruir el índice", true, &rebuild_confirm(mins))];
        if !missing.is_empty() {
            let names = missing.iter().map(|f| f.label.split(' ').next().unwrap_or(&f.label).to_string()).collect::<Vec<_>>().join(", ");
            fixes.insert(0, fix_confirm("idx.all", &format!("Reconstruir e incluir {names}"), true, &rebuild_confirm(mins)));
        }
        out.push(finding("bad", "El índice de búsqueda está dañado", format!("El índice {what}: la búsqueda no puede encontrar casi nada. Reconstruirlo tarda unos {mins} minutos, sin cortar el trabajo.")).fixes(fixes));
    } else if status == 1 {
        out.push(finding("warn", "El índice está en pausa", format!("Tiene {} elementos, pero no recoge lo nuevo: los archivos recientes no salen al buscar. Suele pasar con el modo de ahorro de batería.", thousands(items))).fixes(vec![options.clone()]));
    } else if pending > 500 {
        out.push(finding("info", "El índice se está poniendo al día", format!("Tiene {} elementos y le faltan {} por revisar: lo más nuevo puede no salir todavía. Termina solo.", thousands(items), thousands(pending))));
    }
    // Las carpetas del usuario que faltan, una a una; los otros discos, juntos y sin alarmar (muchos no se indexan a propósito).
    let (disks, own): (Vec<&Folder>, Vec<&Folder>) = missing.iter().partition(|f| f.path.ends_with(":\\"));
    for f in own {
        out.push(
            finding("warn", format!("{} no está incluida", f.label), format!("Lo que hay en {} no sale al buscar. Al incluirla, Windows la añade al índice por detrás.", crate::escalate::scrub(&f.path)))
                .fixes(vec![fix(format!("idx.add:{}", super::path_key(&f.path)), "Incluirla", true)]),
        );
    }
    if !disks.is_empty() {
        let names = disks.iter().map(|f| f.path.as_str()).collect::<Vec<_>>().join(", ");
        let title = if disks.len() == 1 { format!("El disco {names} no está incluido") } else { format!("Los discos {names} no están incluidos") };
        out.push(
            finding("info", title, "Lo que hay en ellos no sale al buscar. Si el usuario guarda ahí su trabajo, inclúyelo: Windows lo añade al índice por detrás.")
                .fixes(disks.iter().map(|f| fix(format!("idx.add:{}", super::path_key(&f.path)), &format!("Incluir {}", f.path), true)).collect()),
        );
    }
    // Rehaciéndose no es «funciona»: ya lo dice su aviso.
    if !rebuilding && !out.iter().any(|x| x.level == "bad" || x.level == "warn") {
        let names = if known && !folders.is_empty() { format!("; incluidos: {}", folders.iter().map(|f| f.label.as_str()).collect::<Vec<_>>().join(", ")) } else { String::new() };
        out.insert(
            0,
            finding("ok", "El índice de búsqueda funciona", format!("{} elementos indexados{names}. Si aun así no encuentra un archivo que sí está, reconstruirlo lo arregla (unos {mins} minutos).", thousands(items)))
                .fixes(vec![fix_confirm("idx.rebuild", "Reconstruir el índice", true, &rebuild_confirm(mins)), options]),
        );
    }
    out
}

/// 190524 → «190.524».
fn thousands(n: u64) -> String {
    let s = n.to_string();
    let mut out = String::new();
    for (i, c) in s.chars().enumerate() {
        if i > 0 && (s.len() - i).is_multiple_of(3) {
            out.push('.');
        }
        out.push(c);
    }
    out
}

fn script(body: &str, folders: &[String]) -> String {
    format!("{}{CS}{body}", crate::ps::text_var("carpetas", &serde_json::to_string(folders).unwrap_or_else(|_| "[]".into())))
}

fn ps(body: &str, folders: &[String]) -> Result<String, String> {
    crate::ps::powershell_opts(&script(body, folders), crate::ps::Opts { timeout: Some(Duration::from_secs(60)), task: None })
}

pub fn check() -> Result<Vec<Finding>, String> {
    let f = folders();
    let raw: Raw = parse(&ps(READ_PS, &f.iter().map(|x| x.path.clone()).collect::<Vec<_>>())?)?;
    let items = raw.status.as_ref().and_then(|s| s.get(2).copied()).unwrap_or(0);
    let estimate = if items > 1000 { items as u64 } else { count_files(&f.iter().filter(|x| !x.path.ends_with(":\\")).map(|x| PathBuf::from(&x.path)).collect::<Vec<_>>()) };
    Ok(findings(&raw, &f, estimate))
}

fn need_admin() -> Result<(), String> {
    if crate::elevation::is_elevated() {
        Ok(())
    } else {
        Err("Para esto hace falta pasar a modo técnico.".into())
    }
}

/// Una carpeta que se puede incluir: ruta absoluta de un disco del equipo que existe.
fn valid_folder(p: &str) -> bool {
    let b = p.as_bytes();
    b.len() >= 3 && b[0].is_ascii_alphabetic() && b[1] == b':' && b[2] == b'\\' && !p[2..].contains(':') && !p.contains(['"', '*', '?', '<', '>', '|']) && Path::new(p).is_dir()
}

fn missing_now() -> Result<Vec<String>, String> {
    let f = folders();
    let paths: Vec<String> = f.iter().map(|x| x.path.clone()).collect();
    let raw: Raw = parse(&ps(READ_PS, &paths)?)?;
    if raw.included.len() != paths.len() {
        return Err("El índice no contestó por cada carpeta: inclúyelas desde las opciones de indización.".into());
    }
    Ok(paths.into_iter().zip(raw.included).filter(|(_, inc)| !inc).map(|(p, _)| p).collect())
}

pub fn run(kind: &str, arg: &str) -> Option<Result<String, String>> {
    Some((|| match kind {
        "idx.options" => {
            crate::ps::exec("control.exe", &["srchadmin.dll"])?;
            Ok(String::new())
        }
        "idx.service" => {
            need_admin()?;
            ps(SERVICE_PS, &[])?;
            Ok("Servicio de búsqueda encendido. El índice se pone al día solo en unos minutos.".into())
        }
        "idx.rebuild" => {
            need_admin()?;
            ps(RESET_PS, &[])?;
            Ok("Reconstruyendo el índice por detrás. Mientras termina, la búsqueda encuentra solo parte de los archivos.".into())
        }
        "idx.add" => {
            need_admin()?;
            // El id lleva la clave de la carpeta, no su ruta (que lleva el nombre del usuario): se busca aquí.
            let path = folders().into_iter().map(|f| f.path).find(|p| super::is_path_key(arg) && super::path_key(p) == arg).ok_or("Esa carpeta ya no está en la lista: vuelve a comprobar.")?;
            if !valid_folder(&path) {
                return Err("Esa carpeta no existe en este equipo.".into());
            }
            ps(INCLUDE_PS, &[dir_url(Path::new(&path))])?;
            Ok("Carpeta incluida: Windows la añade al índice por detrás.".into())
        }
        "idx.all" => {
            need_admin()?;
            let missing = missing_now()?;
            if !missing.is_empty() {
                ps(INCLUDE_PS, &missing)?;
            }
            ps(RESET_PS, &[])?;
            Ok(format!("Reconstruyendo el índice{} por detrás.", if missing.is_empty() { String::new() } else { format!(" con {} carpeta(s) más", missing.len()) }))
        }
        _ => Err(String::new()),
    })())
    .filter(|r| !matches!(r, Err(e) if e.is_empty()))
}

pub fn title(kind: &str) -> Option<&'static str> {
    Some(match kind {
        "idx.service" => "Encender el servicio de búsqueda de Windows",
        "idx.rebuild" => "Reconstruir el índice de búsqueda",
        "idx.add" => "Incluir una carpeta en el índice de búsqueda",
        "idx.all" => "Reconstruir el índice de búsqueda e incluir carpetas",
        _ => return None,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn f(path: &str, label: &str) -> Folder {
        Folder { path: path.into(), label: label.into() }
    }

    #[test]
    fn indice_vacio_y_disco_sin_incluir() {
        let raw = Raw { exists: true, state: "Running".into(), start: "Auto".into(), status: Some(vec![0, 0, 0, 0]), included: vec![true, false], error: None };
        let out = findings(&raw, &[f(r"C:\Users\x\Documents\", "Documentos"), f(r"D:\", r"D:\ (otro disco)")], 60_000);
        assert_eq!(out[0].level, "bad");
        assert!(out[0].detail.contains("0 elementos"));
        assert!(out[0].detail.contains("20 minutos"));
        assert_eq!(out[0].fixes[0].id, "idx.all");
        assert_eq!(out[0].fixes[0].label, r"Reconstruir e incluir D:\");
        assert_eq!(out[1].level, "info");
        assert_eq!(out[1].title, r"El disco D:\ no está incluido");
        assert_eq!(out[1].fixes[0].id, format!("idx.add:{}", crate::fixes::path_key(r"D:\")));
    }

    /// Tras «Reconstruir», el índice está en estado 3 con 0 elementos: se está rehaciendo, no está dañado.
    #[test]
    fn rehaciendose_no_es_danado() {
        let raw = Raw { exists: true, state: "Running".into(), status: Some(vec![3, 0, 0, 12_000]), included: vec![true], ..Default::default() };
        let out = findings(&raw, &[f(r"C:\Users\x\Desktop\", "Escritorio")], 30_000);
        assert!(out.iter().all(|x| x.title != "El índice de búsqueda está dañado"));
        let r = out.iter().find(|x| x.title == "El índice se está rehaciendo").unwrap();
        assert_eq!(r.level, "info");
        assert!(r.detail.contains("12.000"));
        // Recuperándose de un daño (2) sí lo está; vacío y en reposo (0), también.
        let raw2 = Raw { status: Some(vec![2, 0, 5_000, 0]), ..raw.clone() };
        assert_eq!(findings(&raw2, &[], 0)[0].title, "El índice de búsqueda está dañado");
        let raw0 = Raw { status: Some(vec![0, 0, 0, 0]), ..raw };
        assert_eq!(findings(&raw0, &[], 0)[0].title, "El índice de búsqueda está dañado");
    }

    /// Las carpetas del usuario no van en el id del arreglo (llevan su nombre).
    #[test]
    fn sin_rutas_del_usuario_en_los_ids() {
        let raw = Raw { exists: true, state: "Running".into(), status: Some(vec![0, 0, 5_000, 0]), included: vec![false], ..Default::default() };
        let out = findings(&raw, &[f(r"C:\Users\juan\Documents\", "Documentos")], 0);
        let ids: Vec<&str> = out.iter().flat_map(|x| x.fixes.iter().map(|f| f.id.as_str())).collect();
        assert!(ids.iter().any(|i| i.starts_with("idx.add:")));
        assert!(ids.iter().all(|i| !i.to_lowercase().contains("juan") && !i.contains('\\')));
    }

    #[test]
    fn servicio_apagado() {
        let raw = Raw { exists: true, state: "Stopped".into(), start: "Disabled".into(), ..Default::default() };
        let out = findings(&raw, &[], 0);
        assert!(out[0].detail.contains("deshabilitado"));
        assert_eq!(out[0].fixes[0].id, "idx.service");
        assert!(out[0].fixes[0].admin);
    }

    #[test]
    fn todo_bien() {
        let raw = Raw { exists: true, state: "Running".into(), status: Some(vec![0, 0, 190_524, 3]), included: vec![true], ..Default::default() };
        let out = findings(&raw, &[f(r"C:\Users\x\Desktop\", "Escritorio")], 0);
        assert_eq!(out[0].level, "ok");
        assert!(out[0].detail.contains("190.524"));
        assert!(out[0].detail.contains("63 minutos"));
    }

    #[test]
    fn numeros() {
        assert_eq!(thousands(0), "0");
        assert_eq!(thousands(1340000), "1.340.000");
        assert_eq!(minutes(1000), 5);
        assert_eq!(minutes(60_000), 20);
    }

    #[test]
    fn carpetas_validas() {
        assert!(!valid_folder(r"\\srv\c"));
        assert!(!valid_folder("D:"));
        assert!(!valid_folder(r"Z:\no-existe-adminops-123"));
        assert!(valid_folder(&std::env::temp_dir().display().to_string()));
    }

    #[test]
    fn scripts_parse() {
        for s in [READ_PS, SERVICE_PS, RESET_PS, INCLUDE_PS] {
            let e = crate::ps::parse_errors(&script(s, &[]));
            assert!(e.is_empty(), "{e}");
        }
    }
}
