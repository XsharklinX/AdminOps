//! La ventana principal en la bandeja (o minimizada) gasta menos memoria: tras 30 s sin verse, se le pide a
//! WebView2 que baje su nivel de memoria (suelta cachés y lo que no usa), como ya hace el cohete escondido. Al
//! volver a verse, vuelve al nivel normal. La página sigue viva: se abre al instante, con lo que tenía.
//! Si WebView2 es anterior a la API 19, no pasa nada.

use std::time::{Duration, Instant};
use tauri::Manager;

/// Lo que tiene que estar sin verse antes de bajar la memoria.
const AFTER: Duration = Duration::from_secs(30);

/// ¿Qué toca con la ventana `hidden` desde `since` y la memoria ya baja (`low`)? `Some(true)`: bajarla;
/// `Some(false)`: volver a la normal; `None`: nada.
pub fn decide(hidden: bool, since: Option<Instant>, low: bool, now: Instant) -> Option<bool> {
    match (hidden, low) {
        (false, true) => Some(false),
        (true, false) if since.is_some_and(|s| now.duration_since(s) >= AFTER) => Some(true),
        _ => None,
    }
}

fn set_level(w: &tauri::WebviewWindow, low: bool) {
    #[cfg(windows)]
    {
        let _ = w.with_webview(move |pw| unsafe {
            use webview2_com::Microsoft::Web::WebView2::Win32::*;
            use windows_core::Interface;
            let Ok(core) = pw.controller().CoreWebView2() else { return };
            let Ok(core19) = core.cast::<ICoreWebView2_19>() else { return };
            let level = if low { COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_LOW } else { COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_NORMAL };
            let _ = core19.SetMemoryUsageTargetLevel(level);
        });
    }
    #[cfg(not(windows))]
    let _ = (w, low);
}

/// Mira cada 2 s (sin gastar nada más) si la ventana principal se ve.
pub fn start(app: tauri::AppHandle) {
    std::thread::spawn(move || {
        let mut since: Option<Instant> = None;
        let mut low = false;
        loop {
            // Con la pantalla apagada o la sesión bloqueada no hace falta mirar: se espera a que vuelva.
            crate::energy::wait(Duration::from_secs(2), true);
            let Some(w) = app.get_webview_window("main") else { continue };
            let hidden = !w.is_visible().unwrap_or(true) || w.is_minimized().unwrap_or(false);
            let now = Instant::now();
            since = if hidden { since.or(Some(now)) } else { None };
            if let Some(to_low) = decide(hidden, since, low, now) {
                set_level(&w, to_low);
                low = to_low;
                log::info!("Ventana principal: memoria {}", if to_low { "baja (en la bandeja)" } else { "normal" });
            }
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn low_after_30s_hidden_and_back_when_seen() {
        let t0 = Instant::now();
        // Recién escondida: nada.
        assert_eq!(decide(true, Some(t0), false, t0 + Duration::from_secs(5)), None);
        // 30 s escondida: baja.
        assert_eq!(decide(true, Some(t0), false, t0 + AFTER), Some(true));
        // Ya baja y sigue escondida: nada más.
        assert_eq!(decide(true, Some(t0), true, t0 + AFTER * 3), None);
        // Se vuelve a ver: normal.
        assert_eq!(decide(false, None, true, t0 + AFTER * 3), Some(false));
        // A la vista y normal: nada.
        assert_eq!(decide(false, None, false, t0), None);
    }
}
