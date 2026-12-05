//! AdminOps Barra: lo que arranca con Windows para abrir la barra de uso rápido.
//!
//! Un programa pequeño, sin ventana y sin navegador, que no cambia nada del equipo: así el antivirus tiene menos
//! motivos para pararlo que a AdminOps (que sí toca registro, servicios y PowerShell). El instalador lo deja
//! arrancando para todas las cuentas por varios caminos a la vez (el «Ejecutar» del equipo, un acceso directo en la
//! carpeta Inicio común y una tarea al iniciar sesión) y AdminOps añade el de cada cuenta: si el antivirus bloquea uno,
//! entra otro. El primero que llega abre la barra (`adminops.exe --rocket`, de su misma carpeta) y los demás ven que ya
//! está y se van: nunca dos barras.
//!
//! No arranca nada si esa cuenta eligió «No arrancar conmigo» (HKCU\Software\AdminOps, `BarraNoArrancar` = 1).
#![cfg_attr(not(test), windows_subsystem = "windows")]

use std::time::{Duration, Instant};

/// La barra ya está abierta («solo el cohete»).
const MUTEX_ONLY: &str = "Local\\AdminOpsCoheteSolo";
/// AdminOps entera abierta (trae su barra, o abre la aparte en modo técnico).
const MUTEX_FULL: &str = "Local\\AdminOps-ventana-principal";
/// Otro arranque de este mismo programa en esta sesión (los caminos llegan casi a la vez).
const MUTEX_SELF: &str = "Local\\AdminOpsBarraArranque";

fn main() {
    if opted_out() {
        return;
    }
    // El mutex se queda abierto hasta salir: los arranques que lleguen mientras tanto se van.
    if !claim(MUTEX_SELF) {
        return;
    }
    if bar_up() {
        return;
    }
    let Some(exe) = std::env::current_exe().ok().and_then(|p| p.parent().map(|d| d.join("adminops.exe"))) else { return };
    if !exe.is_file() {
        return;
    }
    // Dos intentos: si el primero no llega a abrir la barra en 30 s (el equipo aún arrancando, o algo lo paró), otro.
    // Si AdminOps termina sola y sin error, es que la barra de esa cuenta está apagada u oculta: no se insiste.
    for _ in 0..2 {
        let Ok(mut child) = std::process::Command::new(&exe).arg("--rocket").current_dir(exe.parent().unwrap_or(std::path::Path::new("."))).spawn() else { continue };
        let t = Instant::now();
        while t.elapsed() < Duration::from_secs(30) {
            std::thread::sleep(Duration::from_millis(500));
            if bar_up() {
                return;
            }
            match child.try_wait() {
                Ok(Some(status)) if status.success() => return,
                Ok(Some(_)) => break,
                _ => {}
            }
        }
    }
}

fn bar_up() -> bool {
    exists(MUTEX_ONLY) || exists(MUTEX_FULL)
}

#[cfg(windows)]
fn wide(s: &str) -> Vec<u16> {
    s.encode_utf16().chain(Some(0)).collect()
}

/// ¿Esta cuenta eligió «No arrancar conmigo»?
#[cfg(windows)]
fn opted_out() -> bool {
    use windows_sys::Win32::System::Registry::{RegGetValueW, HKEY_CURRENT_USER, RRF_RT_REG_DWORD};
    let (key, value) = (wide("Software\\AdminOps"), wide("BarraNoArrancar"));
    let mut data: u32 = 0;
    let mut size = std::mem::size_of::<u32>() as u32;
    // SAFETY: cadenas terminadas en cero y un u32 vivo como destino, con su tamaño.
    let r = unsafe { RegGetValueW(HKEY_CURRENT_USER, key.as_ptr(), value.as_ptr(), RRF_RT_REG_DWORD, std::ptr::null_mut(), (&mut data as *mut u32).cast(), &mut size) };
    r == 0 && data == 1
}

#[cfg(windows)]
fn claim(name: &str) -> bool {
    use windows_sys::Win32::Foundation::{GetLastError, ERROR_ALREADY_EXISTS};
    use windows_sys::Win32::System::Threading::CreateMutexW;
    let name = wide(name);
    // SAFETY: nombre propio; el mutex vive lo que el proceso.
    unsafe {
        let h = CreateMutexW(std::ptr::null(), 0, name.as_ptr());
        !(h.is_null() || GetLastError() == ERROR_ALREADY_EXISTS)
    }
}

#[cfg(windows)]
fn exists(name: &str) -> bool {
    use windows_sys::Win32::Foundation::{CloseHandle, GetLastError, ERROR_ACCESS_DENIED};
    use windows_sys::Win32::System::Threading::{OpenMutexW, SYNCHRONIZATION_SYNCHRONIZE};
    let name = wide(name);
    // SAFETY: solo se abre y se cierra el mutex con nombre.
    unsafe {
        let h = OpenMutexW(SYNCHRONIZATION_SYNCHRONIZE, 0, name.as_ptr());
        if h.is_null() {
            // Existe pero es de un proceso elevado que no deja abrirlo: cuenta como que está.
            GetLastError() == ERROR_ACCESS_DENIED
        } else {
            CloseHandle(h);
            true
        }
    }
}

#[cfg(not(windows))]
fn opted_out() -> bool {
    true
}
#[cfg(not(windows))]
fn claim(_: &str) -> bool {
    false
}
#[cfg(not(windows))]
fn exists(_: &str) -> bool {
    false
}
