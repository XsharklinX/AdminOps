//! Los vigilantes descansan: un estado común de energía para los bucles que despiertan cada pocos segundos
//! (cohete, pantallas, escritorio virtual, avisos de las notas…).
//!
//! - Con el equipo a batería, cada vuelta tarda el triple (`GetSystemPowerStatus`).
//! - Con la pantalla apagada o la sesión bloqueada, los vigilantes que lo permiten se paran del todo y no
//!   despiertan hasta que vuelve la pantalla o se desbloquea (los avisos de las notas solo se alargan).
//!
//! La pantalla y el bloqueo no se miran en cada vuelta: una ventana oculta recibe los avisos de Windows
//! (`WM_WTSSESSION_CHANGE` y el estado de la pantalla) y los guarda aquí.

use serde::Serialize;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Condvar, Mutex, Once};
use std::time::Duration;

/// Cuánto se alargan las vueltas con el equipo a batería.
pub const BATTERY_FACTOR: u32 = 3;
/// Cada cuánto, como mucho, un vigilante parado vuelve a comprobar que sigue bloqueado (por si se perdió un aviso).
const RECHECK: Duration = Duration::from_secs(60);

static SCREEN_OFF: AtomicBool = AtomicBool::new(false);
static LOCKED: AtomicBool = AtomicBool::new(false);
static START: Once = Once::new();
static GATE: (Mutex<()>, Condvar) = (Mutex::new(()), Condvar::new());

/// El intervalo de una vuelta según la energía: el triple con batería.
pub fn scaled(base: Duration, on_battery: bool) -> Duration {
    if on_battery {
        base * BATTERY_FACTOR
    } else {
        base
    }
}

/// ¿Con la pantalla apagada o la sesión bloqueada, hay que parar?
pub fn paused() -> bool {
    SCREEN_OFF.load(Ordering::Relaxed) || LOCKED.load(Ordering::Relaxed)
}

fn wake() {
    let _g = GATE.0.lock().unwrap_or_else(|e| e.into_inner());
    GATE.1.notify_all();
}

/// Con el equipo funcionando a batería (sin enchufar).
#[cfg(windows)]
pub fn on_battery() -> bool {
    use windows_sys::Win32::System::Power::{GetSystemPowerStatus, SYSTEM_POWER_STATUS};
    // SAFETY: estructura propia que Windows rellena; ACLineStatus 0 = sin corriente, 1 = enchufado, 255 = no se sabe.
    unsafe {
        let mut st: SYSTEM_POWER_STATUS = std::mem::zeroed();
        GetSystemPowerStatus(&mut st) != 0 && st.ACLineStatus == 0
    }
}

#[cfg(not(windows))]
pub fn on_battery() -> bool {
    false
}

/// La espera de una vuelta de un vigilante. Con batería dura el triple. Con `pausable`, si la pantalla está apagada o
/// la sesión bloqueada, se queda aquí (sin gastar nada) hasta que vuelva la pantalla o se desbloquee.
pub fn wait(base: Duration, pausable: bool) {
    ensure_started();
    std::thread::sleep(scaled(base, on_battery()));
    if !pausable {
        return;
    }
    let mut g = GATE.0.lock().unwrap_or_else(|e| e.into_inner());
    while paused() {
        let (ng, res) = GATE.1.wait_timeout(g, RECHECK).unwrap_or_else(|e| e.into_inner());
        g = ng;
        if res.timed_out() {
            refresh_lock();
        }
    }
}

/// Lo que ve la interfaz para espaciar sus propios intervalos.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Energy {
    pub battery: bool,
    /// Pantalla apagada o sesión bloqueada.
    pub resting: bool,
    /// Por cuánto multiplicar un intervalo (1 o 3).
    pub factor: u32,
}

#[tauri::command]
pub fn energy_state() -> Energy {
    ensure_started();
    let battery = on_battery();
    Energy { battery, resting: paused(), factor: if battery { BATTERY_FACTOR } else { 1 } }
}

