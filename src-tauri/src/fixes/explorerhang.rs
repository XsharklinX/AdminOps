//! «El Explorador se congela al abrirlo»: una carpeta de red que ya no existe (el servidor se cambió o se apagó),
//! anclada en Acceso rápido o en Recientes, hace que el Explorador espere unos 30 segundos cada vez que se abre, sin
//! ninguna pista de por qué. Lo mismo con una unidad de red desconectada.
//!
//! Se mira como el usuario de la sesión (su Acceso rápido, sus Recientes y sus unidades de red), probando cada ruta de
//! red con tope de tiempo (`shortcutfix::TEST_PATH_PS`). Solo se quita lo que no existe o no responde: lo que no se
//! puede comprobar (WebDAV/SharePoint) o existe sin permiso para este usuario se queda. Al quitarlas, las ancladas se
//! apuntan en los datos de AdminOps (cifrados si lo está el resto, Ajustes → Seguridad) para poder volver a anclarlas
//! cuando el servidor vuelva. La interfaz no recibe esas rutas en el id del arreglo: va una clave (`key`).

use super::parse;
use crate::shortcutfix::is_dead;
use crate::troubleshoot::{finding, fix, Finding};
use serde::{Deserialize, Serialize};
use std::time::Duration;

const WAIT: Duration = Duration::from_secs(150);
const QUICK_ACCESS: &str = "shell:::{679f85cb-0220-4080-b29b-5540cc05aab6}";
const FILE: &str = "explorador-quitadas.json";

/// Lo que hay de red en Acceso rápido y en Recientes, con su estado. Si `$quitar`, quita lo que no existe o no
/// responde (nunca lo «sin comprobar» ni lo que es solo «sin permiso»).
const SCAN_PS: &str = r#"$ErrorActionPreference = 'Continue'
$net = @{}
Get-ChildItem 'HKCU:\Network' -ErrorAction SilentlyContinue | ForEach-Object { $net[$_.PSChildName.ToUpper()] = 1 }
[IO.DriveInfo]::GetDrives() | Where-Object { $_.DriveType -eq 'Network' } | ForEach-Object { $net[$_.Name.Substring(0, 1).ToUpper()] = 1 }
function Es-Red([string]$p) { $p.StartsWith('\\') -or ($p -match '^([A-Za-z]):' -and $net.ContainsKey($Matches[1].ToUpper())) }
function Muerta([string]$st) { $st -eq 'missing' -or $st -eq 'down' }
$sh = New-Object -ComObject Shell.Application
$out = @(); $removed = @()
$qa = $sh.Namespace($inicio)
if ($qa) {
  foreach ($i in @($qa.Items())) {
    $p = "$($i.Path)"
    if (-not (Es-Red $p)) { continue }
    $pin = $false; try { $pin = [bool]$i.ExtendedProperty('System.Home.IsPinned') } catch { }
    $st = Test-Ruta $p
    $done = $false
    if ($quitar -and (Muerta $st)) {
      foreach ($v in @('unpinfromhome', 'removefromhome')) { try { $i.InvokeVerb($v) } catch { } }
      $done = $true
      if ($pin) { $removed += $p }
    }
    $out += [pscustomobject]@{ kind = $(if ($pin) { 'pinned' } else { 'frequent' }); path = $p; state = $st; removed = $done }
  }
}
$rec = [Environment]::GetFolderPath('Recent')
$ws = New-Object -ComObject WScript.Shell
foreach ($f in @(Get-ChildItem -LiteralPath $rec -Filter *.lnk -File -ErrorAction SilentlyContinue | Sort-Object LastWriteTime -Descending | Select-Object -First 300)) {
  try { $t = "$($ws.CreateShortcut($f.FullName).TargetPath)" } catch { continue }
  if (-not $t -or -not (Es-Red $t)) { continue }
  $st = Test-Ruta $t
  $done = $false
  if ($quitar -and (Muerta $st)) { Remove-Item -LiteralPath $f.FullName -Force -ErrorAction SilentlyContinue; $done = -not (Test-Path -LiteralPath $f.FullName) }
  $out += [pscustomobject]@{ kind = 'recent'; path = $t; state = $st; removed = $done }
}
$drv = @(Get-ChildItem 'HKCU:\Network' -ErrorAction SilentlyContinue | ForEach-Object { $r = "$((Get-ItemProperty -LiteralPath $_.PSPath -ErrorAction SilentlyContinue).RemotePath)"; [pscustomobject]@{ kind = 'drive'; path = ($_.PSChildName.ToUpper() + ': → ' + $r); state = (Test-Ruta $r); removed = $false } })
$out += $drv
ConvertTo-Json -InputObject @{ items = $out; removed = $removed } -Depth 3 -Compress
"#;

