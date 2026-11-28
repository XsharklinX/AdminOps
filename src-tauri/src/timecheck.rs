//! «La hora del equipo está mal»: compara el reloj con un servidor de hora, mira la zona horaria y el servicio de hora
//! de Windows (w32time) y dice qué hacer. Solo lee; el arreglo es `repair.time-sync` («Sincronizar la hora»).
//!
//! La comparación usa `w32tm /stripchart` contra time.windows.com (UDP 123); si el puerto está cerrado se compara con
//! la cabecera `Date` de una petición HTTPS (precisa a un segundo, de sobra para saber si la hora está mal).

use serde::{Deserialize, Serialize};
use std::time::Duration;

const NTP_SERVER: &str = "time.windows.com";
const HTTPS_URL: &str = "https://www.microsoft.com";
/// Hasta aquí es una diferencia normal entre relojes.
const OK_SECONDS: f64 = 5.0;
/// A partir de aquí fallan Kerberos (el inicio de sesión en un dominio), HTTPS y las activaciones.
const BAD_SECONDS: f64 = 300.0;

#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct TimeFix {
    /// `sync` (la reparación del catálogo) | `zone` (Fecha y hora de Windows)
    pub id: &'static str,
    pub label: &'static str,
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct TimeStep {
    pub id: &'static str,
    /// `ok` | `warn` | `bad` | `info` | `skip`
    pub level: &'static str,
    pub title: String,
    pub text: String,
    pub fix: Option<TimeFix>,
}

#[derive(Serialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct TimeCheck {
    pub steps: Vec<TimeStep>,
    /// Segundos de diferencia con el servidor (con signo no fiable: se enseña el valor absoluto).
    pub offset_seconds: Option<f64>,
    /// `w32tm` | `https` | `none`
    pub source: &'static str,
}

#[derive(Deserialize, Default, Debug, Clone)]
#[serde(default, rename_all = "camelCase")]
pub struct SystemTime {
    pub zone_name: String,
    pub zone_id: String,
    /// `HH:mm` en la zona del equipo.
    pub local_time: String,
    pub w32_status: String,
    pub w32_start: String,
    /// `NTP`, `NT5DS` (dominio), `NoSync`, `AllSync`…
    pub sync_type: String,
    pub domain: bool,
    pub zone_auto: bool,
}

const SYSTEM_SCRIPT: &str = r#"
$tz = Get-TimeZone
$svc = Get-Service w32time -ErrorAction SilentlyContinue
$cfg = Get-ItemProperty 'HKLM:\SYSTEM\CurrentControlSet\Services\W32Time\Parameters' -ErrorAction SilentlyContinue
$auto = Get-ItemProperty 'HKLM:\SYSTEM\CurrentControlSet\Services\tzautoupdate' -ErrorAction SilentlyContinue
$dom = [bool](Get-CimInstance Win32_ComputerSystem -ErrorAction SilentlyContinue).PartOfDomain
[pscustomobject]@{
  zoneName = "$($tz.DisplayName)"; zoneId = "$($tz.Id)"; localTime = (Get-Date).ToString('HH:mm')
  w32Status = if ($svc) { "$($svc.Status)" } else { 'Missing' }; w32Start = if ($svc) { "$($svc.StartType)" } else { '' }
  syncType = if ($cfg) { "$($cfg.Type)" } else { '' }; domain = $dom
  zoneAuto = [bool]($auto -and $auto.Start -ne 4)
} | ConvertTo-Json -Compress
"#;

/// El número de la última línea de datos de `w32tm /stripchart` («10:20:15, +00.0123456s»).
pub(crate) fn parse_stripchart(out: &str) -> Option<f64> {
    out.lines().rev().find_map(|l| {
        let l = l.trim();
        let (_, v) = l.split_once(", ")?;
        let v = v.trim().strip_suffix('s')?.replace(',', ".");
        v.parse::<f64>().ok()
    })
}

/// Segundos que la hora del servidor (cabecera `Date`) lleva de diferencia con `now_unix`.
pub(crate) fn offset_from_date_header(date: &str, now_unix: i64) -> Option<f64> {
    let t = chrono::DateTime::parse_from_rfc2822(date.trim()).ok()?;
    Some((t.timestamp() - now_unix) as f64)
}

