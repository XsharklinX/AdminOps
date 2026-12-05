//! «No me salen los avisos de Teams ni de Outlook»: el usuario pierde reuniones porque No molestar quedó puesto, los
//! avisos de Windows están apagados del todo o los de Teams o de Outlook están apagados en Configuración.
//!
//! Todo es del usuario de la sesión, así que se mira y se cambia como él. No molestar se lee del estado de Windows
//! (WNF «quiet hours», el mismo que usa el panel de notificaciones); Windows no deja cambiarlo desde fuera, así que se
//! abre su página. Los avisos de cada programa y el interruptor general sí: son valores del registro del usuario.

use super::parse;
use crate::troubleshoot::{finding, fix, open, Finding};
use serde::Deserialize;
use std::time::Duration;

const WAIT: Duration = Duration::from_secs(45);

const SCRIPT: &str = r#"$ErrorActionPreference = 'Continue'
if (-not ('AdminOpsWnf' -as [type])) {
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class AdminOpsWnf {
  [DllImport("ntdll.dll")] static extern int NtQueryWnfStateData(ref ulong name, IntPtr type, IntPtr scope, out uint stamp, byte[] buf, ref uint size);
  public static int QuietHours() {
    ulong name = 0x0d83063ea3bf1c75; uint stamp; var b = new byte[16]; uint n = (uint)b.Length;
    if (NtQueryWnfStateData(ref name, IntPtr.Zero, IntPtr.Zero, out stamp, b, ref n) != 0 || n < 4) return -1;
    return BitConverter.ToInt32(b, 0);
  }
}
'@
}
$dnd = -1; try { $dnd = [AdminOpsWnf]::QuietHours() } catch { }
$base = 'HKCU:\Software\Microsoft\Windows\CurrentVersion'
$toasts = (Get-ItemProperty "$base\PushNotifications" -ErrorAction SilentlyContinue).ToastEnabled
$noc = (Get-ItemProperty "$base\Notifications\Settings" -ErrorAction SilentlyContinue).NOC_GLOBAL_SETTING_TOASTS_ENABLED
$apps = @(Get-ChildItem "$base\Notifications\Settings" -ErrorAction SilentlyContinue | Where-Object { $_.PSChildName -match 'teams|outlook' } | ForEach-Object {
  $v = Get-ItemProperty -LiteralPath $_.PSPath -ErrorAction SilentlyContinue
  [pscustomobject]@{ id = $_.PSChildName; enabled = $v.Enabled; banner = $v.ShowBanner }
})
if ($arreglar) {
  if ($toasts -eq 0) { Set-ItemProperty "$base\PushNotifications" -Name ToastEnabled -Value 1 -Type DWord }
  if ($noc -eq 0) { Set-ItemProperty "$base\Notifications\Settings" -Name NOC_GLOBAL_SETTING_TOASTS_ENABLED -Value 1 -Type DWord }
  foreach ($a in $apps) {
    $k = "$base\Notifications\Settings\$($a.id)"
    if ($a.enabled -eq 0) { Set-ItemProperty -LiteralPath $k -Name Enabled -Value 1 -Type DWord }
    if ($a.banner -eq 0) { Set-ItemProperty -LiteralPath $k -Name ShowBanner -Value 1 -Type DWord }
  }
  'ok'
} else {
  [pscustomobject]@{ dnd = $dnd; toasts = $toasts; noc = $noc; apps = $apps } | ConvertTo-Json -Depth 3 -Compress
}
"#;

#[derive(Deserialize, Debug, Clone, Default, PartialEq)]
#[serde(default)]
pub struct App {
    pub id: String,
    pub enabled: Option<i64>,
    pub banner: Option<i64>,
}

#[derive(Deserialize, Debug, Clone, Default)]
#[serde(default)]
pub struct Raw {
    /// -1 no se sabe · 0 apagado · 1 solo prioridad · 2 solo alarmas.
    pub dnd: i64,
    pub toasts: Option<i64>,
    pub noc: Option<i64>,
    #[serde(deserialize_with = "list")]
    pub apps: Vec<App>,
}

fn list<'de, D: serde::Deserializer<'de>>(d: D) -> Result<Vec<App>, D::Error> {
    let v = serde_json::Value::deserialize(d)?;
    Ok(match v {
        serde_json::Value::Array(a) => a.into_iter().filter_map(|x| serde_json::from_value(x).ok()).collect(),
        serde_json::Value::Object(_) => serde_json::from_value(v).map(|x| vec![x]).unwrap_or_default(),
        _ => vec![],
    })
}

/// «MSTeams_8wekyb3d8bbwe!MSTeams» → «Teams»; «Microsoft.Office.OUTLOOK.EXE.15» → «Outlook»; el nuevo Outlook aparte.
pub fn app_name(id: &str) -> &'static str {
    let l = id.to_ascii_lowercase();
    if l.contains("outlookforwindows") {
        "Outlook (nuevo)"
    } else if l.contains("outlook") {
        "Outlook"
    } else if l.contains("squirrel") {
        "Teams (clásico)"
    } else {
        "Teams"
    }
}

const ACTIVATE: &str = "Activar los avisos de Teams y Outlook";