/// Vuelve a anclar en Acceso rápido las carpetas de `$datos` (lista JSON). Sin `$forzar`, solo si no están caídas (lo
/// «sin comprobar» y lo «sin permiso» se anclan: no se sabe si están caídas); con `$forzar`, siempre.
const REPIN_PS: &str = r#"$ErrorActionPreference = 'Continue'
$sh = New-Object -ComObject Shell.Application
$out = @(foreach ($p in (ConvertFrom-Json $datos)) {
  $st = Test-Ruta "$p"
  if (-not $forzar -and ($st -eq 'missing' -or $st -eq 'down')) { 'down'; continue }
  try { $sh.Namespace("$p").Self.InvokeVerb('pintohome'); 'ok' } catch { 'err' }
})
ConvertTo-Json -InputObject $out -Compress
"#;

#[derive(Deserialize, Debug, Clone, Default)]
#[serde(default)]
pub struct Item {
    /// pinned | frequent | recent | drive
    pub kind: String,
    pub path: String,
    /// ok | missing | down | denied | unknown
    pub state: String,
    pub removed: bool,
}

#[derive(Deserialize, Debug, Default)]
#[serde(default)]
struct Raw {
    #[serde(deserialize_with = "list")]
    items: Vec<Item>,
    #[serde(deserialize_with = "list")]
    removed: Vec<String>,
}

fn list<'de, D: serde::Deserializer<'de>, T: serde::de::DeserializeOwned>(d: D) -> Result<Vec<T>, D::Error> {
    let v = serde_json::Value::deserialize(d)?;
    Ok(match v {
        serde_json::Value::Null => vec![],
        serde_json::Value::Array(a) => a.into_iter().filter_map(|x| serde_json::from_value(x).ok()).collect(),
        other => serde_json::from_value(other).map(|x| vec![x]).unwrap_or_default(),
    })
}

/// Las ancladas que AdminOps quitó, para volver a anclarlas.
#[derive(Serialize, Deserialize, Debug, Clone, PartialEq)]
struct Unpinned {
    sid: String,
    path: String,
    at: i64,
}

fn unpinned_file() -> std::path::PathBuf {
    crate::paths::shared_data_dir_early().unwrap_or_else(std::env::temp_dir).join(FILE)
}

/// Con el cifrado de datos activado (Ajustes → Seguridad) se lee y se guarda cifrado (`datacrypt::PROTECTED`).
fn load_unpinned() -> Vec<Unpinned> {
    crate::paths::read_json(&unpinned_file())
}

fn save_unpinned(v: &[Unpinned]) {
    if let Err(e) = crate::paths::write_json(&unpinned_file(), &v) {
        log::warn!("Explorador: no se pudo apuntar lo quitado de Acceso rápido: {e}");
    }
}

fn sid() -> String {
    crate::target_user::get().map(|t| t.sid.clone()).unwrap_or_default()
}

/// La clave de una ruta para el id del arreglo (sin la ruta, que puede llevar el nombre del usuario).
fn key(path: &str) -> String {
    super::path_key(path)
}

fn place(kind: &str) -> &'static str {
    match kind {
        "pinned" => "anclada en Acceso rápido",
        "frequent" => "en Acceso rápido",
        "recent" => "en Recientes",
        _ => "unidad de red",
    }
}

fn state(s: &str) -> &'static str {
    match s {
        "down" => "no responde",
        "denied" => "sin permiso para este usuario",
        "unknown" => "sin comprobar",
        _ => "ya no existe",
    }
}

/// «que no responden», «que ya no existen» o las dos cosas, según lo que haya.
fn dead_title(dead: &[&Item]) -> String {
    let n = dead.len();
    let down = dead.iter().filter(|i| i.state == "down").count();
    let what = match (down, n - down) {
        (_, 0) if n == 1 => "que no responde",
        (_, 0) => "que no responden",
        (0, _) if n == 1 => "que ya no existe",
        (0, _) => "que ya no existen",
        _ => "que no responden o ya no existen",
    };
    format!("{n} {} de red {what} en el Explorador", if n == 1 { "ruta" } else { "rutas" })
}

