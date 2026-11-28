//! Carpeta de intercambio entre AdminOps elevada y el script que corre como el usuario de la sesión
//! (`run_script_as_user*`): el archivo de datos (`.json`) que deja AdminOps y la respuesta (`.txt`) que deja el script.
//!
//! No puede ir en la carpeta temporal del usuario: es suya, puede renombrarla y cambiarla por una unión a
//! `\RPC Control` con un enlace del Object Manager, y como los nombres van en la línea de órdenes de la tarea, AdminOps
//! elevada acabaría leyendo o borrando el archivo que él quisiera. Por eso, en cada llamada, AdminOps crea una carpeta
//! nueva `%ProgramData%\AdminOps-usuario-<guid aleatorio>` (en la raíz de ProgramData nadie puede renombrar las carpetas
//! de otro) con sus permisos puestos al crearla, sin herencia:
//! - dueño Administradores; SYSTEM y Administradores, control total;
//! - el usuario de la sesión, en la carpeta, solo crear archivos y leer/recorrer (ni subcarpetas, ni borrar lo que hay
//!   dentro, ni la carpeta); en los archivos que cree él, modificar.
//!
//! Al leer la respuesta se abre sin seguir enlaces y se comprueba, sobre el propio handle, que es un archivo normal (sin
//! punto de reanálisis, con un solo vínculo) y que su ruta real es la esperada dentro de esa carpeta; se lee y se borra
//! por ese handle. Al terminar se vacía (por handle, sin seguir enlaces) y se borra la carpeta.

use std::path::{Path, PathBuf};

/// Comienzo del nombre de las carpetas de intercambio (en la raíz de ProgramData).
pub(super) const PREFIX: &str = "AdminOps-usuario-";

/// Las carpetas que quedaron de una llamada anterior (AdminOps cerrada a la fuerza) se borran pasado este tiempo.
const ORPHAN_AGE: std::time::Duration = std::time::Duration::from_secs(3600);

/// Tope de la respuesta del script del usuario (4 MB): lo que pase de ahí no se lee.
const MAX_OUTPUT: u64 = 4 * 1024 * 1024;

/// ¿Es un SID en texto («S-1-5-21-…») y nada más? Va dentro del SDDL: cualquier otro carácter podría añadir permisos.
pub(super) fn valid_sid(sid: &str) -> bool {
    sid.len() <= 184 && sid.starts_with("S-1-") && sid[4..].split('-').all(|p| !p.is_empty() && p.bytes().all(|b| b.is_ascii_digit()))
}

/// Permisos de la carpeta de intercambio (protegidos: sin herencia de ProgramData). `owner_admins`: dueño Administradores (solo lo puede poner un administrador;
/// las pruebas sin administrador lo dejan en quien la crea).
/// - SYSTEM y Administradores: control total, en la carpeta y en lo de dentro.
/// - El usuario, en la carpeta (sin herencia): 0x1200AB = listar (0x1), crear archivos (0x2), leer atributos extendidos
///   (0x8), recorrer (0x20), leer atributos (0x80), leer permisos (0x20000) y sincronizar (0x100000). Sin crear
///   subcarpetas (0x4), sin borrar lo de dentro (0x40) y sin borrar la carpeta (0x10000).
/// - El usuario, en los archivos que se creen dentro (OI + IO, no en la carpeta): 0x1301BF = modificar.
/// - DERECHOS DE PROPIETARIO (OW), igual en esos archivos: el dueño (el usuario, en lo que crea él) se queda en
///   modificar, sin cambiar sus permisos ni su dueño.
/// - Etiqueta de integridad media: el script del usuario no corre con integridad alta.
pub(super) fn dir_sddl(sid: &str, owner_admins: bool) -> String {
    format!(
        "{}D:P(A;OICI;FA;;;SY)(A;OICI;FA;;;BA)(A;;0x1200ab;;;{sid})(A;OIIO;0x1301bf;;;{sid})(A;OIIO;0x1301bf;;;OW)S:(ML;;NW;;;ME)",
        if owner_admins { "O:BA" } else { "" }
    )
}

/// Permisos del archivo de datos: lo escribe AdminOps y el usuario solo lo lee.
pub(super) fn data_sddl(sid: &str, owner_admins: bool) -> String {
    format!("{}D:P(A;;FA;;;SY)(A;;FA;;;BA)(A;;FR;;;{sid})", if owner_admins { "O:BA" } else { "" })
}

/// Un GUID aleatorio (versión 4) en minúsculas, del generador del sistema.
fn random_guid() -> Result<String, String> {
    let mut b = [0u8; 16];
    #[cfg(windows)]
    {
        use windows_sys::Win32::Security::Cryptography::{BCryptGenRandom, BCRYPT_USE_SYSTEM_PREFERRED_RNG};
        // SAFETY: `b` mide lo que se le dice.
        if unsafe { BCryptGenRandom(std::ptr::null_mut(), b.as_mut_ptr(), b.len() as u32, BCRYPT_USE_SYSTEM_PREFERRED_RNG) } != 0 {
            return Err("no se pudo generar un nombre aleatorio".into());
        }
    }
    #[cfg(not(windows))]
    return Err("Solo en Windows.".into());
    b[6] = (b[6] & 0x0f) | 0x40;
    b[8] = (b[8] & 0x3f) | 0x80;
    let h: String = b.iter().map(|x| format!("{x:02x}")).collect();
    Ok(format!("{}-{}-{}-{}-{}", &h[..8], &h[8..12], &h[12..16], &h[16..20], &h[20..]))
}

