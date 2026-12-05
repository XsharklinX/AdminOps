//! «El teclado no escribe» o «hay que mantener las teclas»: mantener Mayús 8 segundos enciende las teclas filtro sin
//! querer (el teclado parece roto: no escribe o hay que dejar pulsada cada tecla), pulsar Mayús cinco veces enciende las
//! teclas especiales, Alt izq. + Mayús izq. + Bloq Num las teclas del ratón (el teclado numérico mueve el puntero) y el
//! ClickLock deja el clic pegado.
//!
//! Son opciones de accesibilidad del usuario de la sesión, así que se leen y se cambian como él (en modo técnico, con
//! `shellopen::run_script_as_user`): con SystemParametersInfo, que las cambia al momento, como el panel de Windows.
//! La hora del último cambio sale de la fecha de escritura de su clave del registro.

use super::parse;
use crate::troubleshoot::{finding, fix, open, Finding};
use std::time::Duration;

const WAIT: Duration = Duration::from_secs(45);

/// Lee y cambia las opciones con SystemParametersInfo. `Get()` devuelve
/// [sticky, filter, filterWait, toggle, mouse, clickLock, tSticky, tFilter, tMouse] (las horas en segundos desde 1970,
/// 0 si no se sabe; el ClickLock no lleva: su clave, Control Panel\Desktop, cambia con cualquier ajuste del escritorio); `Off(onlyHotkeys)` apaga las encendidas y quita sus atajos.
const CS: &str = r#"if (-not ('AdminOpsAccess' -as [type])) {
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class AdminOpsAccess {
  [DllImport("user32.dll", SetLastError = true)] static extern bool SystemParametersInfo(uint a, uint u, int[] pv, uint w);
  [DllImport("user32.dll", SetLastError = true)] static extern bool SystemParametersInfo(uint a, uint u, IntPtr pv, uint w);
  [DllImport("advapi32.dll", CharSet = CharSet.Unicode)] static extern int RegOpenKeyEx(UIntPtr h, string sub, int o, int sam, out UIntPtr r);
  [DllImport("advapi32.dll", CharSet = CharSet.Unicode)] static extern int RegQueryInfoKey(UIntPtr h, IntPtr c, IntPtr cc, IntPtr r, IntPtr a, IntPtr b, IntPtr d, IntPtr e, IntPtr f, IntPtr g, IntPtr s, out long ft);
  [DllImport("advapi32.dll")] static extern int RegCloseKey(UIntPtr h);
  static int[] Get(uint a, int size, int n) { var v = new int[n]; v[0] = size; SystemParametersInfo(a, (uint)size, v, 0); return v; }
  static long Changed(string sub) {
    UIntPtr h; if (RegOpenKeyEx(new UIntPtr(0x80000001u), sub, 0, 0x20019, out h) != 0) return 0;
    long ft; int r = RegQueryInfoKey(h, IntPtr.Zero, IntPtr.Zero, IntPtr.Zero, IntPtr.Zero, IntPtr.Zero, IntPtr.Zero, IntPtr.Zero, IntPtr.Zero, IntPtr.Zero, IntPtr.Zero, out ft);
    RegCloseKey(h);
    return r == 0 && ft > 0 ? (DateTime.FromFileTimeUtc(ft) - new DateTime(1970, 1, 1)).Ticks / 10000000 : 0;
  }
  public static long[] Read() {
    var sk = Get(0x3A, 8, 2); var fk = Get(0x32, 24, 6); var tk = Get(0x34, 8, 2); var mk = Get(0x36, 28, 7);
    var cl = new int[1]; SystemParametersInfo(0x101E, 0, cl, 0);
    string b = "Control Panel\\Accessibility\\";
    return new long[] { sk[1], fk[1], fk[2], tk[1], mk[1], cl[0], Changed(b + "StickyKeys"), Changed(b + "Keyboard Response"), Changed(b + "MouseKeys") };
  }
  public static string Off(bool onlyHotkeys) {
    int off = onlyHotkeys ? 4 : 5;
    var sk = Get(0x3A, 8, 2); sk[1] &= ~off; bool a = SystemParametersInfo(0x3B, 8, sk, 3);
    var fk = Get(0x32, 24, 6); fk[1] &= ~off; bool b = SystemParametersInfo(0x33, 24, fk, 3);
    var mk = Get(0x36, 28, 7); mk[1] &= ~off; bool c = SystemParametersInfo(0x37, 28, mk, 3);
    var tk = Get(0x34, 8, 2); tk[1] &= ~4; bool d = SystemParametersInfo(0x35, 8, tk, 3);
    bool e = onlyHotkeys || SystemParametersInfo(0x101F, 0, IntPtr.Zero, 3);
    return (a && b && c && d && e) ? "ok" : "parcial";
  }
}
'@
}
"#;

const READ_PS: &str = r#"$ErrorActionPreference = 'Stop'
$v = [AdminOpsAccess]::Read()
ConvertTo-Json -InputObject @($v) -Compress
"#;

