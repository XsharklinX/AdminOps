//! La vuelta automática a la versión anterior, y por qué puede no estar activa en un equipo.
//!
//! El instalador (`installer/`) guarda sus copias en `%ProgramData%\AdminOps`, y solo se fía de esa carpeta si es una
//! carpeta de verdad de los administradores. Si la creó antes un usuario sin permisos (una versión antigua de AdminOps
//! sin administrador, por ejemplo), el instalador no la usa y no hay vuelta automática: falla del lado seguro, pero sin
//! avisar. Aquí se mira con la misma regla que el instalador (`real_dir` y `owned_by` de `installer/src/main.rs`, copiadas
//! y no importadas) y, si la causa es el dueño, se arregla desde Ajustes → Versión.

use serde::Serialize;
use std::path::{Path, PathBuf};

#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct AutoReturn {
    /// La vuelta automática está disponible en este equipo.
    pub active: bool,
    /// "ok", "missing" (aún no existe), "link" (es un enlace), "owner" (la creó un usuario) o "unknown".
    pub cause: String,
    /// Qué pasa, en una o dos frases.
    pub reason: String,
    /// El botón «Repararlo» sirve (solo cuando la causa es el dueño).
    pub can_repair: bool,
}

fn program_data() -> Option<PathBuf> {
    std::env::var_os("ProgramData").map(|p| PathBuf::from(p).join("AdminOps"))
}

/// ¿Es un enlace (junction o enlace simbólico) y no una carpeta de verdad?
fn is_reparse_point(p: &Path) -> bool {
    #[cfg(windows)]
    {
        use std::os::windows::fs::MetadataExt;
        // FILE_ATTRIBUTE_REPARSE_POINT
        std::fs::symlink_metadata(p).is_ok_and(|m| m.file_attributes() & 0x400 != 0)
    }
    #[cfg(not(windows))]
    std::fs::symlink_metadata(p).is_ok_and(|m| m.file_type().is_symlink())
}

/// ¿El dueño de la carpeta es Administradores o SYSTEM? Misma regla que `owned_by(p, false)` del instalador: una carpeta
/// que creó un usuario la controla él y no sirve para guardar nada que se ejecute como administrador.
#[cfg(windows)]
pub(crate) fn owned_by_admins(p: &Path) -> Option<bool> {
    use std::os::windows::ffi::OsStrExt;
    use windows_sys::Win32::Foundation::LocalFree;
    use windows_sys::Win32::Security::Authorization::{GetNamedSecurityInfoW, SE_FILE_OBJECT};
    use windows_sys::Win32::Security::{IsWellKnownSid, WinBuiltinAdministratorsSid, WinLocalSystemSid, OWNER_SECURITY_INFORMATION, PSECURITY_DESCRIPTOR, PSID};
    let w: Vec<u16> = p.as_os_str().encode_wide().chain(Some(0)).collect();
    let mut owner: PSID = std::ptr::null_mut();
    let mut sd: PSECURITY_DESCRIPTOR = std::ptr::null_mut();
    // SAFETY: `w` acaba en 0; los punteros de salida son locales; `sd` se libera con LocalFree.
    let r = unsafe { GetNamedSecurityInfoW(w.as_ptr(), SE_FILE_OBJECT, OWNER_SECURITY_INFORMATION, &mut owner, std::ptr::null_mut(), std::ptr::null_mut(), std::ptr::null_mut(), &mut sd) };
    if r != 0 || owner.is_null() {
        return None;
    }
    // SAFETY: `owner` apunta dentro de `sd`, que sigue vivo hasta LocalFree.
    let ok = unsafe { IsWellKnownSid(owner, WinBuiltinAdministratorsSid) != 0 || IsWellKnownSid(owner, WinLocalSystemSid) != 0 };
    // SAFETY: `sd` lo reservó GetNamedSecurityInfoW.
    unsafe { LocalFree(sd as _) };
    Some(ok)
}

#[cfg(not(windows))]
pub(crate) fn owned_by_admins(_: &Path) -> Option<bool> {
    Some(true)
}

/// La causa según lo que se ve en la carpeta: `link` es un enlace, `owned` tiene dueño de confianza (None: no se pudo leer).
fn classify(exists: bool, link: bool, owned: Option<bool>) -> &'static str {
    match (exists, link, owned) {
        (false, _, _) => "missing",
        (true, true, _) => "link",
        (true, false, Some(true)) => "ok",
        (true, false, Some(false)) => "owner",
        (true, false, None) => "unknown",
    }
}

