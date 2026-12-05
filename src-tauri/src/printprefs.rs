//! «Las hojas salen cortadas, a doble cara o en color sin querer»: una impresora instalada en A4 corta los documentos
//! en papel Carta, otra imprime a doble cara o en color por defecto y gasta tóner caro.
//!
//! Para cada impresora: el papel (Carta, Oficio, A4), una o dos caras y color o blanco y negro, que se dejan fijos
//! **solo para el usuario de la sesión** (su «preferencia», como en «Preferencias de impresión») o **para todos**
//! (la configuración de la impresora; pide modo técnico y solo vale con las impresoras de este equipo, no con las
//! conectadas desde un servidor). Con System.Printing (los mismos tickets que usa Windows al imprimir), validados por
//! el driver antes de guardarlos: lo que la impresora no admite no se guarda.

use serde::{Deserialize, Serialize};
use std::time::Duration;

const WAIT: Duration = Duration::from_secs(60);

pub const PAPERS: &[&str] = &["NorthAmericaLetter", "NorthAmericaLegal", "ISOA4"];
pub const DUPLEXES: &[&str] = &["OneSided", "TwoSidedLongEdge", "TwoSidedShortEdge"];
pub const COLORS: &[&str] = &["Color", "Grayscale", "Monochrome"];

const PRELUDE: &str = r#"$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Printing, ReachFramework
$srv = New-Object System.Printing.LocalPrintServer
$types = [System.Printing.EnumeratedPrintQueueTypes[]]@([System.Printing.EnumeratedPrintQueueTypes]::Local, [System.Printing.EnumeratedPrintQueueTypes]::Connections)
"#;

const READ_PS: &str = r#"$out = @(foreach ($q in $srv.GetPrintQueues($types)) {
  if ($q.FullName -match '(?i)fax|onenote|xps document writer') { continue }
  try {
    $u = $q.UserPrintTicket; $d = $q.DefaultPrintTicket; if (-not $u) { $u = $d }
    $c = $q.GetPrintCapabilities()
    [pscustomobject]@{
      name = $q.FullName; remote = $q.FullName.StartsWith('\\')
      paper = "$($u.PageMediaSize.PageMediaSizeName)"; duplex = "$($u.Duplexing)"; color = "$($u.OutputColor)"
      allPaper = "$($d.PageMediaSize.PageMediaSizeName)"; allDuplex = "$($d.Duplexing)"; allColor = "$($d.OutputColor)"
      papers = @($c.PageMediaSizeCapability | ForEach-Object { "$($_.PageMediaSizeName)" } | Where-Object { $_ -in $papeles })
      duplexes = @($c.DuplexingCapability | ForEach-Object { "$_" })
      colors = @($c.OutputColorCapability | ForEach-Object { "$_" })
    }
  } catch { }
})
ConvertTo-Json -InputObject $out -Depth 3 -Compress
"#;

/// Cambia el ticket del usuario (`$todos = $false`) o el de la impresora (`$todos = $true`).
const SET_PS: &str = r#"$q = $null
if ($todos) { $q = New-Object System.Printing.PrintQueue($srv, $impresora, [System.Printing.PrintSystemDesiredAccess]::AdministratePrinter) }
else { $q = @($srv.GetPrintQueues($types) | Where-Object { $_.FullName -eq $impresora }) | Select-Object -First 1 }
if (-not $q) { throw 'No se encuentra esa impresora.' }
$base = if ($todos -or -not $q.UserPrintTicket) { $q.DefaultPrintTicket } else { $q.UserPrintTicket }
"antes|$($base.PageMediaSize.PageMediaSizeName)|$($base.Duplexing)|$($base.OutputColor)"
$t = $base.Clone()
$c = $q.GetPrintCapabilities()
if ($papel) { $m = @($c.PageMediaSizeCapability | Where-Object { "$($_.PageMediaSizeName)" -eq $papel }) | Select-Object -First 1; if (-not $m) { throw 'La impresora no admite ese papel.' }; $t.PageMediaSize = $m }
if ($caras) { $t.Duplexing = [System.Printing.Duplexing]$caras }
if ($color) { $t.OutputColor = [System.Printing.OutputColor]$color }
$v = $q.MergeAndValidatePrintTicket($base, $t).ValidatedPrintTicket
if ($todos) { $q.DefaultPrintTicket = $v } else { $q.UserPrintTicket = $v }
$q.Commit()
"$($v.PageMediaSize.PageMediaSizeName)|$($v.Duplexing)|$($v.OutputColor)"
"#;