pub fn findings(items: &[Item], unpinned: &[String]) -> Vec<Finding> {
    let mut out = Vec::new();
    let dead: Vec<&Item> = items.iter().filter(|i| i.kind != "drive" && is_dead(&i.state)).collect();
    if !dead.is_empty() {
        let pinned = dead.iter().filter(|i| i.kind == "pinned").count();
        let list = dead.iter().take(8).map(|i| format!("{} ({}, {})", crate::escalate::scrub(&i.path), place(&i.kind), state(&i.state))).collect::<Vec<_>>().join(" · ");
        let more = if dead.len() > 8 { format!(" · y {} más", dead.len() - 8) } else { String::new() };
        let repin = if pinned > 0 { " Las ancladas se apuntan para volver a anclarlas aquí mismo cuando el servidor vuelva." } else { "" };
        let n = dead.len();
        let label = if n == 1 { "Quitarla".to_string() } else { format!("Quitar las {n}") };
        out.push(
            finding("bad", dead_title(&dead), format!("El Explorador las intenta abrir al arrancar y se queda esperando: {list}{more}.{repin}"))
                .fixes(vec![fix("exp.clean", &label, false)]),
        );
    }
    for d in items.iter().filter(|i| i.kind == "drive" && is_dead(&i.state)) {
        out.push(
            finding("warn", format!("La unidad de red {} no responde", crate::escalate::scrub(d.path.split(" → ").next().unwrap_or(&d.path))), format!("{}: el Explorador también la espera al abrir «Este equipo». Revisa la carpeta compartida o desconéctala si ya no se usa.", crate::escalate::scrub(&d.path)))
                .page("network"),
        );
    }
    let unsure: Vec<&Item> = items.iter().filter(|i| i.state == "denied" || i.state == "unknown").collect();
    if !unsure.is_empty() {
        let list = unsure.iter().take(6).map(|i| format!("{} ({})", crate::escalate::scrub(&i.path), state(&i.state))).collect::<Vec<_>>().join(" · ");
        let more = if unsure.len() > 6 { format!(" · y {} más", unsure.len() - 6) } else { String::new() };
        out.push(finding(
            "info",
            format!("{} ruta(s) de red sin comprobar", unsure.len()),
            format!("{list}{more}. WebDAV/SharePoint o carpetas sin permiso para este usuario: no se sabe si están caídas, así que no se quitan."),
        ));
    }
    for p in unpinned {
        let k = key(p);
        out.push(
            finding("info", format!("Quitada de Acceso rápido: {}", crate::escalate::scrub(p)), "AdminOps la quitó porque no respondía. Si el servidor ya vuelve a estar, se puede anclar otra vez; «Anclarla igualmente» la ancla aunque la prueba diga que sigue sin responder.")
                .fixes(vec![fix(format!("exp.repin:{k}"), "Volver a anclarla", false), fix(format!("exp.repinforce:{k}"), "Anclarla igualmente", false)]),
        );
    }
    if !out.iter().any(|f| f.level == "bad" || f.level == "warn") {
        let n = items.iter().filter(|i| i.kind != "drive" && i.state == "ok").count();
        out.insert(
            0,
            finding("ok", "Ninguna ruta de red del Explorador está caída", match n {
                0 => "Ni Acceso rápido ni Recientes tienen carpetas de red que se hayan podido comprobar.".to_string(),
                1 => "La única ruta de red comprobada de Acceso rápido y Recientes responde.".to_string(),
                n => format!("Las {n} rutas de red comprobadas de Acceso rápido y Recientes responden."),
            }),
        );
    }
    out
}

fn scan(remove: bool) -> Result<Raw, String> {
    let script = format!("{}{}{}{}", crate::shortcutfix::TEST_PATH_PS, crate::ps::text_var("inicio", QUICK_ACCESS), if remove { "$quitar = $true\n" } else { "$quitar = $false\n" }, SCAN_PS);
    parse(&crate::shellopen::run_script_as_user(&script, WAIT)?)
}

fn mine(all: &[Unpinned]) -> Vec<String> {
    let s = sid();
    all.iter().filter(|u| u.sid == s).map(|u| u.path.clone()).collect()
}