pub fn findings(r: &Raw) -> Vec<Finding> {
    let mut out = Vec::new();
    let mut fixable = false;
    if r.dnd > 0 {
        let how = if r.dnd == 2 { "solo deja pasar las alarmas" } else { "solo deja pasar los avisos prioritarios" };
        out.push(
            finding("bad", "No molestar está activado", format!("Windows {how}: los avisos de Teams y de Outlook no salen, solo se acumulan en el centro de notificaciones. Si se activa solo cada día, es un horario automático: en la misma página, «Activar No molestar automáticamente»."))
                .fixes(vec![open("ms-settings:notifications", "Abrir No molestar")]),
        );
    }
    if r.toasts == Some(0) || r.noc == Some(0) {
        fixable = true;
        out.push(finding("bad", "Los avisos de Windows están apagados", "El interruptor general de notificaciones está apagado: ningún programa puede avisar."));
    }
    for a in &r.apps {
        let name = app_name(&a.id);
        if a.enabled == Some(0) {
            fixable = true;
            out.push(finding("bad", format!("{name}: avisos apagados"), format!("En Configuración → Notificaciones, {name} tiene los avisos apagados: no avisa de mensajes ni de reuniones.")));
        } else if a.banner == Some(0) {
            fixable = true;
            out.push(finding("warn", format!("{name}: sin ventanas de aviso"), format!("{name} avisa solo en el centro de notificaciones, sin la ventana que sale en la esquina: es fácil no verlo.")));
        }
    }
    if fixable {
        let f = fix("ntf.on", ACTIVATE, false);
        if let Some(first) = out.iter_mut().find(|x| x.fixes.is_empty()) {
            first.fixes.push(f);
        }
    }
    if out.is_empty() {
        let names: Vec<&str> = r.apps.iter().map(|a| app_name(&a.id)).collect();
        let who = if names.is_empty() { String::new() } else { format!(" {} tiene(n) los avisos encendidos.", names.join(", ")) };
        let dnd = if r.dnd < 0 { " No se pudo saber si No molestar está activado: míralo en su página." } else { " No molestar está apagado." };
        out.push(
            finding("ok", "Windows deja salir los avisos", format!("Las notificaciones de Windows están encendidas.{who}{dnd} Si aun así Teams no avisa, revisa sus propios avisos: Teams → Configuración → Notificaciones."))
                .fixes(vec![open("ms-settings:notifications", "Abrir las notificaciones")]),
        );
    }
    out
}

fn run_script(fix: bool) -> Result<String, String> {
    crate::shellopen::run_script_as_user(&format!("$arreglar = ${fix}\n{SCRIPT}"), WAIT)
}

pub fn check() -> Result<Vec<Finding>, String> {
    Ok(findings(&parse::<Raw>(&run_script(false)?)?))
}

pub fn run(kind: &str, _arg: &str) -> Option<Result<String, String>> {
    Some(match kind {
        "ntf.on" => run_script(true).map(|_| "Avisos activados. Si no salen al momento, cierra Teams y Outlook y vuelve a abrirlos (o cierra la sesión de Windows).".to_string()),
        _ => return None,
    })
}

pub fn title(kind: &str) -> Option<&'static str> {
    Some(match kind {
        "ntf.on" => ACTIVATE,
        _ => return None,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn nombres() {
        assert_eq!(app_name("MSTeams_8wekyb3d8bbwe!MSTeams"), "Teams");
        assert_eq!(app_name("com.squirrel.Teams.Teams"), "Teams (clásico)");
        assert_eq!(app_name("Microsoft.Office.OUTLOOK.EXE.15"), "Outlook");
        assert_eq!(app_name("Microsoft.OutlookForWindows_8wekyb3d8bbwe!Microsoft.OutlookforWindows"), "Outlook (nuevo)");
    }

    #[test]
    fn no_molestar_y_teams_apagado() {
        let r = Raw { dnd: 1, toasts: Some(1), noc: None, apps: vec![App { id: "MSTeams_8wekyb3d8bbwe!MSTeams".into(), enabled: Some(0), banner: None }, App { id: "Microsoft.Office.OUTLOOK.EXE.15".into(), enabled: None, banner: None }] };
        let f = findings(&r);
        assert_eq!(f[0].title, "No molestar está activado");
        assert_eq!(f[0].fixes[0].id, "open:ms-settings:notifications");
        assert_eq!(f[1].title, "Teams: avisos apagados");
        assert_eq!(f[1].fixes[0].id, "ntf.on");
        assert_eq!(f.len(), 2);
    }

    #[test]
    fn todo_bien() {
        let f = findings(&Raw { dnd: 0, toasts: None, noc: None, apps: vec![] });
        assert_eq!(f[0].level, "ok");
        assert!(f[0].detail.contains("apagado"));
        let r: Raw = serde_json::from_str(r#"{"dnd":0,"toasts":0,"noc":null,"apps":{"id":"MSTeams_x!MSTeams","enabled":null,"banner":0}}"#).unwrap();
        let f = findings(&r);
        assert_eq!(f[0].fixes[0].id, "ntf.on");
        assert_eq!(f[1].level, "warn");
    }

    #[test]
    fn script_parses() {
        let e = crate::ps::parse_errors(&format!("$arreglar = $false\n{SCRIPT}"));
        assert!(e.is_empty(), "{e}");
    }
}
