//! Usuario al que se aplican los ajustes de HKCU.
//!
//! Si el técnico eleva AdminOps con **otra** cuenta de administrador, el HKCU
//! del proceso es el de esa cuenta, no el del cliente. Detectamos al dueño de
//! `explorer.exe` (el usuario con la sesión abierta) y, si difiere, los accesos
//! a HKCU se redirigen a `HKEY_USERS\<SID>` de ese usuario.

use serde::Serialize;
use std::sync::OnceLock;
use sysinfo::{ProcessRefreshKind, ProcessesToUpdate, System, UpdateKind, Users};

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct TargetUser {
    pub name: String,
    pub sid: String,
    /// El usuario destino no es el que ejecuta AdminOps: HKCU se redirige.
    pub redirected: bool,
    /// El nombre de la cuenta con la que corre AdminOps (la cabecera lo enseña en modo técnico).
    pub own_name: String,
}

static TARGET: OnceLock<Option<TargetUser>> = OnceLock::new();

/// En el enlace del equipo (un proceso que dura días) quién tiene la sesión abierta cambia: se vuelve a mirar.
static LIVE: std::sync::Mutex<Option<(std::time::Instant, Option<&'static TargetUser>)>> = std::sync::Mutex::new(None);

pub fn get() -> Option<&'static TargetUser> {
    if !crate::link::service::active() {
        return TARGET.get_or_init(detect).as_ref();
    }
    let mut live = LIVE.lock().unwrap_or_else(|e| e.into_inner());
    if let Some((at, user)) = *live {
        if at.elapsed() < std::time::Duration::from_secs(30) {
            return user;
        }
    }
    let now = detect();
    let before = live.and_then(|(_, user)| user);
    // Solo se guarda uno nuevo cuando de verdad cambió la persona (pasa pocas veces al día).
    let user = match (now, before) {
        (Some(n), Some(b)) if n.sid == b.sid => Some(b),
        (Some(n), _) => Some(&*Box::leak(Box::new(n))),
        (None, _) => None,
    };
    *live = Some((std::time::Instant::now(), user));
    user
}

/// SID al que redirigir HKCU, o `None` si es el propio usuario del proceso.
pub fn hkcu_redirect() -> Option<&'static str> {
    get().filter(|t| t.redirected).map(|t| t.sid.as_str())
}

fn detect() -> Option<TargetUser> {
    let mut sys = System::new();
    sys.refresh_processes_specifics(
        ProcessesToUpdate::All,
        true,
        ProcessRefreshKind::nothing().with_user(UpdateKind::Always),
    );
    let front: Option<Option<u32>> = crate::link::service::active().then(crate::link::service::front_session);
    let me = sysinfo::get_current_pid().ok().and_then(|pid| sys.process(pid)).and_then(|p| p.user_id()).cloned();

    let explorers: Vec<_> = sys
        .processes()
        .values()
        .filter(|p| p.name().eq_ignore_ascii_case("explorer.exe"))
        // El enlace del equipo no tiene sesión propia: su usuario es el de la sesión que tiene a alguien delante,
        // no «el primero que salga» (con dos personas con sesión, cambiaría de una a otra).
        .filter(|p| front.is_none_or(|f| p.session_id().map(|s| s.as_u32()) == f))
        .filter_map(|p| p.user_id().cloned())
        .collect();
    // Sin nadie delante no hay usuario: lo que es «del usuario» se rechaza, en vez de aplicarse a la cuenta del sistema.
    if front.is_some() && explorers.is_empty() {
        return None;
    }

    // Si alguno de los explorer es nuestro, no hay nada que redirigir.
    let target = match &me {
        Some(me) if explorers.contains(me) => me.clone(),
        _ => explorers.into_iter().next().or(me.clone())?,
    };

    let users = Users::new_with_refreshed_list();
    let name = users.get_user_by_id(&target).map(|u| u.name().to_string()).unwrap_or_default();
    let own_name = me.as_ref().and_then(|m| users.get_user_by_id(m)).map(|u| u.name().to_string()).unwrap_or_default();
    Some(TargetUser {
        sid: target.to_string(),
        name,
        redirected: me.as_ref() != Some(&target),
        own_name,
    })
}

#[tauri::command]
pub fn get_target_user() -> Option<TargetUser> {
    get().cloned()
}

/// SID de la cuenta que ejecuta AdminOps (puede no ser el usuario destino).
pub fn own_sid() -> Option<&'static str> {
    static OWN: OnceLock<Option<String>> = OnceLock::new();
    OWN.get_or_init(|| {
        let mut sys = System::new();
        let pid = sysinfo::get_current_pid().ok()?;
        sys.refresh_processes_specifics(
            ProcessesToUpdate::Some(&[pid]),
            true,
            ProcessRefreshKind::nothing().with_user(UpdateKind::Always),
        );
        sys.process(pid)?.user_id().map(|u| u.to_string())
    })
    .as_deref()
}

/// «DOMINIO\usuario» del usuario con la sesión abierta (para filtrar sus procesos, p. ej. `taskkill /FI "USERNAME eq …"`).
pub fn account_name() -> Option<String> {
    get().and_then(|t| account_of_sid(&t.sid))
}