#[derive(Deserialize, Serialize, Debug, Clone, Default, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct PrintPref {
    pub name: String,
    /// Conectada desde un servidor (\\servidor\impresora): «para todos» se cambia en el servidor.
    pub remote: bool,
    /// Lo que usa el usuario de la sesión.
    pub paper: String,
    pub duplex: String,
    pub color: String,
    /// Lo de la impresora (para todos).
    pub all_paper: String,
    pub all_duplex: String,
    pub all_color: String,
    #[serde(deserialize_with = "strings")]
    pub papers: Vec<String>,
    #[serde(deserialize_with = "strings")]
    pub duplexes: Vec<String>,
    #[serde(deserialize_with = "strings")]
    pub colors: Vec<String>,
}

fn strings<'de, D: serde::Deserializer<'de>>(d: D) -> Result<Vec<String>, D::Error> {
    Ok(match serde_json::Value::deserialize(d)? {
        serde_json::Value::Array(a) => a.into_iter().filter_map(|x| x.as_str().map(String::from)).collect(),
        serde_json::Value::String(s) => vec![s],
        _ => vec![],
    })
}

fn papers_var() -> String {
    format!("$papeles = @({})\n", PAPERS.iter().map(|p| format!("'{p}'")).collect::<Vec<_>>().join(", "))
}

pub fn parse_list(out: &str) -> Result<Vec<PrintPref>, String> {
    let v: serde_json::Value = serde_json::from_str(out.trim()).map_err(|e| format!("Respuesta inesperada: {e}"))?;
    Ok(match v {
        serde_json::Value::Array(a) => a.into_iter().filter_map(|x| serde_json::from_value(x).ok()).collect(),
        o @ serde_json::Value::Object(_) => serde_json::from_value(o).map(|x| vec![x]).unwrap_or_default(),
        _ => vec![],
    })
}

/// Las impresoras del usuario de la sesión con lo que tienen puesto (para él y para todos).
#[tauri::command(async)]
pub fn print_prefs() -> Result<Vec<PrintPref>, String> {
    let out = crate::shellopen::run_script_as_user(&format!("{PRELUDE}{}{READ_PS}", papers_var()), WAIT)?;
    parse_list(&out)
}

#[derive(Deserialize, Debug, Clone)]
#[serde(rename_all = "camelCase")]
pub struct PrintPrefChange {
    pub printer: String,
    /// Vacío: no se cambia.
    pub paper: String,
    pub duplex: String,
    pub color: String,
    /// Para todos los usuarios (la configuración de la impresora), además del usuario de la sesión.
    pub all: bool,
}

/// ¿Es un cambio válido? Solo los valores conocidos (o vacío) y un nombre de impresora razonable.
pub fn validate(c: &PrintPrefChange) -> Result<(), String> {
    let ok = |v: &str, list: &[&str]| v.is_empty() || list.contains(&v);
    if c.printer.trim().is_empty() || c.printer.len() > 300 || c.printer.contains(['\n', '\r', '\0']) {
        return Err("Impresora no válida.".into());
    }
    if !ok(&c.paper, PAPERS) || !ok(&c.duplex, DUPLEXES) || !ok(&c.color, COLORS) {
        return Err("Preferencia no válida.".into());
    }
    if c.paper.is_empty() && c.duplex.is_empty() && c.color.is_empty() {
        return Err("No hay nada que cambiar.".into());
    }
    if c.all && c.printer.starts_with(r"\\") {
        return Err("Esta impresora está conectada desde otro equipo: «para todos» se cambia en ese servidor. Aquí, solo para este usuario.".into());
    }
    Ok(())
}

fn set_script(c: &PrintPrefChange, all: bool) -> String {
    format!(
        "{PRELUDE}{}{}{}{}$todos = ${all}\n{SET_PS}",
        crate::ps::text_var("impresora", &c.printer),
        crate::ps::text_var("papel", &c.paper),
        crate::ps::text_var("caras", &c.duplex),
        crate::ps::text_var("color", &c.color),
    )
}

/// Deja fijas las preferencias de una impresora: para el usuario de la sesión y, si `all`, para todos. Devuelve lo
/// que quedó (el driver puede ajustar algo). Queda en el Historial con su «Deshacer» (lo que había antes).
#[tauri::command(async)]
pub fn print_prefs_set(app: tauri::AppHandle, change: PrintPrefChange) -> Result<String, String> {
    let title = if change.all { "Preferencias de impresión fijas para todos los usuarios" } else { "Preferencias de impresión fijas para este usuario" };
    let (r, backups) = match set(&change) {
        Ok((msg, b)) => (Ok(msg), b),
        Err(e) => (Err(e), Vec::new()),
    };
    crate::tweaks::record_undoable(&app, title, backups, &r);
    r
}