/// Qué hace un aviso de sesión de Windows con el bloqueo (`WTS_*`): `Some(true)` bloquea, `Some(false)` desbloquea.
pub fn session_event(code: usize) -> Option<bool> {
    match code {
        // WTS_CONSOLE_DISCONNECT, WTS_REMOTE_DISCONNECT, WTS_SESSION_LOCK
        2 | 4 | 7 => Some(true),
        // WTS_CONSOLE_CONNECT, WTS_REMOTE_CONNECT, WTS_SESSION_UNLOCK
        1 | 3 | 8 => Some(false),
        _ => None,
    }
}

/// El estado de la pantalla que da Windows: 0 apagada, 1 encendida, 2 atenuada.
pub fn screen_is_off(state: u32) -> bool {
    state == 0
}

fn ensure_started() {
    START.call_once(|| {
        #[cfg(windows)]
        {
            refresh_lock();
            std::thread::spawn(|| {
                if let Err(e) = watcher::run() {
                    log::warn!("Sin aviso de pantalla apagada ni de sesión bloqueada: {e}");
                }
            });
        }
    });
}

/// Mira si el escritorio de entrada está disponible: bloqueado (o con una ventana de permisos a pantalla segura),
/// no lo está.
#[cfg(windows)]
fn refresh_lock() {
    use windows_sys::Win32::System::StationsAndDesktops::{CloseDesktop, OpenInputDesktop};
    const DESKTOP_SWITCHDESKTOP: u32 = 0x0100;
    // SAFETY: se abre y se cierra el mismo manejador.
    let locked = unsafe {
        let d = OpenInputDesktop(0, 0, DESKTOP_SWITCHDESKTOP);
        if d.is_null() {
            true
        } else {
            CloseDesktop(d);
            false
        }
    };
    if LOCKED.swap(locked, Ordering::Relaxed) != locked && !locked {
        wake();
    }
}

#[cfg(not(windows))]
fn refresh_lock() {}

#[cfg(windows)]
mod watcher {
    use super::{screen_is_off, session_event, wake, LOCKED, SCREEN_OFF};
    use std::sync::atomic::Ordering;
    use windows_sys::core::GUID;
    use windows_sys::Win32::Foundation::{HWND, LPARAM, LRESULT, WPARAM};
    use windows_sys::Win32::System::LibraryLoader::GetModuleHandleW;
    use windows_sys::Win32::System::Power::{RegisterPowerSettingNotification, POWERBROADCAST_SETTING};
    use windows_sys::Win32::System::RemoteDesktop::WTSRegisterSessionNotification;
    use windows_sys::Win32::UI::WindowsAndMessaging::*;

    /// GUID_CONSOLE_DISPLAY_STATE: avisa cuando la pantalla se apaga, se enciende o se atenúa.
    const DISPLAY_STATE: GUID = GUID { data1: 0x6FE6_9556, data2: 0x704A, data3: 0x47A0, data4: [0x8F, 0x24, 0xC2, 0x8D, 0x93, 0x6F, 0xDA, 0x47] };
    const DEVICE_NOTIFY_WINDOW_HANDLE: u32 = 0;
    const NOTIFY_FOR_THIS_SESSION: u32 = 0;