/// «DOMINIO\usuario» de un SID, o `None` si Windows no lo conoce.
#[cfg(windows)]
pub fn account_of_sid(sid: &str) -> Option<String> {
    use windows_sys::Win32::Foundation::LocalFree;
    use windows_sys::Win32::Security::Authorization::ConvertStringSidToSidW;
    use windows_sys::Win32::Security::{LookupAccountSidW, SID_NAME_USE};
    if sid.is_empty() {
        return None;
    }
    let wide: Vec<u16> = sid.encode_utf16().chain(Some(0)).collect();
    let mut psid = std::ptr::null_mut();
    // SAFETY: cadena terminada en cero; el SID que devuelve Windows se libera con LocalFree; los búferes viven
    // durante la llamada y se les pasa su tamaño.
    unsafe {
        if ConvertStringSidToSidW(wide.as_ptr(), &mut psid) == 0 {
            return None;
        }
        let mut name = [0u16; 256];
        let mut name_len = name.len() as u32;
        let mut domain = [0u16; 256];
        let mut domain_len = domain.len() as u32;
        let mut kind: SID_NAME_USE = 0;
        let ok = LookupAccountSidW(std::ptr::null(), psid, name.as_mut_ptr(), &mut name_len, domain.as_mut_ptr(), &mut domain_len, &mut kind);
        LocalFree(psid as _);
        if ok == 0 || name_len == 0 {
            return None;
        }
        let name = String::from_utf16_lossy(&name[..name_len as usize]);
        let domain = String::from_utf16_lossy(&domain[..domain_len as usize]);
        Some(if domain.is_empty() { name } else { format!("{domain}\\{name}") })
    }
}

#[cfg(not(windows))]
pub fn account_of_sid(_: &str) -> Option<String> {
    None
}

/// Carpetas del usuario destino (las del perfil del cliente aunque AdminOps
/// se haya elevado con otra cuenta).
pub struct UserDirs {
    pub profile: std::path::PathBuf,
    pub app_data: std::path::PathBuf,
    pub local_app_data: std::path::PathBuf,
    pub temp: std::path::PathBuf,
}

pub fn user_dirs() -> Option<UserDirs> {
    use std::path::PathBuf;
    let env = |k: &str| std::env::var_os(k).map(PathBuf::from);
    match hkcu_redirect() {
        Some(sid) => {
            let raw = crate::tweaks::registry::read_string(
                &format!(r"HKLM\SOFTWARE\Microsoft\Windows NT\CurrentVersion\ProfileList\{sid}"),
                "ProfileImagePath",
            )?;
            // Suele ser %SystemDrive%\Users\<nombre>.
            let drive = std::env::var("SystemDrive").unwrap_or_else(|_| "C:".into());
            let profile = PathBuf::from(raw.replace("%SystemDrive%", &drive));
            let local = profile.join(r"AppData\Local");
            Some(UserDirs { app_data: profile.join(r"AppData\Roaming"), temp: local.join("Temp"), local_app_data: local, profile })
        }
        None => Some(UserDirs {
            profile: env("USERPROFILE")?,
            app_data: env("APPDATA")?,
            local_app_data: env("LOCALAPPDATA")?,
            temp: std::env::temp_dir(),
        }),
    }
}

fn ps_quote(s: &str) -> String {
    crate::ps::ps_literal(s)
}

/// Variables que reciben todos los scripts del catálogo para actuar sobre el
/// usuario destino y no sobre la cuenta que elevó AdminOps:
/// `$UserSid`, `$UserHive` (ruta de registro), `$UserProfile`, `$UserAppData`,
/// `$UserLocalAppData` y `$UserTemp`.
pub fn script_prelude() -> String {
    let sid = get().map(|t| t.sid.as_str()).unwrap_or("");
    match hkcu_redirect() {
        Some(sid) => {
            let profile = crate::tweaks::registry::read_string(
                &format!(r"HKLM\SOFTWARE\Microsoft\Windows NT\CurrentVersion\ProfileList\{sid}"),
                "ProfileImagePath",
            )
            .unwrap_or_default();
            format!(
                "$UserSid = {sid}\n$UserHive = {hive}\n\
                 $UserProfile = [Environment]::ExpandEnvironmentVariables({profile})\n\
                 $UserAppData = Join-Path $UserProfile 'AppData\\Roaming'\n\
                 $UserLocalAppData = Join-Path $UserProfile 'AppData\\Local'\n\
                 $UserTemp = Join-Path $UserLocalAppData 'Temp'\n",
                sid = ps_quote(sid),
                hive = ps_quote(&format!(r"Registry::HKEY_USERS\{sid}")),
                profile = ps_quote(&profile),
            )
        }
        None => format!(
            "$UserSid = {}\n$UserHive = 'HKCU:'\n$UserProfile = $env:USERPROFILE\n\
             $UserAppData = $env:APPDATA\n$UserLocalAppData = $env:LOCALAPPDATA\n$UserTemp = $env:TEMP\n",
            ps_quote(sid)
        ),
    }
}
