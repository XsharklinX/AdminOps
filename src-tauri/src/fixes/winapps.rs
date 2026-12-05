//! «La Calculadora, Fotos o Recortes no abren»: las apps que vienen con Windows se abren y se cierran solas, o ni
//! aparecen. Suele ser su registro para el usuario, que se estropea (una actualización a medias, un perfil copiado);
//! volver a registrarlas lo arregla sin perder nada. Si la app ya no está, se reinstala desde la Microsoft Store.
//!
//! Las apps son de cada usuario: se miran y se arreglan como el usuario de la sesión. Que «se cierra al abrir» sale
//! de los cierres inesperados de los últimos 7 días (evento 1000 del registro Aplicación).
//!
//! El Bloc de notas y Paint de Windows 10 (y de algunas ediciones de Windows 11) son los clásicos, sin paquete de la
//! Store: si está el clásico y no el paquete, no es un problema. Para volver a registrar una app hay que cerrarla: solo
//! se cierra la app de la Store (nunca el Bloc de notas o Paint clásicos) y, si está abierta, el botón lo avisa antes.

use super::parse;
use crate::troubleshoot::{finding, fix, fix_confirm, Finding};
use serde::Deserialize;
use std::time::Duration;

/// [paquete, nombre, id de la Store, programas de la app (separados por `|`), programa clásico en System32 o vacío].
pub const APPS: &[(&str, &str, &str, &str, &str)] = &[
    ("Microsoft.WindowsCalculator", "Calculadora", "9WZDNCRFHVN5", "CalculatorApp.exe|Calculator.exe", ""),
    ("Microsoft.Windows.Photos", "Fotos", "9WZDNCRFJBH4", "Photos.exe|Microsoft.Photos.exe", ""),
    ("Microsoft.ScreenSketch", "Recortes", "9MZ95KL8MR0L", "SnippingTool.exe|ScreenSketch.exe", ""),
    ("Microsoft.WindowsNotepad", "Bloc de notas", "9MSMLRH6LZF3", "Notepad.exe", "notepad.exe"),
    ("Microsoft.Paint", "Paint", "9PCFS5B6T72H", "mspaint.exe", "mspaint.exe"),
    ("Microsoft.WindowsCamera", "Cámara", "9WZDNCRFJBBG", "WindowsCamera.exe", ""),
];

/// Lo que se espera a cada app al arreglarla (registrar o reinstalar con winget). Cada app va en su propia llamada:
/// en modo técnico es una tarea programada que Windows corta a los 10 minutos (`shellopen::as_user_script`).
const PER_APP_SECS: u64 = 420;

/// Estado de cada app: instalada, su registro, los cierres de la semana, si está el clásico y si está abierta (solo
/// cuenta la app de la Store, que es la que se cierra al arreglarla).
const READ_PS: &str = r#"$ErrorActionPreference = 'Continue'
$ev = @(Get-WinEvent -FilterHashtable @{ LogName = 'Application'; Id = 1000; StartTime = (Get-Date).AddDays(-7) } -MaxEvents 1000 -ErrorAction SilentlyContinue | ForEach-Object { "$($_.Properties[0].Value)" })
$out = @(foreach ($a in (ConvertFrom-Json $apps)) {
  $p = Get-AppxPackage -Name $a.name -ErrorAction SilentlyContinue | Select-Object -First 1
  $exes = @("$($a.exe)".Split('|') | Where-Object { $_ })
  $classic = [bool]($a.classic -and (Test-Path -LiteralPath (Join-Path ([Environment]::GetFolderPath('System')) $a.classic)))
  $open = $false
  if ($p) { $open = [bool](@(Get-Process -Name @($exes | ForEach-Object { [IO.Path]::GetFileNameWithoutExtension($_) }) -ErrorAction SilentlyContinue | Where-Object { "$($_.Path)" -like ($p.InstallLocation + '\*') }).Count) }
  [pscustomobject]@{ name = $a.name; installed = [bool]$p; status = "$($p.Status)"; crashes = @($ev | Where-Object { $exes -contains $_ }).Count; classic = $classic; open = $open }
})
ConvertTo-Json -InputObject $out -Compress
"#;