    unsafe extern "system" fn proc(hwnd: HWND, msg: u32, wparam: WPARAM, lparam: LPARAM) -> LRESULT {
        if msg == WM_WTSSESSION_CHANGE {
            if let Some(locked) = session_event(wparam) {
                LOCKED.store(locked, Ordering::Relaxed);
                if !locked {
                    wake();
                }
            }
        } else if msg == WM_POWERBROADCAST && wparam as u32 == PBT_POWERSETTINGCHANGE && lparam != 0 {
            // SAFETY: con PBT_POWERSETTINGCHANGE, lParam apunta a un POWERBROADCAST_SETTING válido durante el aviso.
            let s = unsafe { &*(lparam as *const POWERBROADCAST_SETTING) };
            let same = s.PowerSetting.data1 == DISPLAY_STATE.data1 && s.PowerSetting.data2 == DISPLAY_STATE.data2 && s.PowerSetting.data3 == DISPLAY_STATE.data3 && s.PowerSetting.data4 == DISPLAY_STATE.data4;
            if same && s.DataLength as usize >= std::mem::size_of::<u32>() {
                // SAFETY: DataLength dice que hay al menos 4 bytes de datos; se lee sin alinear.
                let state = unsafe { std::ptr::read_unaligned(s.Data.as_ptr() as *const u32) };
                let off = screen_is_off(state);
                SCREEN_OFF.store(off, Ordering::Relaxed);
                if !off {
                    wake();
                }
            }
        }
        // SAFETY: mensaje de la propia ventana, sin tratar.
        unsafe { DefWindowProcW(hwnd, msg, wparam, lparam) }
    }

    /// La ventana oculta que recibe los avisos. Bloquea con su bucle de mensajes.
    pub fn run() -> Result<(), String> {
        let class: Vec<u16> = "AdminOpsEnergyWatch\0".encode_utf16().collect();
        // SAFETY: ventana propia, que no se enseña nunca; los avisos se registran sobre ella.
        unsafe {
            let hinst = GetModuleHandleW(std::ptr::null());
            let mut wc: WNDCLASSW = std::mem::zeroed();
            wc.lpfnWndProc = Some(proc);
            wc.hInstance = hinst;
            wc.lpszClassName = class.as_ptr();
            if RegisterClassW(&wc) == 0 {
                return Err("no se pudo registrar la ventana".into());
            }
            let hwnd = CreateWindowExW(0, class.as_ptr(), class.as_ptr(), 0, 0, 0, 0, 0, std::ptr::null_mut(), std::ptr::null_mut(), hinst, std::ptr::null());
            if hwnd.is_null() {
                return Err("no se pudo crear la ventana".into());
            }
            if WTSRegisterSessionNotification(hwnd, NOTIFY_FOR_THIS_SESSION) == 0 {
                log::info!("Energía: Windows no dio los avisos de bloqueo de sesión.");
            }
            // En Escritorio remoto la pantalla que avisa es la física del equipo, no la que mira el técnico: solo cuenta
            // la sesión bloqueada.
            if GetSystemMetrics(SM_REMOTESESSION) != 0 {
                log::info!("Energía: sesión de Escritorio remoto; no se vigila la pantalla física.");
            } else if RegisterPowerSettingNotification(hwnd as _, &DISPLAY_STATE, DEVICE_NOTIFY_WINDOW_HANDLE) == 0 {
                log::info!("Energía: Windows no dio los avisos de pantalla apagada.");
            }
            let mut msg: MSG = std::mem::zeroed();
            while GetMessageW(&mut msg, std::ptr::null_mut(), 0, 0) > 0 {
                TranslateMessage(&msg);
                DispatchMessageW(&msg);
            }
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn con_bateria_el_triple() {
        let s = Duration::from_secs(2);
        assert_eq!(scaled(s, false), s);
        assert_eq!(scaled(s, true), Duration::from_secs(6));
        assert_eq!(scaled(Duration::from_secs(30), true), Duration::from_secs(90));
    }

    #[test]
    fn avisos_de_sesion() {
        assert_eq!(session_event(7), Some(true)); // bloquear
        assert_eq!(session_event(8), Some(false)); // desbloquear
        assert_eq!(session_event(2), Some(true)); // cambio rápido de usuario: se va
        assert_eq!(session_event(1), Some(false));
        assert_eq!(session_event(5), None); // inicio de sesión remoto: no cambia nada
    }

    #[test]
    fn pantalla() {
        assert!(screen_is_off(0));
        assert!(!screen_is_off(1));
        assert!(!screen_is_off(2)); // atenuada: sigue encendida
    }
}