/// Lo que contesta `SET_PS`: lo que había (`antes|papel|caras|color`) y lo que quedó (`papel|caras|color`).
pub fn parse_set(out: &str) -> ([String; 3], [String; 3]) {
    let three = |s: &str| {
        let mut p = s.trim().split('|').map(|x| x.trim().to_string());
        [p.next().unwrap_or_default(), p.next().unwrap_or_default(), p.next().unwrap_or_default()]
    };
    let lines: Vec<&str> = out.lines().map(str::trim).filter(|l| !l.is_empty()).collect();
    let before = lines.iter().find_map(|l| l.strip_prefix("antes|")).map(three).unwrap_or_default();
    let after = lines.iter().rev().find(|l| !l.starts_with("antes|")).map(|l| three(l)).unwrap_or_default();
    (before, after)
}

/// Cómo deshacer: lo que había en lo que se cambió (lo que no se tocó queda vacío). `None` si no se sabe nada.
pub fn undo_of(c: &PrintPrefChange, all: bool, before: &[String; 3]) -> Option<crate::tweaks::journal::Backup> {
    let pick = |changed: &str, prev: &str| if changed.is_empty() { String::new() } else { prev.to_string() };
    let (paper, duplex, color) = (pick(&c.paper, &before[0]), pick(&c.duplex, &before[1]), pick(&c.color, &before[2]));
    if paper.is_empty() && duplex.is_empty() && color.is_empty() {
        return None;
    }
    Some(crate::tweaks::journal::Backup::PrintPrefs { printer: c.printer.clone(), all, paper, duplex, color })
}

fn summary(after: &[String; 3]) -> String {
    format!("{} · {} · {}", paper_label(&after[0]), duplex_label(&after[1]), color_label(&after[2]))
}

fn set(c: &PrintPrefChange) -> Result<(String, Vec<crate::tweaks::journal::Backup>), String> {
    validate(c)?;
    let mut backups = Vec::new();
    let mut for_all = None;
    if c.all {
        if !crate::elevation::is_elevated() {
            return Err("Para dejarlas fijas para todos hace falta pasar a modo técnico.".into());
        }
        let out = crate::ps::powershell_opts(&set_script(c, true), crate::ps::Opts { timeout: Some(WAIT), task: None })?;
        let (before, after) = parse_set(&out);
        backups.extend(undo_of(c, true, &before));
        for_all = Some(after);
    }
    // El usuario de la sesión también: su preferencia manda sobre la de la impresora.
    match crate::shellopen::run_script_as_user(&set_script(c, false), WAIT) {
        Ok(out) => {
            let (before, after) = parse_set(&out);
            backups.extend(undo_of(c, false, &before));
            Ok((
                format!(
                    "Fijadas{}: {}.{}",
                    if c.all { " para todos" } else { " para este usuario" },
                    summary(&after),
                    if c.all { " Quien ya había cambiado sus preferencias en su sesión conserva las suyas." } else { "" }
                ),
                backups,
            ))
        }
        // Para todos sí cambió: se cuenta, con lo que falló.
        Err(e) => match for_all {
            Some(after) => Ok((format!("Fijadas para todos: {}. Para este usuario no se pudo ({e}): en su sesión puede seguir con las suyas.", summary(&after)), backups)),
            None => Err(e),
        },
    }
}

/// «Deshacer» del Historial: vuelve a poner lo que había (`all`: en la impresora, en modo técnico; si no, como el
/// usuario de la sesión). Solo lo que no está vacío.
pub(crate) fn restore(printer: &str, all: bool, paper: &str, duplex: &str, color: &str) -> Result<(), String> {
    let c = PrintPrefChange { printer: printer.into(), paper: paper.into(), duplex: duplex.into(), color: color.into(), all };
    if c.printer.trim().is_empty() || c.printer.contains(['\n', '\r', '\0']) || [paper, duplex, color].iter().any(|v| v.len() > 80 || v.contains(['\n', '\r', '\0'])) {
        return Err("Impresora no válida.".into());
    }
    if paper.is_empty() && duplex.is_empty() && color.is_empty() {
        return Ok(());
    }
    if all {
        if !crate::elevation::is_elevated() {
            return Err("Para deshacer lo de todos hace falta pasar a modo técnico.".into());
        }
        crate::ps::powershell_opts(&set_script(&c, true), crate::ps::Opts { timeout: Some(WAIT), task: None }).map(|_| ())
    } else {
        crate::shellopen::run_script_as_user(&set_script(&c, false), WAIT).map(|_| ())
    }
}