/// Vuelve a registrar (o reinstala) las apps de `$apps`. Antes cierra la app si está abierta, pero solo la de la Store
/// (la que está en la carpeta del paquete): el Bloc de notas o Paint clásicos no se tocan.
const FIX_PS: &str = r#"$ErrorActionPreference = 'Continue'
$out = @(foreach ($a in (ConvertFrom-Json $apps)) {
  try {
    $p = Get-AppxPackage -Name $a.name -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($p) {
      $names = @("$($a.exe)".Split('|') | Where-Object { $_ } | ForEach-Object { [IO.Path]::GetFileNameWithoutExtension($_) })
      Get-Process -Name $names -ErrorAction SilentlyContinue | Where-Object { "$($_.Path)" -like ($p.InstallLocation + '\*') } | Stop-Process -Force -ErrorAction SilentlyContinue
      Add-AppxPackage -DisableDevelopmentMode -Register (Join-Path $p.InstallLocation 'AppxManifest.xml') -ErrorAction Stop
      'registered'
    } else {
      $o = & winget.exe install --id $a.store --source msstore --accept-package-agreements --accept-source-agreements --silent --disable-interactivity 2>&1 | Out-String
      if ($LASTEXITCODE -eq 0) { 'installed' } else { 'err|winget ' + $LASTEXITCODE }
    }
  } catch { 'err|' + $_.Exception.Message }
})
ConvertTo-Json -InputObject $out -Compress
"#;

#[derive(Deserialize, Debug, Clone, Default, PartialEq)]
#[serde(default)]
pub struct State {
    pub name: String,
    pub installed: bool,
    pub status: String,
    pub crashes: u32,
    /// Está la versión clásica (Bloc de notas, Paint) en System32.
    pub classic: bool,
    /// La app de la Store está abierta: al arreglarla se cierra.
    pub open: bool,
}

fn label(name: &str) -> &'static str {
    APPS.iter().find(|a| a.0 == name).map_or("App de Windows", |a| a.1)
}

/// Lo que le pasa, o None si está bien.
pub fn problem(s: &State) -> Option<String> {
    if !s.installed {
        // Windows 10 (o una edición sin la app de la Store) con el clásico: es lo normal.
        if s.classic {
            return None;
        }
        return Some("No está instalada".into());
    }
    if !s.status.is_empty() && !s.status.eq_ignore_ascii_case("Ok") {
        return Some(format!("Registro dañado ({})", s.status));
    }
    if s.crashes >= 2 {
        return Some(format!("Se cerró sola {} veces esta semana", s.crashes));
    }
    None
}

/// El aviso antes de arreglar, si alguna de esas apps está abierta (se cierra para volver a registrarla).
fn close_warning<'a>(states: impl IntoIterator<Item = &'a State>) -> Option<String> {
    let open: Vec<&str> = states.into_iter().filter(|s| s.installed && s.open).map(|s| label(&s.name)).collect();
    match open.len() {
        0 => None,
        1 => Some(format!("{} está abierta y se cerrará para volver a registrarla. Guarda antes lo que tengas en ella.", open[0])),
        _ => Some(format!("Se cerrarán {}, que están abiertas, para volver a registrarlas. Guarda antes lo que tengas en ellas.", open.join(", "))),
    }
}

fn fix_with(id: String, label: &str, warn: Option<String>) -> crate::troubleshoot::Fix {
    match warn {
        Some(w) => fix_confirm(id, label, false, &w),
        None => fix(id, label, false),
    }
}

pub fn findings(states: &[State]) -> Vec<Finding> {
    let bad: Vec<(&State, String)> = states.iter().filter_map(|s| problem(s).map(|p| (s, p))).collect();
    let mut out = Vec::new();
    for (s, p) in &bad {
        let how = if s.installed { "Volver a registrarla (no se pierde nada)" } else { "Reinstalarla desde la Microsoft Store" };
        let level = if s.installed { "bad" } else { "warn" };
        out.push(finding(level, format!("{}: {}", label(&s.name), p.to_lowercase()), format!("{how}.")).fixes(vec![fix_with(format!("apx.fix:{}", s.name), if s.installed { "Volver a registrarla" } else { "Reinstalarla" }, close_warning([*s]))]));
    }
    if bad.len() > 1 {
        out.insert(
            0,
            finding("bad", format!("{} apps de Windows con problemas", bad.len()), bad.iter().map(|(s, p)| format!("{}: {}", label(&s.name), p.to_lowercase())).collect::<Vec<_>>().join(" · "))
                .fixes(vec![fix_with("apx.all".into(), &format!("Arreglar las {}", bad.len()), close_warning(bad.iter().map(|(s, _)| *s)))]),
        );
    }
    if out.is_empty() {
        let names = states.iter().filter(|s| s.installed).map(|s| label(&s.name)).collect::<Vec<_>>().join(", ");
        out.push(
            finding("ok", "Las apps de Windows están bien", format!("{names}: registradas y sin cierres inesperados esta semana. Si una no abre, vuelve a registrarla igualmente."))
                .fixes(vec![fix_with("apx.all.force".into(), "Volver a registrarlas todas", close_warning(states.iter()))]),
        );
    }
    out
}