pub fn check() -> Result<Vec<Finding>, String> {
    let raw = scan(false)?;
    Ok(findings(&raw.items, &mine(&load_unpinned())))
}

fn clean() -> Result<String, String> {
    // Si no se puede apuntar lo que se quita (datos cifrados y sin desbloquear), no se quita nada: las ancladas no se
    // podrían volver a anclar.
    if crate::datacrypt::enabled() && !crate::datacrypt::unlocked() {
        return Err(crate::datacrypt::LOCKED_MSG.into());
    }
    let raw = scan(true)?;
    let n = raw.items.iter().filter(|i| i.removed).count();
    if !raw.removed.is_empty() {
        let mut all = load_unpinned();
        let s = sid();
        let at = chrono::Utc::now().timestamp();
        for p in &raw.removed {
            if !all.iter().any(|u| u.sid == s && u.path.eq_ignore_ascii_case(p)) {
                all.push(Unpinned { sid: s.clone(), path: p.clone(), at });
            }
        }
        save_unpinned(&all);
    }
    // Lo que sigue ahí (Windows no dejó quitarlo) se vuelve a mirar.
    let left = scan(false)?.items.into_iter().filter(|i| i.kind != "drive" && is_dead(&i.state)).count();
    Ok(match (n, left) {
        (0, _) => "No había nada que quitar.".into(),
        (n, 0) => format!("Quitadas {n} ruta(s) que no respondían o ya no existían. Cierra las ventanas del Explorador y vuelve a abrirlo: ya no debería esperar."),
        (n, l) => format!("Quitadas {n}; {l} siguen ahí porque Windows no dejó quitarlas: quítalas a mano con el botón derecho → «Desanclar de Acceso rápido»."),
    })
}

/// La ruta (de este usuario) que corresponde a la clave del arreglo.
fn path_of(k: &str) -> Option<String> {
    mine(&load_unpinned()).into_iter().find(|p| key(p) == k)
}

fn repin(k: &str, force: bool) -> Result<String, String> {
    let path = path_of(k).ok_or("Esa carpeta ya no está en la lista: vuelve a comprobar.")?;
    let data = serde_json::to_string(&[&path]).map_err(|e| e.to_string())?;
    let script = format!("{}$forzar = ${force}\n{REPIN_PS}", crate::shortcutfix::TEST_PATH_PS);
    let out = crate::shellopen::run_script_as_user_with_data(&script, &data, WAIT)?;
    let r: Vec<String> = match serde_json::from_str::<serde_json::Value>(out.trim()) {
        Ok(serde_json::Value::Array(a)) => a.into_iter().filter_map(|x| x.as_str().map(String::from)).collect(),
        Ok(serde_json::Value::String(s)) => vec![s],
        _ => vec![],
    };
    match r.first().map(String::as_str) {
        Some("ok") => {
            let s = sid();
            let mut all = load_unpinned();
            all.retain(|u| !(u.sid == s && u.path.eq_ignore_ascii_case(&path)));
            save_unpinned(&all);
            Ok("Anclada otra vez en Acceso rápido.".into())
        }
        Some("down") => Err("Esa carpeta sigue sin responder: no se ancla para que el Explorador no vuelva a congelarse. Si sabes que funciona, usa «Anclarla igualmente».".into()),
        _ => Err("Windows no dejó anclarla. Ánclala a mano: botón derecho sobre la carpeta → «Anclar a Acceso rápido».".into()),
    }
}

fn is_key(arg: &str) -> bool {
    super::is_path_key(arg)
}

pub fn run(kind: &str, arg: &str) -> Option<Result<String, String>> {
    Some(match kind {
        "exp.clean" => clean(),
        "exp.repin" if is_key(arg) => repin(arg, false),
        "exp.repinforce" if is_key(arg) => repin(arg, true),
        _ => return None,
    })
}