/// «unos 3 min», «2 h 5 min», «4 días».
pub(crate) fn fmt_secs(s: f64) -> String {
    let s = s.abs();
    if s < 1.0 {
        "menos de un segundo".into()
    } else if s < 120.0 {
        format!("{} s", s.round() as i64)
    } else if s < 7200.0 {
        format!("{} min", (s / 60.0).round() as i64)
    } else if s < 172_800.0 {
        let m = (s / 60.0).round() as i64;
        format!("{} h {} min", m / 60, m % 60)
    } else {
        format!("{} días", (s / 86_400.0).round() as i64)
    }
}

fn step(id: &'static str, level: &'static str, title: &str, text: impl Into<String>) -> TimeStep {
    TimeStep { id, level, title: title.into(), text: text.into(), fix: None }
}

fn sync_fix(mut s: TimeStep) -> TimeStep {
    s.fix = Some(TimeFix { id: "sync", label: "Sincronizar la hora" });
    s
}

/// Los resultados por línea, a partir de lo medido. Pura: se prueba sin Windows.
pub(crate) fn build_steps(sys: &SystemTime, offset: Option<f64>) -> Vec<TimeStep> {
    let mut v = Vec::new();
    // 1. Diferencia con el servidor.
    v.push(match offset {
        None => step("offset", "skip", "Hora frente a un servidor de hora", "No se pudo comparar: sin Internet o con el puerto 123 y la web bloqueados. Sin esa comparación no se sabe si el reloj va bien."),
        Some(o) if o.abs() < OK_SECONDS => step("offset", "ok", "Hora frente a un servidor de hora", format!("El reloj coincide con el del servidor (diferencia: {}).", fmt_secs(o))),
        Some(o) if o.abs() < BAD_SECONDS => sync_fix(step("offset", "warn", "Hora frente a un servidor de hora", format!("El reloj está descuadrado {}. Todavía no rompe nada, pero se va a más.", fmt_secs(o)))),
        Some(o) => sync_fix(step("offset", "bad", "Hora frente a un servidor de hora", format!("El reloj está descuadrado {}. Con tanta diferencia fallan las páginas con candado (HTTPS), Office, las activaciones y el inicio de sesión en un dominio.", fmt_secs(o)))),
    });
    // 2. Zona horaria.
    let zone = if sys.zone_name.is_empty() { sys.zone_id.clone() } else { sys.zone_name.clone() };
    let auto = if sys.zone_auto { " La zona se ajusta sola según la ubicación." } else { "" };
    let mut z = step("zone", "info", "Zona horaria", format!("{zone}. Ahora son las {} en esa zona: si no coincide con tu reloj, la zona es lo que está mal.{auto}", sys.local_time));
    z.fix = Some(TimeFix { id: "zone", label: "Cambiar la zona horaria" });
    v.push(z);
    // 3. Servicio de hora.
    let name = "Servicio de hora de Windows";
    v.push(if sys.domain {
        step("service", "info", name, "El equipo es de un dominio: la hora la da el controlador de dominio, no un servidor de Internet.")
    } else if sys.w32_status == "Missing" {
        step("service", "bad", name, "Este Windows no tiene el servicio de hora (w32time).")
    } else if sys.w32_start.eq_ignore_ascii_case("Disabled") {
        sync_fix(step("service", "bad", name, "El servicio de hora está deshabilitado: el reloj no se corrige solo. «Sincronizar la hora» lo vuelve a activar."))
    } else if sys.sync_type.eq_ignore_ascii_case("NoSync") {
        sync_fix(step("service", "warn", name, "La sincronización automática está apagada: el reloj no se corrige solo."))
    } else if sys.w32_status.eq_ignore_ascii_case("Running") {
        step("service", "ok", name, "En marcha: el reloj se corrige solo.")
    } else {
        step("service", "ok", name, "Parado ahora: Windows lo arranca solo cuando toca corregir el reloj.")
    });
    v
}

fn system_info() -> SystemTime {
    crate::pspool::query(SYSTEM_SCRIPT, Some(Duration::from_secs(20)), "Hora del equipo")
        .ok()
        .and_then(|o| serde_json::from_str(o.trim()).ok())
        .unwrap_or_default()
}

fn stripchart() -> Option<f64> {
    let opts = crate::ps::Opts { timeout: Some(Duration::from_secs(15)), task: None };
    let out = match crate::ps::exec_opts("w32tm.exe", &["/stripchart", &format!("/computer:{NTP_SERVER}"), "/samples:1", "/dataonly"], opts) {
        Ok(o) | Err(o) => o,
    };
    parse_stripchart(&out)
}