fn list(names: &[&str]) -> String {
    let v: Vec<serde_json::Value> = APPS.iter().filter(|a| names.is_empty() || names.contains(&a.0)).map(|a| serde_json::json!({ "name": a.0, "store": a.2, "exe": a.3, "classic": a.4 })).collect();
    serde_json::to_string(&v).unwrap_or_else(|_| "[]".into())
}

fn as_user(script: &str, names: &[&str], secs: u64) -> Result<String, String> {
    crate::shellopen::run_script_as_user(&format!("{}{script}", crate::ps::text_var("apps", &list(names))), Duration::from_secs(secs))
}

fn read() -> Result<Vec<State>, String> {
    let out = as_user(READ_PS, &[], 60)?;
    Ok(match serde_json::from_str::<serde_json::Value>(out.trim()).map_err(|e| format!("Respuesta inesperada: {e}"))? {
        serde_json::Value::Array(a) => a.into_iter().filter_map(|x| serde_json::from_value(x).ok()).collect(),
        v @ serde_json::Value::Object(_) => serde_json::from_value(v).map(|x| vec![x]).unwrap_or_default(),
        _ => vec![],
    })
}

pub fn check() -> Result<Vec<Finding>, String> {
    Ok(findings(&read()?))
}

/// Arregla una app (como el usuario) y devuelve `registered`, `installed` o `err|…`.
fn fix_one(name: &str) -> String {
    match as_user(FIX_PS, &[name], PER_APP_SECS).and_then(|out| parse::<serde_json::Value>(&out)) {
        Ok(serde_json::Value::Array(a)) => a.first().and_then(|x| x.as_str()).unwrap_or("").to_string(),
        Ok(serde_json::Value::String(s)) => s,
        Ok(_) => String::new(),
        Err(e) => format!("err|{e}"),
    }
}

fn fix_apps(names: &[&str]) -> Result<String, String> {
    if names.is_empty() {
        return Ok("No había ninguna app que arreglar.".into());
    }
    let mut ok = Vec::new();
    let mut bad = Vec::new();
    // Una llamada por app: cada una cabe en el tope de la tarea que la ejecuta como el usuario.
    for n in names {
        match fix_one(n).as_str() {
            "registered" => ok.push(format!("{}: registrada de nuevo", label(n))),
            "installed" => ok.push(format!("{}: reinstalada", label(n))),
            e => bad.push(format!("{}: {}", label(n), crate::escalate::scrub(e.trim_start_matches("err|")).trim())),
        }
    }
    if ok.is_empty() {
        return Err(format!("No se pudo arreglar. {}", bad.join(" · ")));
    }
    Ok(format!("{}.{}", ok.join(" · "), if bad.is_empty() { String::new() } else { format!(" No se pudo: {}.", bad.join(" · ")) }))
}

pub fn run(kind: &str, arg: &str) -> Option<Result<String, String>> {
    Some(match kind {
        "apx.fix" => match APPS.iter().find(|a| a.0 == arg) {
            Some(a) => fix_apps(&[a.0]),
            None => Err("App desconocida.".into()),
        },
        "apx.all" => read().and_then(|s| fix_apps(&s.iter().filter(|x| problem(x).is_some()).filter_map(|x| APPS.iter().find(|a| a.0 == x.name).map(|a| a.0)).collect::<Vec<_>>())),
        "apx.all.force" => read().and_then(|s| fix_apps(&s.iter().filter(|x| x.installed).filter_map(|x| APPS.iter().find(|a| a.0 == x.name).map(|a| a.0)).collect::<Vec<_>>())),
        _ => return None,
    })
}