pub fn title(kind: &str) -> Option<&'static str> {
    Some(match kind {
        "exp.clean" => "Quitar del Explorador las rutas de red que no responden o ya no existen",
        "exp.repin" => "Volver a anclar una carpeta en Acceso rápido",
        "exp.repinforce" => "Anclar una carpeta en Acceso rápido aunque no responda",
        _ => return None,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn it(kind: &str, path: &str, state: &str) -> Item {
        Item { kind: kind.into(), path: path.into(), state: state.into(), removed: false }
    }

    #[test]
    fn rutas_caidas() {
        let items = vec![it("pinned", r"\\srv-viejo\escaneos", "down"), it("recent", r"\\srv-viejo\rrhh\a.docx", "missing"), it("pinned", r"\\srv\docs", "ok"), it("drive", r"Z: → \\srv-viejo\conta", "down")];
        let f = findings(&items, &[]);
        assert_eq!(f[0].level, "bad");
        assert_eq!(f[0].title, "2 rutas de red que no responden o ya no existen en el Explorador");
        assert_eq!(f[0].fixes[0].label, "Quitar las 2");
        assert!(f[0].detail.contains("volver a anclarlas"));
        assert!(f[1].title.contains("Z:"));
        assert_eq!(f[1].page, Some("network"));
    }

    #[test]
    fn titulo_segun_lo_que_hay() {
        let one = it("recent", r"\\s\c\a", "missing");
        assert_eq!(dead_title(&[&one]), "1 ruta de red que ya no existe en el Explorador");
        let a = it("recent", r"\\s\c\a", "down");
        let b = it("recent", r"\\s\c\b", "down");
        assert_eq!(dead_title(&[&a, &b]), "2 rutas de red que no responden en el Explorador");
    }

    /// WebDAV/SharePoint y «sin permiso» no se cuentan como caídas ni se ofrecen para quitar.
    #[test]
    fn sin_comprobar_no_se_quita() {
        let items = vec![it("pinned", r"\\empresa.sharepoint.com@SSL\DavWWWRoot\docs", "unknown"), it("recent", r"\\srv\rrhh\nomina.xlsx", "denied"), it("drive", r"S: → \\x@SSL\DavWWWRoot", "unknown")];
        let f = findings(&items, &[]);
        assert_eq!(f[0].level, "ok");
        assert!(f.iter().all(|x| x.fixes.is_empty()));
        assert!(f.iter().any(|x| x.level == "info" && x.title.starts_with("3 ruta(s) de red sin comprobar")));
    }

    #[test]
    fn todo_bien_y_para_volver_a_anclar() {
        let f = findings(&[it("pinned", r"\\srv\docs", "ok")], &[r"\\srv-viejo\escaneos".into()]);
        assert_eq!(f[0].level, "ok");
        assert!(f[0].detail.contains("La única"));
        // El id lleva una clave, no la ruta (que puede llevar el nombre del usuario).
        let k = key(r"\\srv-viejo\escaneos");
        assert_eq!(f[1].fixes[0].id, format!("exp.repin:{k}"));
        assert_eq!(f[1].fixes[1].id, format!("exp.repinforce:{k}"));
        assert!(!f[1].fixes[0].id.contains('\\'));
        let user = findings(&[], &[r"C:\Users\juan\Documentos".into()]);
        assert!(user.iter().flat_map(|x| x.fixes.iter()).all(|x| !x.id.to_lowercase().contains("juan")));
        assert!(user.iter().all(|x| !x.title.contains("juan")));
    }

    #[test]
    fn claves() {
        assert_eq!(key(r"\\SRV\Docs"), key(r"\\srv\docs"));
        assert_ne!(key(r"\\srv\docs"), key(r"\\srv\doc"));
        assert!(is_key(&key("x")));
        assert!(!is_key(r"\\srv\docs"));
    }

    #[test]
    fn json() {
        let r: Raw = serde_json::from_str(r#"{"items":{"kind":"recent","path":"\\\\s\\c","state":"down","removed":false},"removed":null}"#).unwrap();
        assert_eq!(r.items.len(), 1);
        assert!(r.removed.is_empty());
    }

    #[test]
    fn solo_claves_para_anclar() {
        assert!(run("exp.repin", "calc.exe").is_none());
        assert!(run("exp.repin", r"\\srv\docs").is_none());
        assert!(run("exp.repinforce", "").is_none());
    }

    /// El archivo de lo quitado se cifra con el resto de datos (Ajustes → Seguridad).
    #[test]
    fn se_cifra_con_el_resto() {
        assert!(crate::datacrypt::is_protected(std::path::Path::new(FILE)));
    }

    #[test]
    fn scripts_parse() {
        for s in [SCAN_PS, REPIN_PS] {
            let e = crate::ps::parse_errors(&format!("{}$forzar = $false\n{s}", crate::shortcutfix::TEST_PATH_PS));
            assert!(e.is_empty(), "{e}");
        }
    }
}