fn describe(cause: &str) -> AutoReturn {
    let (reason, can_repair) = match cause {
        "ok" => ("La carpeta donde el instalador guarda las copias es de los administradores.", false),
        "missing" => ("La carpeta donde el instalador guarda las copias todavía no existe en este equipo. La crea el instalador la próxima vez que se instale o se actualice AdminOps.", false),
        "link" => (
            "La carpeta donde el instalador guarda las copias es un enlace a otro sitio, y AdminOps no se fía de ella. No se ha tocado nada: borra a mano solo el enlace (no lo que hay detrás) y el instalador la creará de nuevo en la próxima actualización.",
            false,
        ),
        "owner" => (
            "La carpeta donde el instalador guarda las copias la creó un usuario sin permisos de administrador (una versión antigua de AdminOps), y por seguridad el instalador no la usa. Repararlo la pasa a los administradores; el instalador rehace lo de dentro en la próxima actualización.",
            true,
        ),
        _ => ("No se pudo comprobar la carpeta donde el instalador guarda las copias.", false),
    };
    AutoReturn { active: cause == "ok", cause: cause.into(), reason: reason.into(), can_repair }
}

fn status() -> AutoReturn {
    let Some(dir) = program_data() else { return describe("unknown") };
    let exists = std::fs::symlink_metadata(&dir).is_ok();
    let link = exists && is_reparse_point(&dir);
    let owned = if exists && !link { owned_by_admins(&dir) } else { None };
    describe(classify(exists, link, owned))
}

/// Ajustes → Versión: ¿hay vuelta automática en este equipo? Solo lee.
#[tauri::command(async)]
pub fn auto_return_status() -> AutoReturn {
    status()
}

/// «Repararlo»: pone a los administradores como dueños de `%ProgramData%\AdminOps` y restablece su herencia desde
/// ProgramData. Sin recursión: lo de dentro lo rehace el instalador. Solo si la causa es el dueño; con un enlace no toca nada.
#[tauri::command(async)]
pub fn auto_return_repair(app: tauri::AppHandle) -> Result<AutoReturn, String> {
    if !crate::elevation::is_elevated() {
        return Err("Requiere modo técnico: hay que ser administrador para cambiar el dueño de esa carpeta.".into());
    }
    let now = status();
    if now.cause != "owner" {
        return Err(if now.active { "Ya está activa: no hay nada que reparar.".into() } else { now.reason });
    }
    let dir = program_data().ok_or("No se sabe dónde está ProgramData.")?;
    let result = repair(&dir);
    crate::tweaks::record_app(&app, "Reparar la vuelta automática a la versión anterior", &result);
    result?;
    let after = status();
    if after.active {
        Ok(after)
    } else {
        Err("Se intentó repararla, pero la carpeta sigue sin ser de los administradores.".into())
    }
}

#[cfg(windows)]
fn repair(dir: &Path) -> Result<(), String> {
    let h = open_dir_no_follow(dir)?;
    set_admin_owner(&h)?;
    reset_inheritance(&h)
}

#[cfg(not(windows))]
fn repair(_: &Path) -> Result<(), String> {
    Err("Solo en Windows.".into())
}

/// Un handle de carpeta que se cierra solo.
#[cfg(windows)]
pub(crate) struct Dir(windows_sys::Win32::Foundation::HANDLE);

#[cfg(windows)]
impl Drop for Dir {
    fn drop(&mut self) {
        // SAFETY: el handle lo abrió CreateFileW y solo se cierra aquí.
        unsafe { windows_sys::Win32::Foundation::CloseHandle(self.0) };
    }
}