pub fn title(kind: &str) -> Option<&'static str> {
    Some(match kind {
        "apx.fix" => "Volver a registrar o reinstalar una app de Windows",
        "apx.all" | "apx.all.force" => "Volver a registrar las apps de Windows",
        _ => return None,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn st(name: &str, installed: bool, status: &str, crashes: u32) -> State {
        State { name: name.into(), installed, status: status.into(), crashes, ..Default::default() }
    }

    #[test]
    fn tres_con_problemas() {
        let s = vec![st("Microsoft.WindowsCalculator", true, "Ok", 4), st("Microsoft.Windows.Photos", true, "Modified", 0), st("Microsoft.ScreenSketch", false, "", 0), st("Microsoft.Paint", true, "Ok", 1)];
        let f = findings(&s);
        assert_eq!(f[0].fixes[0].label, "Arreglar las 3");
        assert!(f[1].title.starts_with("Calculadora: se cerró sola 4 veces"));
        assert!(f[2].title.contains("registro dañado"));
        assert_eq!(f[3].fixes[0].id, "apx.fix:Microsoft.ScreenSketch");
        assert_eq!(f[3].fixes[0].label, "Reinstalarla");
        assert_eq!(f.len(), 4);
        // Ninguna está abierta: no hay nada que confirmar.
        assert!(f.iter().all(|x| x.fixes.iter().all(|f| f.confirm.is_none())));
    }

    /// Windows 10: el Bloc de notas y Paint clásicos, sin paquete de la Store, no son «no está instalada».
    #[test]
    fn clasicos_de_windows_10() {
        let mut notepad = st("Microsoft.WindowsNotepad", false, "", 0);
        notepad.classic = true;
        let mut paint = st("Microsoft.Paint", false, "", 3);
        paint.classic = true;
        assert_eq!(problem(&notepad), None);
        assert_eq!(problem(&paint), None);
        let f = findings(&[notepad, paint, st("Microsoft.WindowsCalculator", true, "Ok", 0)]);
        assert_eq!(f.len(), 1);
        assert_eq!(f[0].level, "ok");
        // Sin clásico y sin paquete, sí falta.
        assert!(problem(&st("Microsoft.WindowsNotepad", false, "", 0)).is_some());
    }

    /// Si la app está abierta, el botón avisa antes de cerrarla.
    #[test]
    fn avisa_si_se_va_a_cerrar() {
        let mut calc = st("Microsoft.WindowsCalculator", true, "Ok", 4);
        calc.open = true;
        let mut photos = st("Microsoft.Windows.Photos", true, "Modified", 0);
        photos.open = true;
        let f = findings(&[calc.clone(), photos]);
        assert!(f[0].fixes[0].confirm.as_deref().unwrap().contains("Calculadora, Fotos"));
        assert!(f[1].fixes[0].confirm.as_deref().unwrap().starts_with("Calculadora está abierta"));
        calc.crashes = 0;
        let ok = findings(&[calc]);
        assert!(ok[0].fixes[0].confirm.is_some());
    }

    #[test]
    fn todo_bien() {
        let f = findings(&[st("Microsoft.WindowsCalculator", true, "Ok", 0)]);
        assert_eq!(f[0].level, "ok");
        assert!(f[0].detail.starts_with("Calculadora"));
        assert!(f[0].fixes[0].confirm.is_none());
    }

    #[test]
    fn solo_apps_conocidas() {
        assert!(matches!(run("apx.fix", "Malware.App"), Some(Err(_))));
        assert!(list(&["Microsoft.Paint"]).contains("9PCFS5B6T72H"));
        assert!(!list(&["Microsoft.Paint"]).contains("Calculator"));
        assert!(list(&["Microsoft.ScreenSketch"]).contains("ScreenSketch.exe"));
    }

    /// Cada app va en su llamada y cabe, con margen, en los 10 minutos de la tarea que la ejecuta como el usuario.
    #[test]
    fn la_espera_cabe_en_la_tarea() {
        const _: () = assert!(PER_APP_SECS + 60 <= 600);
    }

    #[test]
    fn scripts_parse() {
        for s in [READ_PS, FIX_PS] {
            let e = crate::ps::parse_errors(&format!("{}{s}", crate::ps::text_var("apps", "[]")));
            assert!(e.is_empty(), "{e}");
        }
    }
}