const OFF_PS: &str = "$ErrorActionPreference = 'Stop'\n[AdminOpsAccess]::Off($false)\n";
const HOTKEYS_PS: &str = "$ErrorActionPreference = 'Stop'\n[AdminOpsAccess]::Off($true)\n";

/// Bits de las estructuras de Windows: encendida (1) y atajo de teclado activo (4).
const ON: i64 = 1;
const HOTKEY: i64 = 4;

#[derive(Debug, Clone, Copy, Default, PartialEq)]
pub struct Access {
    pub sticky: i64,
    pub filter: i64,
    pub filter_wait: i64,
    pub toggle: i64,
    pub mouse: i64,
    pub click_lock: bool,
    pub t_sticky: i64,
    pub t_filter: i64,
    pub t_mouse: i64,
}

impl Access {
    fn from_vec(v: &[i64]) -> Option<Self> {
        if v.len() < 9 {
            return None;
        }
        Some(Access { sticky: v[0], filter: v[1], filter_wait: v[2], toggle: v[3], mouse: v[4], click_lock: v[5] != 0, t_sticky: v[6], t_filter: v[7], t_mouse: v[8] })
    }
}

/// «hoy a las 9:12», «ayer a las 18:40», «el 3 de diciembre» (hora local). Vacío si no se sabe.
pub fn when(unix: i64, now: chrono::DateTime<chrono::Local>) -> String {
    use chrono::TimeZone;
    let Some(t) = chrono::Local.timestamp_opt(unix, 0).single().filter(|_| unix > 0) else { return String::new() };
    let days = (now.date_naive() - t.date_naive()).num_days();
    match days {
        0 => format!("hoy a las {}", t.format("%-H:%M")),
        1 => format!("ayer a las {}", t.format("%-H:%M")),
        d if (2..=300).contains(&d) => format!("el {}", day_month(&t)),
        _ => String::new(),
    }
}

fn day_month(t: &chrono::DateTime<chrono::Local>) -> String {
    use chrono::Datelike;
    const M: [&str; 12] = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
    format!("{} de {}", t.day(), M[t.month0() as usize])
}

fn changed(unix: i64, now: chrono::DateTime<chrono::Local>) -> String {
    let w = when(unix, now);
    if w.is_empty() {
        String::new()
    } else {
        format!(" Cambiado por última vez {w}.")
    }
}

pub fn findings(a: &Access, now: chrono::DateTime<chrono::Local>) -> Vec<Finding> {
    let mut out = Vec::new();
    let off = || vec![fix("acc.off", "Apagarlas y quitar los atajos", false)];
    if a.filter & ON != 0 {
        let wait = if a.filter_wait > 0 { format!(" Ahora hay que mantener cada tecla {:.1} s para que escriba.", a.filter_wait as f64 / 1000.0).replace('.', ",") } else { String::new() };
        out.push(finding("bad", "Las teclas filtro están activadas", format!("Windows ignora las pulsaciones cortas o repetidas: el teclado parece roto.{wait} Se encienden sin querer al mantener Mayús derecha 8 segundos.{}", changed(a.t_filter, now))).fixes(off()));
    }
    if a.sticky & ON != 0 {
        out.push(finding("bad", "Las teclas especiales están activadas", format!("Mayús, Ctrl y Alt se quedan pulsadas solas tras tocarlas: salen mayúsculas o atajos sin querer. Se encienden al pulsar Mayús cinco veces seguidas.{}", changed(a.t_sticky, now))).fixes(off()));
    }
    if a.mouse & ON != 0 {
        out.push(finding("warn", "Las teclas del ratón están activadas", format!("El teclado numérico mueve el puntero en vez de escribir números. Se encienden con Alt izq. + Mayús izq. + Bloq Num.{}", changed(a.t_mouse, now))).fixes(off()));
    }
    if a.click_lock {
        out.push(finding("warn", "El ClickLock del ratón está activado", "Si se deja pulsado el botón un momento, el clic se queda pegado (arrastra o selecciona sin querer) hasta el siguiente clic.").fixes(off()));
    }
    let hotkeys: Vec<&str> = [(a.filter, "Mayús 8 s → teclas filtro"), (a.sticky, "Mayús ×5 → teclas especiales"), (a.mouse, "Alt + Mayús + Bloq Num → teclas del ratón")]
        .iter()
        .filter(|(f, _)| f & HOTKEY != 0 && f & ON == 0)
        .map(|(_, n)| *n)
        .collect();
    if out.is_empty() {
        out.push(finding("ok", "Ninguna opción de accesibilidad cambia el teclado", "Las teclas filtro, las teclas especiales, las teclas del ratón y el ClickLock están apagados. Si el teclado sigue sin escribir, pruébalo en otro equipo o mira si Windows lo detecta en Dispositivos.").page("devices"));
        if !hotkeys.is_empty() {
            out.push(
                finding("info", "Los atajos que las encienden siguen activos", format!("{}. Si al usuario le pasa a menudo, quítalos: así no se vuelven a encender sin querer.", hotkeys.join(" · ")))
                    .fixes(vec![fix("acc.hotkeys", "Quitar los atajos", false), open("ms-settings:easeofaccess-keyboard", "Abrir las opciones del teclado")]),
            );
        }
    } else if let Some(f) = out.first_mut() {
        f.fixes.push(open("ms-settings:easeofaccess-keyboard", "Abrir las opciones del teclado"));
    }
    out
}