/// Quita el prefijo `\\?\` de una ruta final de Windows.
fn plain(p: &str) -> &str {
    p.strip_prefix(r"\\?\UNC\").map(|_| p).or_else(|| p.strip_prefix(r"\\?\")).unwrap_or(p).trim_end_matches('\\')
}

/// Abre la carpeta sin seguir enlaces y comprueba, sobre el propio handle (no sobre la ruta, que alguien podría cambiar
/// entre medias), que no es un enlace y que su ruta real es exactamente la esperada.
#[cfg(windows)]
pub(crate) fn open_dir_no_follow(dir: &Path) -> Result<Dir, String> {
    use std::os::windows::ffi::OsStrExt;
    use windows_sys::Win32::Foundation::INVALID_HANDLE_VALUE;
    use windows_sys::Win32::Storage::FileSystem::{
        CreateFileW, GetFileInformationByHandle, GetFinalPathNameByHandleW, BY_HANDLE_FILE_INFORMATION, FILE_FLAG_BACKUP_SEMANTICS, FILE_FLAG_OPEN_REPARSE_POINT, FILE_READ_ATTRIBUTES, FILE_SHARE_DELETE,
        FILE_SHARE_READ, FILE_SHARE_WRITE, OPEN_EXISTING, READ_CONTROL, VOLUME_NAME_DOS, WRITE_DAC, WRITE_OWNER,
    };
    enable_privilege("SeTakeOwnershipPrivilege");
    enable_privilege("SeRestorePrivilege");
    let w: Vec<u16> = dir.as_os_str().encode_wide().chain(Some(0)).collect();
    // SAFETY: `w` acaba en 0 y vive durante la llamada.
    let h = unsafe {
        CreateFileW(
            w.as_ptr(),
            READ_CONTROL | WRITE_OWNER | WRITE_DAC | FILE_READ_ATTRIBUTES,
            FILE_SHARE_READ | FILE_SHARE_WRITE | FILE_SHARE_DELETE,
            std::ptr::null(),
            OPEN_EXISTING,
            FILE_FLAG_OPEN_REPARSE_POINT | FILE_FLAG_BACKUP_SEMANTICS,
            std::ptr::null_mut(),
        )
    };
    if h == INVALID_HANDLE_VALUE {
        return Err(format!("No se pudo abrir la carpeta: {}", std::io::Error::last_os_error()));
    }
    let h = Dir(h);
    // SAFETY: `info` es una estructura de salida local y `h.0` un handle abierto.
    let mut info: BY_HANDLE_FILE_INFORMATION = unsafe { std::mem::zeroed() };
    if unsafe { GetFileInformationByHandle(h.0, &mut info) } == 0 {
        return Err("No se pudo leer la carpeta.".into());
    }
    // FILE_ATTRIBUTE_REPARSE_POINT: con el handle abierto sin seguir enlaces, si lo es, es un enlace.
    if info.dwFileAttributes & 0x400 != 0 {
        return Err("La carpeta es un enlace a otro sitio: no se toca.".into());
    }
    let mut buf = vec![0u16; 1024];
    // SAFETY: `buf` mide lo que se le dice.
    let n = unsafe { GetFinalPathNameByHandleW(h.0, buf.as_mut_ptr(), buf.len() as u32, VOLUME_NAME_DOS) } as usize;
    if n == 0 || n >= buf.len() {
        return Err("No se pudo comprobar la ruta real de la carpeta.".into());
    }
    let real = String::from_utf16_lossy(&buf[..n]);
    if !plain(&real).eq_ignore_ascii_case(plain(&dir.to_string_lossy())) {
        return Err("La ruta real de la carpeta no es la esperada (hay un enlace por el camino): no se toca.".into());
    }
    Ok(h)
}

/// Activa un privilegio del proceso (si lo tiene). Sin él, `WRITE_OWNER` puede no concederse aunque se sea administrador.
#[cfg(windows)]
fn enable_privilege(name: &str) {
    use windows_sys::Win32::Foundation::{CloseHandle, HANDLE, LUID};
    use windows_sys::Win32::Security::{AdjustTokenPrivileges, LookupPrivilegeValueW, LUID_AND_ATTRIBUTES, SE_PRIVILEGE_ENABLED, TOKEN_ADJUST_PRIVILEGES, TOKEN_PRIVILEGES, TOKEN_QUERY};
    use windows_sys::Win32::System::Threading::{GetCurrentProcess, OpenProcessToken};
    let w: Vec<u16> = name.encode_utf16().chain(Some(0)).collect();
    let mut luid = LUID { LowPart: 0, HighPart: 0 };
    // SAFETY: `w` acaba en 0; `luid` es de salida.
    if unsafe { LookupPrivilegeValueW(std::ptr::null(), w.as_ptr(), &mut luid) } == 0 {
        return;
    }
    let mut tok: HANDLE = std::ptr::null_mut();
    // SAFETY: el pseudo-handle del proceso siempre es válido; `tok` se cierra abajo.
    if unsafe { OpenProcessToken(GetCurrentProcess(), TOKEN_ADJUST_PRIVILEGES | TOKEN_QUERY, &mut tok) } == 0 {
        return;
    }
    let tp = TOKEN_PRIVILEGES { PrivilegeCount: 1, Privileges: [LUID_AND_ATTRIBUTES { Luid: luid, Attributes: SE_PRIVILEGE_ENABLED }] };
    // SAFETY: `tp` es una estructura completa y `tok` un token abierto con ese permiso.
    unsafe {
        AdjustTokenPrivileges(tok, 0, &tp, 0, std::ptr::null_mut(), std::ptr::null_mut());
        CloseHandle(tok);
    }
}

/// Pone «Administradores» como dueño del objeto abierto en `h`.
#[cfg(windows)]
pub(crate) fn set_admin_owner(h: &Dir) -> Result<(), String> {
    use windows_sys::Win32::Security::Authorization::{SetSecurityInfo, SE_FILE_OBJECT};
    use windows_sys::Win32::Security::{CreateWellKnownSid, WinBuiltinAdministratorsSid, OWNER_SECURITY_INFORMATION, SECURITY_MAX_SID_SIZE};
    let mut sid = vec![0u8; SECURITY_MAX_SID_SIZE as usize];
    let mut len = sid.len() as u32;
    // SAFETY: `sid` mide `len` bytes.
    if unsafe { CreateWellKnownSid(WinBuiltinAdministratorsSid, std::ptr::null_mut(), sid.as_mut_ptr().cast(), &mut len) } == 0 {
        return Err("No se pudo preparar el SID de Administradores.".into());
    }
    // SAFETY: el handle está abierto con WRITE_OWNER y `sid` es un SID completo.
    let r = unsafe { SetSecurityInfo(h.0, SE_FILE_OBJECT, OWNER_SECURITY_INFORMATION, sid.as_mut_ptr().cast(), std::ptr::null_mut(), std::ptr::null(), std::ptr::null()) };
    if r != 0 {
        return Err(format!("No se pudo cambiar el dueño de la carpeta (error {r})."));
    }
    Ok(())
}

/// Restablece la herencia del objeto abierto en `h`: quita la protección de su lista de permisos y deja un DACL sin
/// entradas propias, para que valgan las que hereda de ProgramData. Solo esa carpeta: no se recorre nada de dentro.
#[cfg(windows)]
fn reset_inheritance(h: &Dir) -> Result<(), String> {
    use windows_sys::Win32::Security::Authorization::{SetSecurityInfo, SE_FILE_OBJECT};
    use windows_sys::Win32::Security::{InitializeAcl, ACL, ACL_REVISION, DACL_SECURITY_INFORMATION, UNPROTECTED_DACL_SECURITY_INFORMATION};
    let mut acl = vec![0u64; 4]; // 32 bytes alineados: de sobra para un ACL vacío (8 bytes).
    // SAFETY: `acl` mide 32 bytes.
    if unsafe { InitializeAcl(acl.as_mut_ptr().cast::<ACL>(), 32, ACL_REVISION) } == 0 {
        return Err("No se pudo preparar la lista de permisos.".into());
    }
    // SAFETY: el handle está abierto con WRITE_DAC y `acl` es un ACL válido.
    let r = unsafe { SetSecurityInfo(h.0, SE_FILE_OBJECT, DACL_SECURITY_INFORMATION | UNPROTECTED_DACL_SECURITY_INFORMATION, std::ptr::null_mut(), std::ptr::null_mut(), acl.as_ptr().cast::<ACL>(), std::ptr::null()) };
    if r != 0 {
        return Err(format!("No se pudo restablecer la herencia de la carpeta (error {r})."));
    }
    Ok(())
}

/// ¿El dueño del objeto abierto en `h` es Administradores o SYSTEM? Como `owned_by_admins`, pero sobre el handle: por
/// ruta se seguiría un enlace que alguien pusiera entre medias, y se miraría el dueño de otra carpeta.
#[cfg(windows)]
pub(crate) fn handle_owned_by_admins(h: &Dir) -> Option<bool> {
    use windows_sys::Win32::Foundation::LocalFree;
    use windows_sys::Win32::Security::Authorization::{GetSecurityInfo, SE_FILE_OBJECT};
    use windows_sys::Win32::Security::{IsWellKnownSid, WinBuiltinAdministratorsSid, WinLocalSystemSid, OWNER_SECURITY_INFORMATION, PSECURITY_DESCRIPTOR, PSID};
    let mut owner: PSID = std::ptr::null_mut();
    let mut sd: PSECURITY_DESCRIPTOR = std::ptr::null_mut();
    // SAFETY: `h.0` es un handle abierto con READ_CONTROL; los punteros de salida son locales; `sd` se libera con LocalFree.
    let r = unsafe { GetSecurityInfo(h.0, SE_FILE_OBJECT, OWNER_SECURITY_INFORMATION, &mut owner, std::ptr::null_mut(), std::ptr::null_mut(), std::ptr::null_mut(), &mut sd) };
    if r != 0 || owner.is_null() {
        return None;
    }
    // SAFETY: `owner` apunta dentro de `sd`, que sigue vivo hasta LocalFree.
    let ok = unsafe { IsWellKnownSid(owner, WinBuiltinAdministratorsSid) != 0 || IsWellKnownSid(owner, WinLocalSystemSid) != 0 };
    // SAFETY: `sd` lo reservó GetSecurityInfo.
    unsafe { LocalFree(sd as _) };
    Some(ok)
}

/// Deja el objeto abierto en `h` con permisos propios y cerrados: el sistema y los administradores, todo; los
/// usuarios, solo leer. Sin herencia de arriba, y solo esa carpeta: no se propaga a lo que ya haya dentro
/// (`SetKernelObjectSecurity` no recorre nada, al contrario que `SetSecurityInfo`); lo que se cree después lo hereda.
#[cfg(windows)]
pub(crate) fn set_closed_dacl(h: &Dir) -> Result<(), String> {
    use windows_sys::Win32::Foundation::LocalFree;
    use windows_sys::Win32::Security::Authorization::ConvertStringSecurityDescriptorToSecurityDescriptorW;
    use windows_sys::Win32::Security::{SetKernelObjectSecurity, DACL_SECURITY_INFORMATION, PSECURITY_DESCRIPTOR};
    // P: sin herencia. SY y BA: control total. BU (usuarios): leer y recorrer (0x1200a9).
    let sddl: Vec<u16> = "D:P(A;OICI;FA;;;SY)(A;OICI;FA;;;BA)(A;OICI;0x1200a9;;;BU)".encode_utf16().chain(Some(0)).collect();
    let mut sd: PSECURITY_DESCRIPTOR = std::ptr::null_mut();
    // SAFETY: `sddl` acaba en 0; `sd` es de salida y se libera con LocalFree.
    if unsafe { ConvertStringSecurityDescriptorToSecurityDescriptorW(sddl.as_ptr(), 1, &mut sd, std::ptr::null_mut()) } == 0 {
        return Err("No se pudo preparar la lista de permisos.".into());
    }
    // SAFETY: el handle está abierto con WRITE_DAC y `sd` es un descriptor válido, con su DACL y la marca de protegido.
    let ok = unsafe { SetKernelObjectSecurity(h.0, DACL_SECURITY_INFORMATION, sd) } != 0;
    let why = std::io::Error::last_os_error();
    // SAFETY: `sd` lo reservó ConvertStringSecurityDescriptorToSecurityDescriptorW.
    unsafe { LocalFree(sd as _) };
    if !ok {
        return Err(format!("No se pudieron cerrar los permisos de la carpeta: {why}"));
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Sobre una carpeta de prueba en TEMP: tras cerrarla, no hereda nada y los usuarios solo leen.
    #[cfg(windows)]
    #[test]
    fn cerrar_los_permisos_con_el_handle() {
        use std::process::Command;
        let dir = std::env::temp_dir().join(format!("adminops-cerrada-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        // Lo que ya había dentro no se toca: sigue con lo que heredó al crearse.
        let old = dir.join("de-antes.txt");
        std::fs::write(&old, b"x").unwrap();
        let read = |p: &Path| String::from_utf8_lossy(&Command::new("icacls.exe").arg(p).output().unwrap().stdout).into_owned();
        let before = read(&old).replace(&old.to_string_lossy().into_owned(), "");
        let h = open_dir_no_follow(&dir).expect("abre la carpeta");
        // El dueño se lee del handle y coincide con el que se ve por la ruta.
        assert_eq!(handle_owned_by_admins(&h), owned_by_admins(&dir));
        assert!(handle_owned_by_admins(&h).is_some());
        set_closed_dacl(&h).expect("cierra los permisos");
        let acl = read(&dir);
        assert!(!acl.contains("(I)"), "no debería heredar nada: {acl}");
        assert!(acl.contains("(OI)(CI)(RX)") && acl.contains("(OI)(CI)(F)"), "{acl}");
        // Y queda protegida de verdad (SE_DACL_PROTECTED, 0x1000): lo heredable de arriba no le llega. Con el mismo
        // handle: quien hace la prueba, sin administrador, ya no podría abrirla otra vez para cambiar permisos.
        let mut sd: windows_sys::Win32::Security::PSECURITY_DESCRIPTOR = std::ptr::null_mut();
        let (mut control, mut revision) = (0u16, 0u32);
        // SAFETY: handle abierto con READ_CONTROL; `sd` es de salida y se libera con LocalFree.
        unsafe {
            use windows_sys::Win32::Security::Authorization::{GetSecurityInfo, SE_FILE_OBJECT};
            assert_eq!(GetSecurityInfo(h.0, SE_FILE_OBJECT, windows_sys::Win32::Security::DACL_SECURITY_INFORMATION, std::ptr::null_mut(), std::ptr::null_mut(), std::ptr::null_mut(), std::ptr::null_mut(), &mut sd), 0);
            assert!(windows_sys::Win32::Security::GetSecurityDescriptorControl(sd, &mut control, &mut revision) != 0);
            windows_sys::Win32::Foundation::LocalFree(sd as _);
        }
        assert!(control & 0x1000 != 0, "la lista de permisos no quedó protegida: {control:#x}");
        assert_eq!(read(&old).replace(&old.to_string_lossy().into_owned(), ""), before, "no se propaga hacia dentro");
        // Para borrarla: se le devuelve la herencia con el mismo handle.
        let _ = reset_inheritance(&h);
        drop(h);
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn la_causa_sale_de_lo_que_se_ve() {
        assert_eq!(classify(false, false, None), "missing");
        assert_eq!(classify(true, true, Some(true)), "link");
        assert_eq!(classify(true, false, Some(true)), "ok");
        assert_eq!(classify(true, false, Some(false)), "owner");
        assert_eq!(classify(true, false, None), "unknown");
    }

    #[test]
    fn solo_el_dueno_se_puede_reparar_y_solo_ok_esta_activa() {
        for cause in ["ok", "missing", "link", "owner", "unknown"] {
            let d = describe(cause);
            assert_eq!(d.can_repair, cause == "owner", "{cause}");
            assert_eq!(d.active, cause == "ok", "{cause}");
            assert!(!d.reason.is_empty());
        }
    }

    #[test]
    fn la_ruta_real_se_compara_sin_el_prefijo_de_windows() {
        assert_eq!(plain(r"\\?\C:\ProgramData\AdminOps"), r"C:\ProgramData\AdminOps");
        assert_eq!(plain(r"C:\ProgramData\AdminOps\"), r"C:\ProgramData\AdminOps");
        // Una ruta de red no se confunde con una local.
        assert_eq!(plain(r"\\?\UNC\srv\share"), r"\\?\UNC\srv\share");
    }

    /// Sobre una carpeta de prueba (en TEMP, nunca en ProgramData): se rompe la herencia, se restablece con el handle y la
    /// lista vuelve a traer permisos heredados del padre. Además un enlace se rechaza.
    #[cfg(windows)]
    #[test]
    fn restablecer_la_herencia_con_el_handle_y_rechazar_enlaces() {
        use std::process::Command;
        let base = std::env::temp_dir().join(format!("adminops-autoreturn-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&base);
        let dir = base.join("AdminOps");
        std::fs::create_dir_all(&dir).unwrap();
        let acl = |p: &Path| String::from_utf8_lossy(&Command::new("icacls.exe").arg(p).output().unwrap().stdout).into_owned();
        // Herencia cortada y solo el usuario con permisos propios.
        let user = std::env::var("USERNAME").unwrap();
        assert!(Command::new("icacls.exe").arg(&dir).args(["/inheritance:r", "/grant:r", &format!("{user}:(OI)(CI)F"), "/Q"]).status().unwrap().success());
        assert!(!acl(&dir).contains("(I)"), "debería haber perdido lo heredado: {}", acl(&dir));
        let h = open_dir_no_follow(&dir).expect("abre la carpeta y la ruta real coincide");
        reset_inheritance(&h).expect("restablece la herencia");
        drop(h);
        let after = acl(&dir);
        assert!(after.contains("(I)"), "tendría que heredar del padre: {after}");
        // Un enlace (junction) a otra carpeta no se abre.
        let target = base.join("otra");
        std::fs::create_dir_all(&target).unwrap();
        let link = base.join("enlace");
        let made = Command::new("cmd").args(["/C", "mklink", "/J"]).arg(&link).arg(&target).output().unwrap().status.success();
        if made {
            assert!(open_dir_no_follow(&link).is_err());
        }
        let _ = Command::new("cmd").args(["/C", "rmdir"]).arg(&link).status();
        let _ = std::fs::remove_dir_all(&base);
    }
}