pub fn paper_label(p: &str) -> String {
    match p {
        "NorthAmericaLetter" => "Carta".into(),
        "NorthAmericaLegal" => "Oficio".into(),
        "ISOA4" => "A4".into(),
        "" => "papel sin cambiar".into(),
        o => o.into(),
    }
}

pub fn duplex_label(d: &str) -> &'static str {
    match d {
        "OneSided" => "una cara",
        "TwoSidedLongEdge" => "doble cara (borde largo)",
        "TwoSidedShortEdge" => "doble cara (borde corto)",
        _ => "caras sin cambiar",
    }
}

pub fn color_label(c: &str) -> &'static str {
    match c {
        "Color" => "color",
        "Grayscale" => "escala de grises",
        "Monochrome" => "blanco y negro",
        _ => "color sin cambiar",
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn ch(printer: &str, paper: &str, all: bool) -> PrintPrefChange {
        PrintPrefChange { printer: printer.into(), paper: paper.into(), duplex: String::new(), color: String::new(), all }
    }

    #[test]
    fn validar() {
        assert!(validate(&ch("RICOH IM C3000", "NorthAmericaLetter", true)).is_ok());
        assert!(validate(&ch("RICOH", "A3", false)).is_err());
        assert!(validate(&ch("RICOH", "", false)).is_err());
        assert!(validate(&ch(r"\\srv\RICOH", "ISOA4", true)).unwrap_err().contains("servidor"));
        assert!(validate(&ch(r"\\srv\RICOH", "ISOA4", false)).is_ok());
        assert!(validate(&ch("a\nb", "ISOA4", false)).is_err());
    }

    #[test]
    fn lista_de_una_o_varias() {
        let one = parse_list(r#"{"name":"RICOH","remote":false,"paper":"ISOA4","duplex":"TwoSidedLongEdge","color":"Color","allPaper":"ISOA4","allDuplex":"","allColor":"Color","papers":"ISOA4","duplexes":["OneSided"],"colors":null}"#).unwrap();
        assert_eq!(one.len(), 1);
        assert_eq!(one[0].papers, vec!["ISOA4".to_string()]);
        assert!(one[0].colors.is_empty());
        assert_eq!(parse_list("[]").unwrap().len(), 0);
    }

    #[test]
    fn lo_de_antes_para_deshacer() {
        let (before, after) = parse_set("antes|ISOA4|TwoSidedLongEdge|Color\r\nNorthAmericaLetter|TwoSidedLongEdge|Color\r\n");
        assert_eq!(before, ["ISOA4".to_string(), "TwoSidedLongEdge".into(), "Color".into()]);
        assert_eq!(after[0], "NorthAmericaLetter");
        // Solo lo que se cambió (el papel) se apunta para deshacer.
        match undo_of(&ch("RICOH", "NorthAmericaLetter", true), true, &before) {
            Some(crate::tweaks::journal::Backup::PrintPrefs { printer, all, paper, duplex, color }) => {
                assert_eq!((printer.as_str(), all, paper.as_str(), duplex.as_str(), color.as_str()), ("RICOH", true, "ISOA4", "", ""));
            }
            other => panic!("{other:?}"),
        }
        // Sin saber lo de antes, no hay nada que deshacer.
        assert!(undo_of(&ch("RICOH", "ISOA4", false), false, &Default::default()).is_none());
        let (b, a) = parse_set("");
        assert!(b[0].is_empty() && a[0].is_empty());
    }

    #[test]
    fn nombres() {
        assert_eq!(paper_label("NorthAmericaLegal"), "Oficio");
        assert_eq!(duplex_label("TwoSidedLongEdge"), "doble cara (borde largo)");
        assert_eq!(color_label("Monochrome"), "blanco y negro");
    }

    #[test]
    fn scripts_parse() {
        let e = crate::ps::parse_errors(&format!("{PRELUDE}{}{READ_PS}", papers_var()));
        assert!(e.is_empty(), "{e}");
        let e = crate::ps::parse_errors(&set_script(&ch("RICOH", "ISOA4", true), true));
        assert!(e.is_empty(), "{e}");
    }
}