async fn https_offset() -> Option<f64> {
    let client = reqwest::Client::builder().timeout(Duration::from_secs(6)).build().ok()?;
    let resp = client.head(HTTPS_URL).send().await.ok()?;
    let date = resp.headers().get(reqwest::header::DATE)?.to_str().ok()?.to_string();
    offset_from_date_header(&date, chrono::Utc::now().timestamp())
}

#[tauri::command]
pub async fn time_check() -> Result<TimeCheck, String> {
    let sys = tokio::task::spawn_blocking(system_info);
    let chart = tokio::task::spawn_blocking(stripchart);
    let sys = sys.await.map_err(|e| e.to_string())?;
    let mut offset = chart.await.map_err(|e| e.to_string())?;
    let mut source = if offset.is_some() { "w32tm" } else { "none" };
    if offset.is_none() {
        offset = https_offset().await;
        if offset.is_some() {
            source = "https";
        }
    }
    Ok(TimeCheck { steps: build_steps(&sys, offset), offset_seconds: offset, source })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sys() -> SystemTime {
        SystemTime { zone_name: "(UTC+01:00) Bruselas, Copenhague, Madrid, París".into(), local_time: "10:20".into(), w32_status: "Running".into(), w32_start: "Manual".into(), sync_type: "NTP".into(), ..Default::default() }
    }

    #[test]
    fn lee_la_salida_de_w32tm() {
        let out = "Tracking time.windows.com [20.101.57.9:123].\nThe current time is 28/11/2026 10:20:15.\n10:20:15, +00.0123456s\n";
        assert_eq!(parse_stripchart(out), Some(0.0123456));
        assert_eq!(parse_stripchart("10:20:15, -125,5000000s"), Some(-125.5));
        assert_eq!(parse_stripchart("10:20:15, error: 0x80072746"), None);
        assert_eq!(parse_stripchart(""), None);
    }

    #[test]
    fn lee_la_cabecera_date() {
        let ahora = 1_700_000_000;
        let fecha = chrono::DateTime::from_timestamp(ahora + 40, 0).unwrap().to_rfc2822();
        assert_eq!(offset_from_date_header(&fecha, ahora), Some(40.0));
        assert_eq!(offset_from_date_header("ayer por la tarde", ahora), None);
    }

    #[test]
    fn dice_la_diferencia_en_claro() {
        assert_eq!(fmt_secs(0.2), "menos de un segundo");
        assert_eq!(fmt_secs(-45.0), "45 s");
        assert_eq!(fmt_secs(600.0), "10 min");
        assert_eq!(fmt_secs(3.0 * 3600.0 + 120.0), "3 h 2 min");
        assert_eq!(fmt_secs(5.0 * 86_400.0), "5 días");
    }

    #[test]
    fn niveles_segun_la_diferencia() {
        let nivel = |o| build_steps(&sys(), o)[0].level;
        assert_eq!(nivel(Some(0.4)), "ok");
        assert_eq!(nivel(Some(-30.0)), "warn");
        assert_eq!(nivel(Some(4000.0)), "bad");
        assert_eq!(nivel(None), "skip");
        let con_arreglo = build_steps(&sys(), Some(4000.0));
        assert_eq!(con_arreglo[0].fix.as_ref().map(|f| f.id), Some("sync"));
        assert_eq!(con_arreglo[1].fix.as_ref().map(|f| f.id), Some("zone"));
        assert!(build_steps(&sys(), Some(0.1))[0].fix.is_none());
    }

    #[test]
    fn el_servicio_de_hora() {
        let nivel = |mut s: SystemTime| {
            s.domain = false;
            build_steps(&s, Some(0.0))[2].level
        };
        assert_eq!(nivel(sys()), "ok");
        assert_eq!(nivel(SystemTime { w32_status: "Stopped".into(), ..sys() }), "ok");
        assert_eq!(nivel(SystemTime { w32_start: "Disabled".into(), ..sys() }), "bad");
        assert_eq!(nivel(SystemTime { sync_type: "NoSync".into(), ..sys() }), "warn");
        assert_eq!(nivel(SystemTime { w32_status: "Missing".into(), ..sys() }), "bad");
        let dominio = SystemTime { domain: true, ..sys() };
        assert_eq!(build_steps(&dominio, Some(0.0))[2].level, "info");
    }
}