/// Quita `\\?\` y la barra final de una ruta, para comparar.
fn plain(p: &str) -> &str {
    p.strip_prefix(r"\\?\").unwrap_or(p).trim_end_matches('\\')
}

/// La carpeta ProgramData según Windows (no la variable de entorno, que un usuario puede cambiar en la suya).
#[cfg(windows)]
pub(super) fn program_data() -> Option<PathBuf> {
    use windows::Win32::System::Com::CoTaskMemFree;
    use windows::Win32::UI::Shell::{FOLDERID_ProgramData, SHGetKnownFolderPath, KF_FLAG_DEFAULT};
    // SAFETY: la cadena la reserva Windows y se libera con CoTaskMemFree tras copiarla.
    unsafe {
        let p = SHGetKnownFolderPath(&FOLDERID_ProgramData, KF_FLAG_DEFAULT, None).ok()?;
        let s = p.to_string().ok();
        CoTaskMemFree(Some(p.0 as *const std::ffi::c_void));
        s.filter(|s| !s.is_empty()).map(PathBuf::from)
    }
}

#[cfg(windows)]
mod win {
    use super::plain;
    use std::os::windows::ffi::OsStrExt;
    use std::path::Path;
    use windows_sys::Win32::Foundation::{CloseHandle, LocalFree, FILETIME, HANDLE, INVALID_HANDLE_VALUE};
    use windows_sys::Win32::Security::Authorization::{ConvertStringSecurityDescriptorToSecurityDescriptorW, SDDL_REVISION_1};
    use windows_sys::Win32::Security::{PSECURITY_DESCRIPTOR, SECURITY_ATTRIBUTES};
    use windows_sys::Win32::Storage::FileSystem::{
        CreateFileW, GetFileInformationByHandle, GetFinalPathNameByHandleW, SetFileInformationByHandle, BY_HANDLE_FILE_INFORMATION, FileDispositionInfo,
        FileDispositionInfoEx, FILE_DISPOSITION_FLAG_DELETE, FILE_DISPOSITION_FLAG_IGNORE_READONLY_ATTRIBUTE, FILE_DISPOSITION_FLAG_POSIX_SEMANTICS,
        FILE_DISPOSITION_INFO, FILE_DISPOSITION_INFO_EX, FILE_FLAG_BACKUP_SEMANTICS, FILE_FLAG_OPEN_REPARSE_POINT, VOLUME_NAME_DOS,
    };

    pub(super) fn wide(p: &Path) -> Vec<u16> {
        p.as_os_str().encode_wide().chain(Some(0)).collect()
    }

    /// Un handle que se cierra solo.
    pub(super) struct H(pub(super) HANDLE);

    impl Drop for H {
        fn drop(&mut self) {
            // SAFETY: handle abierto por este módulo y cerrado una sola vez.
            unsafe { CloseHandle(self.0) };
        }
    }

    /// Un descriptor de seguridad en SDDL, liberado al soltarlo.
    pub(super) struct Sd(PSECURITY_DESCRIPTOR);

    impl Sd {
        pub(super) fn new(sddl: &str) -> Result<Self, String> {
            let w: Vec<u16> = sddl.encode_utf16().chain(Some(0)).collect();
            let mut sd: PSECURITY_DESCRIPTOR = std::ptr::null_mut();
            // SAFETY: `w` acaba en 0 y vive durante la llamada; `sd` se libera en Drop.
            if unsafe { ConvertStringSecurityDescriptorToSecurityDescriptorW(w.as_ptr(), SDDL_REVISION_1, &mut sd, std::ptr::null_mut()) } == 0 {
                return Err(format!("permisos no válidos: {}", std::io::Error::last_os_error()));
            }
            Ok(Self(sd))
        }

        pub(super) fn attributes(&self) -> SECURITY_ATTRIBUTES {
            SECURITY_ATTRIBUTES { nLength: std::mem::size_of::<SECURITY_ATTRIBUTES>() as u32, lpSecurityDescriptor: self.0, bInheritHandle: 0 }
        }
    }

    impl Drop for Sd {
        fn drop(&mut self) {
            // SAFETY: reservado por ConvertStringSecurityDescriptorToSecurityDescriptorW.
            unsafe { LocalFree(self.0 as _) };
        }
    }

    /// Abre `p` sin seguir enlaces (si es un enlace, se abre el propio enlace). Con `dir`, también carpetas.
    pub(super) fn open(p: &Path, access: u32, share: u32, dir: bool) -> std::io::Result<H> {
        let w = wide(p);
        let flags = FILE_FLAG_OPEN_REPARSE_POINT | if dir { FILE_FLAG_BACKUP_SEMANTICS } else { 0 };
        // SAFETY: `w` acaba en 0 y vive durante la llamada.
        let h = unsafe { CreateFileW(w.as_ptr(), access, share, std::ptr::null(), windows_sys::Win32::Storage::FileSystem::OPEN_EXISTING, flags, std::ptr::null_mut()) };
        if h == INVALID_HANDLE_VALUE {
            return Err(std::io::Error::last_os_error());
        }
        Ok(H(h))
    }

    pub(super) fn info(h: &H) -> Option<BY_HANDLE_FILE_INFORMATION> {
        // SAFETY: `i` es una estructura de salida local y `h.0` un handle abierto.
        let mut i: BY_HANDLE_FILE_INFORMATION = unsafe { std::mem::zeroed() };
        (unsafe { GetFileInformationByHandle(h.0, &mut i) } != 0).then_some(i)
    }

    /// La ruta real del objeto abierto, sin `\\?\` ni barra final.
    pub(super) fn final_path(h: &H) -> Option<String> {
        let mut buf = vec![0u16; 1024];
        // SAFETY: `buf` mide lo que se le dice.
        let n = unsafe { GetFinalPathNameByHandleW(h.0, buf.as_mut_ptr(), buf.len() as u32, VOLUME_NAME_DOS) } as usize;
        (n > 0 && n < buf.len()).then(|| plain(&String::from_utf16_lossy(&buf[..n])).to_string())
    }

    /// Marca para borrar lo abierto en `h` (se borra al cerrarlo). Con la semántica POSIX el nombre desaparece al momento
    /// aunque alguien lo tenga abierto; y sin mirar si es de solo lectura (el usuario puede ponérselo a lo suyo).
    pub(super) fn mark_delete(h: &H) -> bool {
        let ex = FILE_DISPOSITION_INFO_EX { Flags: FILE_DISPOSITION_FLAG_DELETE | FILE_DISPOSITION_FLAG_POSIX_SEMANTICS | FILE_DISPOSITION_FLAG_IGNORE_READONLY_ATTRIBUTE };
        // SAFETY: estructuras locales del tamaño que se dice; `h.0` abierto con DELETE.
        unsafe {
            if SetFileInformationByHandle(h.0, FileDispositionInfoEx, &ex as *const _ as *const _, std::mem::size_of::<FILE_DISPOSITION_INFO_EX>() as u32) != 0 {
                return true;
            }
            let old = FILE_DISPOSITION_INFO { DeleteFile: true };
            SetFileInformationByHandle(h.0, FileDispositionInfo, &old as *const _ as *const _, std::mem::size_of::<FILE_DISPOSITION_INFO>() as u32) != 0
        }
    }

    /// ¿Es de Administradores (el dueño)?
    pub(super) fn owned_by_admins(h: &H) -> bool {
        use windows_sys::Win32::Security::Authorization::{GetSecurityInfo, SE_FILE_OBJECT};
        use windows_sys::Win32::Security::{IsWellKnownSid, WinBuiltinAdministratorsSid, OWNER_SECURITY_INFORMATION, PSID};
        let mut owner: PSID = std::ptr::null_mut();
        let mut sd: PSECURITY_DESCRIPTOR = std::ptr::null_mut();
        // SAFETY: salidas locales; `sd` (que contiene `owner`) se libera con LocalFree.
        unsafe {
            if GetSecurityInfo(h.0, SE_FILE_OBJECT, OWNER_SECURITY_INFORMATION, &mut owner, std::ptr::null_mut(), std::ptr::null_mut(), std::ptr::null_mut(), &mut sd) != 0 {
                return false;
            }
            let r = !owner.is_null() && IsWellKnownSid(owner, WinBuiltinAdministratorsSid) != 0;
            LocalFree(sd as _);
            r
        }
    }

    /// ¿Permisos como los de `dir_sddl`? Protegidos (sin herencia) y nadie salvo SYSTEM y Administradores puede borrar la
    /// carpeta, lo de dentro, cambiar sus permisos o su dueño. Las entradas que solo se heredan (IO) no cuentan para la
    /// carpeta. Cualquier tipo de entrada que no sea permitir o denegar sin más, tampoco se acepta.
    pub(super) fn dacl_is_locked(h: &H) -> bool {
        use windows_sys::Win32::Security::Authorization::{GetSecurityInfo, SE_FILE_OBJECT};
        use windows_sys::Win32::Security::{
            GetAce, GetSecurityDescriptorControl, IsWellKnownSid, WinBuiltinAdministratorsSid, WinLocalSystemSid, ACCESS_ALLOWED_ACE, ACE_HEADER, ACL,
            DACL_SECURITY_INFORMATION, INHERIT_ONLY_ACE, SE_DACL_PROTECTED,
        };
        const ALLOWED: u8 = 0;
        const DENIED: u8 = 1;
        // DELETE, WRITE_DAC, WRITE_OWNER, FILE_DELETE_CHILD, GENERIC_ALL y GENERIC_WRITE.
        const FORBIDDEN: u32 = 0x1_0000 | 0x4_0000 | 0x8_0000 | 0x40 | 0x1000_0000 | 0x4000_0000;
        let mut dacl: *mut ACL = std::ptr::null_mut();
        let mut sd: PSECURITY_DESCRIPTOR = std::ptr::null_mut();
        // SAFETY: salidas locales; `sd` (que contiene `dacl` y sus entradas) se libera con LocalFree al final.
        unsafe {
            if GetSecurityInfo(h.0, SE_FILE_OBJECT, DACL_SECURITY_INFORMATION, std::ptr::null_mut(), std::ptr::null_mut(), &mut dacl, std::ptr::null_mut(), &mut sd) != 0 {
                return false;
            }
            let ok = (|| {
                let (mut control, mut rev) = (0u16, 0u32);
                if dacl.is_null() || GetSecurityDescriptorControl(sd, &mut control, &mut rev) == 0 || control & SE_DACL_PROTECTED == 0 {
                    return false;
                }
                for i in 0..(*dacl).AceCount as u32 {
                    let mut ace: *mut core::ffi::c_void = std::ptr::null_mut();
                    if GetAce(dacl, i, &mut ace) == 0 || ace.is_null() {
                        return false;
                    }
                    let header = &*(ace as *const ACE_HEADER);
                    match header.AceType {
                        DENIED => continue,
                        ALLOWED => {}
                        _ => return false,
                    }
                    if header.AceFlags as u32 & INHERIT_ONLY_ACE != 0 {
                        continue;
                    }
                    let a = &*(ace as *const ACCESS_ALLOWED_ACE);
                    let sid = &a.SidStart as *const u32 as *mut core::ffi::c_void;
                    let trusted = IsWellKnownSid(sid, WinLocalSystemSid) != 0 || IsWellKnownSid(sid, WinBuiltinAdministratorsSid) != 0;
                    if !trusted && a.Mask & FORBIDDEN != 0 {
                        return false;
                    }
                }
                true
            })();
            LocalFree(sd as _);
            ok
        }
    }

    /// Antigüedad de una fecha de Windows (si es del futuro, cero).
    pub(super) fn age(ft: FILETIME) -> std::time::Duration {
        // 100 ns desde 1601; la época Unix es 11 644 473 600 s después.
        let t = ((ft.dwHighDateTime as u64) << 32) | ft.dwLowDateTime as u64;
        let then = (t / 10_000_000) as i64 - 11_644_473_600;
        let now = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_or(0, |d| d.as_secs() as i64);
        std::time::Duration::from_secs(now.saturating_sub(then).max(0) as u64)
    }
}

/// La carpeta de intercambio de una llamada. Al soltarla se vacía y se borra.
pub(super) struct ExchangeDir {
    path: PathBuf,
    /// Su ruta real (sin `\\?\`), para comprobar dónde está de verdad lo que se lee.
    real: String,
    sid: String,
    owner_admins: bool,
}

impl ExchangeDir {
    /// Crea la carpeta de esta llamada en ProgramData. Solo elevado: sin elevar no se usa este camino.
    pub(super) fn create(sid: &str) -> Result<Self, String> {
        if !crate::elevation::is_elevated() {
            return Err("sin administrador no se usa la carpeta de intercambio".into());
        }
        #[cfg(windows)]
        {
            let pd = program_data().ok_or("no se encuentra ProgramData")?;
            Self::create_in(&pd, sid, true)
        }
        #[cfg(not(windows))]
        {
            let _ = sid;
            Err("Solo en Windows.".into())
        }
    }

    /// Crea la carpeta en `parent` con los permisos de `dir_sddl`. Si ya existe una con ese nombre, prueba otro (hasta
    /// 3): nunca se reutiliza una que ya estaba.
    #[cfg(windows)]
    pub(super) fn create_in(parent: &Path, sid: &str, owner_admins: bool) -> Result<Self, String> {
        use windows_sys::Win32::Foundation::ERROR_ALREADY_EXISTS;
        use windows_sys::Win32::Storage::FileSystem::{CreateDirectoryW, FILE_ATTRIBUTE_REPARSE_POINT, FILE_READ_ATTRIBUTES, FILE_SHARE_DELETE, FILE_SHARE_READ, FILE_SHARE_WRITE};
        if !valid_sid(sid) {
            return Err("el usuario de la sesión no tiene un SID válido".into());
        }
        let sd = win::Sd::new(&dir_sddl(sid, owner_admins))?;
        let sa = sd.attributes();
        for _ in 0..3 {
            let path = parent.join(format!("{PREFIX}{}", random_guid()?));
            let w = win::wide(&path);
            // SAFETY: `w` acaba en 0 y `sa` (con `sd`) vive durante la llamada.
            if unsafe { CreateDirectoryW(w.as_ptr(), &sa) } == 0 {
                let e = std::io::Error::last_os_error();
                if e.raw_os_error() == Some(ERROR_ALREADY_EXISTS as i32) {
                    continue;
                }
                return Err(format!("no se pudo crear la carpeta de intercambio: {e}"));
            }
            // Recién creada por nosotros; aun así se comprueba en el handle que es una carpeta normal y dónde está.
            let real = (|| {
                let h = win::open(&path, FILE_READ_ATTRIBUTES, FILE_SHARE_READ | FILE_SHARE_WRITE | FILE_SHARE_DELETE, true).ok()?;
                win::info(&h).filter(|i| i.dwFileAttributes & FILE_ATTRIBUTE_REPARSE_POINT == 0)?;
                win::final_path(&h)
            })();
            let Some(real) = real else {
                let w = win::wide(&path);
                // SAFETY: `w` acaba en 0. Es la carpeta vacía que se acaba de crear.
                unsafe { windows_sys::Win32::Storage::FileSystem::RemoveDirectoryW(w.as_ptr()) };
                return Err("la carpeta de intercambio no es una carpeta normal".into());
            };
            return Ok(Self { path, real, sid: sid.to_string(), owner_admins });
        }
        Err("no se pudo crear una carpeta de intercambio nueva".into())
    }

    /// Para las pruebas: una carpeta normal (sin los permisos de intercambio), donde se pueden crear enlaces.
    #[cfg(test)]
    fn over_plain_dir(path: PathBuf) -> Self {
        use windows_sys::Win32::Storage::FileSystem::{FILE_READ_ATTRIBUTES, FILE_SHARE_DELETE, FILE_SHARE_READ, FILE_SHARE_WRITE};
        let h = win::open(&path, FILE_READ_ATTRIBUTES, FILE_SHARE_READ | FILE_SHARE_WRITE | FILE_SHARE_DELETE, true).unwrap();
        let real = win::final_path(&h).unwrap();
        Self { path, real, sid: String::new(), owner_admins: false }
    }

    /// La ruta de un archivo de la carpeta (para la línea de órdenes del script del usuario).
    pub(super) fn file(&self, name: &str) -> PathBuf {
        self.path.join(name)
    }

    /// Escribe el archivo de datos: nuevo, de Administradores y que el usuario solo puede leer.
    #[cfg(windows)]
    pub(super) fn write_data(&self, name: &str, data: &str) -> Result<(), String> {
        use std::io::Write;
        use std::os::windows::io::FromRawHandle;
        use windows_sys::Win32::Foundation::{GENERIC_WRITE, INVALID_HANDLE_VALUE};
        use windows_sys::Win32::Storage::FileSystem::{CreateFileW, CREATE_NEW, FILE_ATTRIBUTE_NORMAL, FILE_FLAG_OPEN_REPARSE_POINT};
        let sd = win::Sd::new(&data_sddl(&self.sid, self.owner_admins))?;
        let sa = sd.attributes();
        let w = win::wide(&self.file(name));
        // SAFETY: `w` acaba en 0 y `sa` (con `sd`) vive durante la llamada.
        let h = unsafe { CreateFileW(w.as_ptr(), GENERIC_WRITE, 0, &sa, CREATE_NEW, FILE_ATTRIBUTE_NORMAL | FILE_FLAG_OPEN_REPARSE_POINT, std::ptr::null_mut()) };
        if h == INVALID_HANDLE_VALUE {
            return Err(format!("no se pudo crear el archivo de datos: {}", std::io::Error::last_os_error()));
        }
        // SAFETY: handle recién abierto y solo nuestro; lo cierra `File`.
        let mut f = unsafe { std::fs::File::from_raw_handle(h as _) };
        f.write_all(data.as_bytes()).map_err(|e| e.to_string())
    }

    /// Lee y borra un archivo de la carpeta, solo si es un archivo normal (no un enlace, con un solo vínculo) y su ruta
    /// real es la de ese nombre en esta carpeta. Todo sobre el mismo handle, abierto sin seguir enlaces.
    #[cfg(windows)]
    pub(super) fn take(&self, name: &str) -> Result<Vec<u8>, String> {
        use std::io::Read;
        use windows_sys::Win32::Foundation::{ERROR_SHARING_VIOLATION, GENERIC_READ};
        use windows_sys::Win32::Storage::FileSystem::{DELETE, FILE_ATTRIBUTE_DIRECTORY, FILE_ATTRIBUTE_REPARSE_POINT, FILE_SHARE_READ};
        let path = self.file(name);
        // Quien lo escribió acaba de cerrarlo: si aún lo tiene abierto, se espera un poco.
        let mut tries = 0;
        let h = loop {
            match win::open(&path, GENERIC_READ | DELETE, FILE_SHARE_READ, false) {
                Ok(h) => break h,
                Err(e) if e.raw_os_error() == Some(ERROR_SHARING_VIOLATION as i32) && tries < 10 => {
                    tries += 1;
                    std::thread::sleep(std::time::Duration::from_millis(100));
                }
                Err(e) => return Err(format!("no se pudo abrir la respuesta: {e}")),
            }
        };
        let i = win::info(&h).ok_or("no se pudo leer la respuesta")?;
        if i.dwFileAttributes & FILE_ATTRIBUTE_REPARSE_POINT != 0 {
            return Err("la respuesta es un enlace: no se lee".into());
        }
        if i.dwFileAttributes & FILE_ATTRIBUTE_DIRECTORY != 0 {
            return Err("la respuesta no es un archivo".into());
        }
        if i.nNumberOfLinks != 1 {
            return Err("la respuesta tiene más de un vínculo: no se lee".into());
        }
        if ((i.nFileSizeHigh as u64) << 32 | i.nFileSizeLow as u64) > MAX_OUTPUT {
            return Err("la respuesta es demasiado grande: no se lee".into());
        }
        let expected = format!("{}\\{name}", self.real);
        if !win::final_path(&h).is_some_and(|p| p.eq_ignore_ascii_case(&expected)) {
            return Err("la respuesta no está donde debe: no se lee".into());
        }
        let mut bytes = Vec::new();
        {
            use std::os::windows::io::FromRawHandle;
            // SAFETY: se toma prestado el handle (ManuallyDrop: lo sigue cerrando `h`).
            let f = std::mem::ManuallyDrop::new(unsafe { std::fs::File::from_raw_handle(h.0 as _) });
            // Con tope también al leer (por si creciera entre medias): un byte de más ya es demasiado.
            (&*f).take(MAX_OUTPUT + 1).read_to_end(&mut bytes).map_err(|e| e.to_string())?;
        }
        if bytes.len() as u64 > MAX_OUTPUT {
            return Err("la respuesta es demasiado grande: no se lee".into());
        }
        if !win::mark_delete(&h) {
            log::warn!("Como el usuario de la sesión: no se pudo borrar la respuesta: {}", std::io::Error::last_os_error());
        }
        Ok(bytes)
    }
}

/// Vacía y borra una carpeta de intercambio. Antes se comprueba sobre su handle (abierto sin seguir enlaces) que no es un
/// enlace y que su ruta real es `real`; con `min_age` (las huérfanas), además, que es de Administradores, que sus
/// permisos son los de `dir_sddl` (`dacl_is_locked`) y que tiene al menos esa edad. Ese handle se abre sin compartir el
/// borrado y sigue abierto mientras se recorre y se borra lo de dentro: entre tanto nadie puede renombrar la carpeta ni
/// cambiarla por un enlace. Cada cosa de dentro se abre sin seguir enlaces y se borra por su handle: si es un enlace se
/// borra el enlace, nunca aquello a lo que apunta.
#[cfg(windows)]
fn remove_dir(dir: &Path, real: &str, min_age: Option<std::time::Duration>) -> bool {
    use windows_sys::Win32::Storage::FileSystem::{DELETE, FILE_ATTRIBUTE_DIRECTORY, FILE_ATTRIBUTE_REPARSE_POINT, FILE_READ_ATTRIBUTES, FILE_SHARE_DELETE, FILE_SHARE_READ, FILE_SHARE_WRITE, READ_CONTROL};
    let share = FILE_SHARE_READ | FILE_SHARE_WRITE | FILE_SHARE_DELETE;
    // Sin FILE_SHARE_DELETE: mientras esté abierto, nadie más la abre para borrarla o renombrarla.
    let Ok(h) = win::open(dir, DELETE | READ_CONTROL | FILE_READ_ATTRIBUTES, FILE_SHARE_READ | FILE_SHARE_WRITE, true) else { return false };
    let Some(i) = win::info(&h) else { return false };
    if i.dwFileAttributes & FILE_ATTRIBUTE_REPARSE_POINT != 0 || i.dwFileAttributes & FILE_ATTRIBUTE_DIRECTORY == 0 {
        return false;
    }
    if !win::final_path(&h).is_some_and(|p| p.eq_ignore_ascii_case(real)) {
        return false;
    }
    if let Some(min_age) = min_age {
        if !win::owned_by_admins(&h) || !win::dacl_is_locked(&h) || win::age(i.ftCreationTime) < min_age {
            return false;
        }
    }
    if let Ok(entries) = std::fs::read_dir(dir) {
        for e in entries.flatten() {
            match win::open(&e.path(), DELETE | FILE_READ_ATTRIBUTES, share, true) {
                Ok(child) => {
                    if !win::mark_delete(&child) {
                        log::warn!("Carpeta de intercambio: no se pudo borrar {:?}: {}", e.file_name(), std::io::Error::last_os_error());
                    }
                }
                Err(err) => log::warn!("Carpeta de intercambio: no se pudo abrir {:?}: {err}", e.file_name()),
            }
        }
    }
    win::mark_delete(&h)
}

impl Drop for ExchangeDir {
    fn drop(&mut self) {
        #[cfg(windows)]
        if !remove_dir(&self.path, &self.real, None) {
            log::warn!("Como el usuario de la sesión: no se pudo borrar la carpeta de intercambio {}", self.path.display());
        }
    }
}

/// Al arrancar (elevada): borra las carpetas de intercambio que quedaron de otras veces, con más de una hora, que sean
/// de Administradores y no enlaces. Las demás (p. ej. una que creó un usuario con ese nombre) no se tocan.
pub fn clean_orphans() {
    if !crate::elevation::is_elevated() {
        return;
    }
    #[cfg(windows)]
    {
        let Some(pd) = program_data() else { return };
        let Ok(entries) = std::fs::read_dir(&pd) else { return };
        let mut n = 0;
        for e in entries.flatten() {
            let name = e.file_name().to_string_lossy().into_owned();
            let path = e.path();
            let ours = name.get(..PREFIX.len()).is_some_and(|p| p.eq_ignore_ascii_case(PREFIX)) && name.len() > PREFIX.len();
            if ours && remove_dir(&path, plain(&path.to_string_lossy()), Some(ORPHAN_AGE)) {
                n += 1;
            }
        }
        if n > 0 {
            log::info!("Borradas {n} carpetas de intercambio con el usuario de la sesión que quedaron de otras veces.");
        }
    }
}

#[cfg(all(test, windows))]
mod tests {
    use super::*;

    fn own_sid() -> String {
        crate::target_user::own_sid().expect("SID propio").to_string()
    }

    /// Los permisos de una carpeta o archivo, en SDDL (dueño, permisos y etiqueta).
    fn sddl_of(p: &Path) -> String {
        use windows_sys::Win32::Security::Authorization::{ConvertSecurityDescriptorToStringSecurityDescriptorW, GetSecurityInfo, SDDL_REVISION_1, SE_FILE_OBJECT};
        use windows_sys::Win32::Security::{DACL_SECURITY_INFORMATION, LABEL_SECURITY_INFORMATION, OWNER_SECURITY_INFORMATION, PSECURITY_DESCRIPTOR};
        use windows_sys::Win32::Storage::FileSystem::{FILE_SHARE_DELETE, FILE_SHARE_READ, FILE_SHARE_WRITE, READ_CONTROL};
        let h = win::open(p, READ_CONTROL, FILE_SHARE_READ | FILE_SHARE_WRITE | FILE_SHARE_DELETE, true).unwrap();
        let what = OWNER_SECURITY_INFORMATION | DACL_SECURITY_INFORMATION | LABEL_SECURITY_INFORMATION;
        let mut sd: PSECURITY_DESCRIPTOR = std::ptr::null_mut();
        let mut s: windows_sys::core::PWSTR = std::ptr::null_mut();
        // SAFETY: salidas locales, liberadas con LocalFree.
        unsafe {
            assert_eq!(GetSecurityInfo(h.0, SE_FILE_OBJECT, what, std::ptr::null_mut(), std::ptr::null_mut(), std::ptr::null_mut(), std::ptr::null_mut(), &mut sd), 0);
            assert_ne!(ConvertSecurityDescriptorToStringSecurityDescriptorW(sd, SDDL_REVISION_1, what, &mut s, std::ptr::null_mut()), 0);
            let mut n = 0;
            while *s.add(n) != 0 {
                n += 1;
            }
            let out = String::from_utf16_lossy(std::slice::from_raw_parts(s, n));
            windows_sys::Win32::Foundation::LocalFree(s as _);
            windows_sys::Win32::Foundation::LocalFree(sd as _);
            out
        }
    }

    #[test]
    fn solo_sids_en_el_sddl() {
        assert!(valid_sid("S-1-5-21-1-2-3-1001"));
        assert!(valid_sid("S-1-5-18"));
        for bad in ["", "S-1-", "S-1-5-", "S-1-5--1", "S-1-5-21)(A;;FA;;;WD", "s-1-5-18", "S-1-5-18 ", "WD"] {
            assert!(!valid_sid(bad), "{bad}");
        }
        assert_eq!(
            dir_sddl("S-1-5-21-1-2-3-1001", true),
            "O:BAD:P(A;OICI;FA;;;SY)(A;OICI;FA;;;BA)(A;;0x1200ab;;;S-1-5-21-1-2-3-1001)(A;OIIO;0x1301bf;;;S-1-5-21-1-2-3-1001)(A;OIIO;0x1301bf;;;OW)S:(ML;;NW;;;ME)"
        );
        // Windows lo entiende tal cual.
        assert!(win::Sd::new(&dir_sddl("S-1-5-21-1-2-3-1001", true)).is_ok());
        assert!(win::Sd::new(&data_sddl("S-1-5-21-1-2-3-1001", true)).is_ok());
    }

    #[test]
    fn el_guid_es_nuevo_cada_vez() {
        let (a, b) = (random_guid().unwrap(), random_guid().unwrap());
        assert_ne!(a, b);
        assert_eq!(a.len(), 36);
        assert_eq!(a.as_bytes()[14], b'4');
    }

    /// Una carpeta de prueba en %TEMP% (sin administrador: el dueño es quien la crea) con los permisos de verdad.
    fn test_dir() -> ExchangeDir {
        ExchangeDir::create_in(&std::env::temp_dir(), &own_sid(), false).unwrap()
    }

    /// Se crea con los permisos pedidos, sin herencia, y el usuario puede crear archivos pero no subcarpetas.
    #[test]
    fn la_carpeta_se_crea_con_sus_permisos() {
        let sid = own_sid();
        let d = test_dir();
        let s = sddl_of(&d.path);
        assert!(s.contains("D:P"), "{s}");
        assert!(s.contains(&format!("(A;;0x1200ab;;;{sid})")), "{s}");
        assert!(s.contains(&format!("(A;OIIO;0x1301bf;;;{sid})")), "{s}");
        assert!(s.contains("(ML;;NW;;;ME)"), "{s}");
        // Lo que crea el usuario dentro es suyo para modificar.
        std::fs::write(d.file("salida.txt"), b"OK\nhola").unwrap();
        let f = sddl_of(&d.file("salida.txt"));
        // (Modificar y no control total: ni cambiar sus permisos.)
        assert!(f.contains(&format!("0x1301bf;;;{sid})")) && !f.contains(&format!("FA;;;{sid})")), "{f}");
        assert!(s.contains("(A;OIIO;0x1301bf;;;OW)"), "{s}");
        assert!(f.contains("0x1301bf;;;OW)"), "{f}");
        if !crate::elevation::is_elevated() {
            // Ni subcarpetas ni uniones (el permiso de Administradores no cuenta sin elevar).
            assert!(std::fs::create_dir(d.path.join("sub")).is_err());
            let made = std::process::Command::new("cmd").args(["/C", "mklink", "/J"]).arg(d.file("union")).arg(std::env::temp_dir()).output().unwrap().status.success();
            assert!(!made, "el usuario no debe poder crear una unión dentro");
            // Y aunque el archivo sea suyo, no puede cambiarle los permisos (OW) ni darse más.
            let grant = std::process::Command::new("icacls").arg(d.file("salida.txt")).args(["/grant", "*S-1-1-0:F"]).output().unwrap().status.success();
            assert!(!grant, "el usuario no debe poder cambiar los permisos de lo que crea");
        }
        // Los permisos son los que se dan por buenos para borrar una huérfana.
        let h = win::open(&d.path, windows_sys::Win32::Storage::FileSystem::READ_CONTROL, 7, true).unwrap();
        assert!(win::dacl_is_locked(&h));
        drop(h);
        let path = d.path.clone();
        drop(d);
        assert!(!path.exists(), "la carpeta se borra al terminar");
    }

    /// Una carpeta con permisos heredados (como las de %TEMP%) no pasa por una de intercambio huérfana.
    #[test]
    fn una_carpeta_con_permisos_heredados_no_cuenta_como_huerfana() {
        let d = plain_test_dir();
        let h = win::open(&d.path, windows_sys::Win32::Storage::FileSystem::READ_CONTROL, 7, true).unwrap();
        assert!(!win::dacl_is_locked(&h));
        drop(h);
        // Y aunque fuera antigua, no se borra como huérfana (ni lo de dentro).
        std::fs::write(d.file("dentro.txt"), b"x").unwrap();
        assert!(!remove_dir(&d.path, &d.real, Some(std::time::Duration::ZERO)));
        assert!(d.file("dentro.txt").exists());
    }

    /// Mientras se vacía una carpeta, su handle está abierto sin compartir el borrado: nadie puede renombrarla.
    #[test]
    fn la_carpeta_abierta_para_borrar_no_se_puede_renombrar() {
        use windows_sys::Win32::Storage::FileSystem::{DELETE, FILE_READ_ATTRIBUTES, FILE_SHARE_READ, FILE_SHARE_WRITE, READ_CONTROL};
        let d = plain_test_dir();
        let h = win::open(&d.path, DELETE | READ_CONTROL | FILE_READ_ATTRIBUTES, FILE_SHARE_READ | FILE_SHARE_WRITE, true).unwrap();
        let other = d.path.with_extension("movida");
        assert!(std::fs::rename(&d.path, &other).is_err());
        // Lo de dentro sí se lista y se abre por su ruta.
        std::fs::write(d.file("dentro.txt"), b"x").unwrap();
        assert_eq!(std::fs::read_dir(&d.path).unwrap().count(), 1);
        drop(h);
    }

    /// Un archivo normal se lee y se borra.
    #[test]
    fn la_respuesta_normal_se_lee_y_se_borra() {
        let d = test_dir();
        std::fs::write(d.file("salida.txt"), b"OK\nhola").unwrap();
        assert_eq!(d.take("salida.txt").unwrap(), b"OK\nhola");
        assert!(!d.file("salida.txt").exists());
    }

    /// El script del usuario de verdad (como este usuario, sin elevar si la prueba no lo está): escribe su `.tmp`, lo
    /// renombra a la respuesta, y AdminOps la lee y la borra. No queda nada dentro.
    #[test]
    fn el_script_del_usuario_escribe_y_se_lee() {
        let d = test_dir();
        let out = d.file("salida.txt");
        let w = crate::shellopen::user_wrapper("'hola'", &out.to_string_lossy(), None);
        let _ = crate::ps::powershell_process(&w, crate::ps::Opts { timeout: Some(std::time::Duration::from_secs(60)), task: None });
        let bytes = d.take("salida.txt").unwrap();
        assert_eq!(crate::shellopen::parse_user_output(&String::from_utf8_lossy(&bytes)).unwrap(), "hola");
        assert_eq!(std::fs::read_dir(&d.path).unwrap().count(), 0, "no queda ni la respuesta ni el .tmp");
    }

    /// Una respuesta de más de 4 MB no se lee.
    #[test]
    fn la_respuesta_demasiado_grande_se_rechaza() {
        let d = plain_test_dir();
        std::fs::write(d.file("salida.txt"), vec![b'x'; MAX_OUTPUT as usize + 1]).unwrap();
        let e = d.take("salida.txt").unwrap_err();
        assert!(e.contains("grande"), "{e}");
        std::fs::write(d.file("justa.txt"), vec![b'x'; MAX_OUTPUT as usize]).unwrap();
        assert_eq!(d.take("justa.txt").unwrap().len(), MAX_OUTPUT as usize);
    }

    /// Una carpeta normal en %TEMP% (ahí sí se pueden crear uniones) tratada como de intercambio.
    fn plain_test_dir() -> ExchangeDir {
        let p = std::env::temp_dir().join(format!("adminops-prueba-intercambio-{}", random_guid().unwrap()));
        std::fs::create_dir(&p).unwrap();
        ExchangeDir::over_plain_dir(p)
    }

    /// Un archivo con dos vínculos (un vínculo duro a otro archivo) no se lee.
    #[test]
    fn la_respuesta_con_dos_vinculos_se_rechaza() {
        let d = plain_test_dir();
        let victim = std::env::temp_dir().join(format!("adminops-prueba-victima-{}.txt", random_guid().unwrap()));
        std::fs::write(&victim, b"secreto").unwrap();
        std::fs::hard_link(&victim, d.file("salida.txt")).unwrap();
        let e = d.take("salida.txt").unwrap_err();
        assert!(e.contains("vínculo"), "{e}");
        drop(d);
        // Al limpiar se borra el vínculo, no el archivo al que apuntaba.
        assert_eq!(std::fs::read(&victim).unwrap(), b"secreto");
        let _ = std::fs::remove_file(&victim);
    }

    /// Un enlace (una unión, que cualquiera puede crear) en lugar del archivo no se lee, y al limpiar se borra el enlace
    /// sin tocar lo de dentro.
    #[test]
    fn la_respuesta_que_es_un_enlace_se_rechaza() {
        let d = plain_test_dir();
        let target = std::env::temp_dir().join(format!("adminops-prueba-destino-{}", random_guid().unwrap()));
        std::fs::create_dir(&target).unwrap();
        std::fs::write(target.join("dentro.txt"), b"secreto").unwrap();
        let made = std::process::Command::new("cmd").args(["/C", "mklink", "/J"]).arg(d.file("salida.txt")).arg(&target).output().unwrap().status.success();
        assert!(made, "no se pudo crear la unión de prueba");
        assert!(d.take("salida.txt").is_err());
        // Un enlace simbólico a un archivo, si este equipo deja crearlo sin administrador (modo de desarrollador).
        if std::os::windows::fs::symlink_file(target.join("dentro.txt"), d.file("otra.txt")).is_ok() {
            let e = d.take("otra.txt").unwrap_err();
            assert!(e.contains("enlace"), "{e}");
        }
        let path = d.path.clone();
        drop(d);
        assert!(!path.exists(), "la carpeta se borra al terminar");
        assert_eq!(std::fs::read(target.join("dentro.txt")).unwrap(), b"secreto");
        let _ = std::fs::remove_dir_all(&target);
    }

    /// Con administrador, en ProgramData de verdad: dueño Administradores, datos que el usuario solo lee, y la limpieza
    /// de huérfanas deja las recientes. `cargo test --lib exchange -- --ignored` desde un terminal elevado.
    #[test]
    #[ignore]
    fn en_programdata_con_administrador() {
        assert!(crate::elevation::is_elevated(), "hace falta un terminal elevado");
        let d = ExchangeDir::create("S-1-5-21-1-2-3-1001").unwrap();
        assert!(d.path.starts_with(program_data().unwrap()));
        let s = sddl_of(&d.path);
        assert!(s.starts_with("O:BA") && s.contains("D:P"), "{s}");
        d.write_data("datos.json", "[\"a\",\"b\"]").unwrap();
        assert!(d.write_data("datos.json", "otro").is_err(), "no se pisa un archivo que ya está");
        let f = sddl_of(&d.file("datos.json"));
        assert!(f.starts_with("O:BA") && f.contains("(A;;FR;;;S-1-5-21-1-2-3-1001)"), "{f}");
        assert_eq!(d.take("datos.json").unwrap(), b"[\"a\",\"b\"]");
        // Reciente: la limpieza del arranque no la toca.
        std::fs::write(d.file("salida.txt"), b"x").unwrap();
        clean_orphans();
        assert!(d.path.exists());
        let path = d.path.clone();
        drop(d);
        assert!(!path.exists());
    }
}