fn run_as_user(script: &str) -> Result<String, String> {
    crate::shellopen::run_script_as_user(&format!("{CS}{script}"), WAIT)
}

pub fn check() -> Result<Vec<Finding>, String> {
    let out = run_as_user(READ_PS)?;
    let v: Vec<i64> = parse(&out)?;
    let a = Access::from_vec(&v).ok_or("Respuesta inesperada de Windows.")?;
    Ok(findings(&a, chrono::Local::now()))
}

pub fn run(kind: &str, _arg: &str) -> Option<Result<String, String>> {
    let (script, done) = match kind {
        "acc.off" => (OFF_PS, "Apagadas las teclas filtro, las especiales, las del ratón y el ClickLock, y quitados sus atajos. Si alguien las necesita, se vuelven a encender en Configuración → Accesibilidad → Teclado."),
        "acc.hotkeys" => (HOTKEYS_PS, "Quitados los atajos: Mayús ya no enciende las teclas filtro ni las especiales."),
        _ => return None,
    };
    Some(run_as_user(script).map(|o| if o.trim().ends_with("parcial") { format!("{done} Windows no aceptó algún cambio: revísalo en Configuración.") } else { done.to_string() }))
}

pub fn title(kind: &str) -> Option<&'static str> {
    Some(match kind {
        "acc.off" => "Apagar las teclas filtro, especiales y del ratón",
        "acc.hotkeys" => "Quitar los atajos de las teclas filtro y especiales",
        _ => return None,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use chrono::TimeZone;

    fn now() -> chrono::DateTime<chrono::Local> {
        chrono::Local.with_ymd_and_hms(2026, 12, 5, 11, 0, 0).unwrap()
    }

    #[test]
    fn teclas_filtro_encendidas() {
        let t = chrono::Local.with_ymd_and_hms(2026, 12, 5, 9, 12, 0).unwrap().timestamp();
        let a = Access { filter: ON | HOTKEY, filter_wait: 1000, t_filter: t, ..Default::default() };
        let f = findings(&a, now());
        assert_eq!(f[0].level, "bad");
        assert!(f[0].detail.contains("hoy a las 9:12"), "{}", f[0].detail);
        assert!(f[0].detail.contains("1,0 s"));
        assert_eq!(f[0].fixes[0].id, "acc.off");
    }

    #[test]
    fn todo_apagado_con_atajos() {
        let a = Access { sticky: HOTKEY, filter: HOTKEY, ..Default::default() };
        let f = findings(&a, now());
        assert_eq!(f[0].level, "ok");
        assert_eq!(f[1].fixes[0].id, "acc.hotkeys");
        assert!(f[1].detail.contains("Mayús ×5"));
        let a = Access::default();
        assert_eq!(findings(&a, now()).len(), 1);
    }

    #[test]
    fn fechas() {
        let ayer = chrono::Local.with_ymd_and_hms(2026, 12, 4, 18, 40, 0).unwrap().timestamp();
        assert_eq!(when(ayer, now()), "ayer a las 18:40");
        let antes = chrono::Local.with_ymd_and_hms(2026, 11, 3, 8, 0, 0).unwrap().timestamp();
        assert_eq!(when(antes, now()), "el 3 de noviembre");
        assert_eq!(when(0, now()), "");
    }

    #[test]
    fn vector_de_windows() {
        let a = Access::from_vec(&[3, 0, 0, 0, 0, 1, 0, 0, 0]).unwrap();
        assert!(a.click_lock && a.sticky & ON != 0);
        assert!(Access::from_vec(&[1, 2]).is_none());
    }

    /// El ClickLock no dice cuándo cambió: su clave cambia con cualquier ajuste del escritorio.
    #[test]
    fn clicklock_sin_fecha() {
        let t = chrono::Local.with_ymd_and_hms(2026, 12, 5, 9, 12, 0).unwrap().timestamp();
        let a = Access { click_lock: true, t_sticky: t, t_filter: t, t_mouse: t, ..Default::default() };
        let f = findings(&a, now());
        let c = f.iter().find(|x| x.title.contains("ClickLock")).unwrap();
        assert!(!c.detail.contains("Cambiado"), "{}", c.detail);
    }

    #[test]
    fn scripts_parse() {
        for s in [READ_PS, OFF_PS, HOTKEYS_PS] {
            let e = crate::ps::parse_errors(&format!("{CS}{s}"));
            assert!(e.is_empty(), "{e}");
        }
    }
}
