//! Abrir enlaces y protocolos (msteams:, mailto:, tel:, https:, ms-settings:)
//! como el usuario normal aunque AdminOps se ejecute como administrador.
//!
//! Un programa elevado que abre Teams o el navegador los abriría también como
//! administrador (Teams ni siquiera arranca así). Pasarle el enlace a
//! `explorer.exe` tampoco sirve: con enlaces con parámetros («?users=…») no lo
//! entiende y abre Documentos. Lo correcto, según Microsoft, es pedírselo al
//! propio escritorio de Windows, que corre como el usuario: es exactamente lo
//! que pasa al hacer doble clic en un enlace.

mod exchange;

/// Al arrancar elevada: borra las carpetas de intercambio con el usuario de la sesión que quedaron de otras veces.
pub use exchange::clean_orphans as clean_orphan_exchange_dirs;

/// Abre `uri` con el programa asociado, sin permisos de administrador.
pub fn open(uri: &str) -> Result<(), String> {
    if !crate::elevation::is_elevated() {
        return shell_execute(uri);
    }
    let owned = uri.to_string();
    // COM en un hilo propio (apartamento de un solo hilo, como pide el Shell).
    let r = std::thread::spawn(move || via_desktop(&owned)).join().unwrap_or_else(|_| Err("fallo interno".into()));
    match r {
        Ok(()) => Ok(()),
        Err(e) => {
            log::warn!("Abrir sin elevar falló ({e}); se usa el Explorador.");
            std::process::Command::new("explorer.exe").arg(uri).spawn().map(|_| ()).map_err(|e| e.to_string())
        }
    }
}

/// Ejecuta un programa de Windows (`net.exe`…) sin ventana y como el usuario con
/// la sesión abierta. Lo que es de la sesión —las unidades de red— no lo ve el
/// Explorador si lo crea un programa elevado: por eso se le pide al escritorio.
/// No espera a que termine ni devuelve su salida.
pub fn run_as_user(program: &str, args: &str) -> Result<(), String> {
    let (program, args) = (program.to_string(), args.to_string());
    std::thread::spawn(move || via_desktop_run(&program, &args)).join().unwrap_or_else(|_| Err("fallo interno".into()))
}

/// ¿Lo que es de la sesión del usuario (unidades y conexiones de red, claves guardadas, su papelera) queda fuera de este
/// proceso? Sí si está elevado (otra sesión de inicio de Windows, aunque sea la misma cuenta) o corre con otra cuenta.
pub fn acts_as_other() -> bool {
    crate::elevation::is_elevated() || crate::target_user::hkcu_redirect().is_some()
}

/// Texto de quien no puede hacer algo como el usuario de la sesión.
pub const NOT_AS_USER: &str = "No se pudo hacer como el usuario de la sesión. Usa esta comprobación en modo usuario.";

/// Las directivas del equipo (AppLocker, WDAC) dejan PowerShell en modo de lenguaje restringido para el usuario.
pub const RESTRICTED: &str = "Las directivas de este equipo no dejan ejecutar esto como el usuario.";

/// En modo auditoría no se registra ninguna tarea ni se crea la carpeta de intercambio con el usuario.
pub const IN_AUDIT: &str = "En modo auditoría no se ejecuta nada como el usuario.";

/// Lo que se le pide al usuario no cabe en la línea de órdenes de la tarea.
const TOO_LONG: &str = "Lo que hay que hacer como el usuario de la sesión no cabe en una sola orden.";

/// Tope de la línea de órdenes de la tarea (Windows admite 32 767 caracteres; se deja margen para la ruta de PowerShell).
const MAX_ARGS: usize = 30_000;

/// Lo que escribe el script del usuario: `OK` o `ERR` en la primera línea y luego la salida o el error. `LANG`: PowerShell
/// está en modo de lenguaje restringido y no se ejecutó nada.
pub(crate) fn parse_user_output(text: &str) -> Result<String, String> {
    let text = text.trim_start_matches('\u{feff}');
    let (head, rest) = text.split_once('\n').unwrap_or((text, ""));
    match head.trim() {
        "OK" => Ok(rest.trim().to_string()),
        "ERR" => Err(rest.trim().to_string()),
        "LANG" => Err(RESTRICTED.into()),
        _ => Err("La respuesta del usuario de la sesión no se entiende.".into()),
    }
}

/// El script que corre como el usuario: ejecuta `script`, deja `OK`/`ERR` y la salida en `out` (UTF-8, primero en un
/// `.tmp` y luego se renombra: quien espera nunca lee un archivo a medias) y sale (lo que siga colgado, p. ej. una
/// carpeta de red que no contesta, no deja el proceso abierto). Si hay `data` (la ruta de un archivo de datos), su
/// contenido queda en `$datos` antes de ejecutar `script`.
///
/// Con PowerShell en modo de lenguaje restringido (AppLocker, WDAC) escribe `LANG` al momento y no ejecuta nada: así
/// quien espera no se queda los segundos de espera sin respuesta. Esa parte solo usa lo que ese modo permite.
pub(crate) fn user_wrapper(script: &str, out: &str, data: Option<&str>) -> String {
    format!(
        "$ProgressPreference = 'SilentlyContinue'\n$ErrorActionPreference = 'Stop'\n{out_var}{data_var}\
         if ($ExecutionContext.SessionState.LanguageMode -ne 'FullLanguage') {{\n\
           Set-Content -LiteralPath ($__out + '.tmp') -Value 'LANG' -Encoding UTF8\n\
           Move-Item -LiteralPath ($__out + '.tmp') -Destination $__out -Force\n\
           exit 0\n\
         }}\n\
         try {{\n\
           $datos = if ($__datos) {{ Get-Content -LiteralPath $__datos -Raw -Encoding UTF8 }} else {{ '' }}\n\
           $__r = (& {{\n{script}\n}}) | Out-String -Width 4096; $__t = \"OK`n\" + $__r\n\
         }} catch {{ $__t = \"ERR`n\" + $_.Exception.Message }}\n\
         Set-Content -LiteralPath ($__out + '.tmp') -Value $__t -Encoding UTF8 -NoNewline\n\
         Move-Item -LiteralPath ($__out + '.tmp') -Destination $__out -Force\n\
         [Environment]::Exit(0)\n",
        out_var = crate::ps::text_var("__out", out),
        data_var = crate::ps::text_var("__datos", data.unwrap_or("")),
    )
}

/// El script (elevado) que lanza `inner` como el usuario de la sesión con una tarea programada de un solo uso
/// (interactiva y sin privilegios: la sesión normal del usuario, con sus unidades de red y sus claves) y espera a que
/// deje su respuesta en `out` (hasta `wait_secs`). No la lee: la lee y la borra `run_as_user_inner` con las
/// comprobaciones de la carpeta de intercambio (ver `exchange`). La tarea se borra siempre; si no contestó a tiempo,
/// también se cierra su PowerShell (se busca por su línea de órdenes, que es única), para que no quede colgado.
///
/// El usuario se da por su SID, sin pasarlo a «DOMINIO\usuario»: así sirve también con cuentas de Azure AD y de
/// Microsoft, cuyo nombre no siempre se traduce.
///
/// Sin ventana: una tarea que lanza `powershell.exe` directamente abre una consola (con Windows Terminal como terminal
/// predeterminado, incluso una ventana de Terminal) que parpadea aunque lleve `-WindowStyle Hidden`, porque se oculta
/// cuando ya se ha dibujado. Por eso la tarea lanza `conhost.exe --headless`, que hace de consola sin crear ninguna
/// ventana y sin pasarle la consola a Terminal, y él arranca PowerShell. Existe desde Windows 10 1809 (compilación
/// 17763); antes (sin soporte de Microsoft) se lanza PowerShell como hasta ahora. Se prefiere a un lanzador `.vbs` con
/// `wscript.exe`: no deja ningún archivo en la carpeta temporal del usuario (que habría que crear, vigilar que no sea
/// un enlace y borrar) y no depende de Windows Script Host, que las oficinas endurecidas apagan y Microsoft está
/// retirando (VBScript).
///
/// El script va en la línea de órdenes de la tarea, que tiene un tope: si no cabe, error al momento. Los datos largos
/// (listas de rutas) no van aquí sino en `data`, un archivo aparte (ver `run_script_as_user_with_data`).
pub(crate) fn as_user_script(sid: &str, inner: &str, out: &str, data: Option<&str>, wait_secs: u64) -> Result<String, String> {
    use base64::Engine;
    let utf16: Vec<u8> = user_wrapper(inner, out, data).encode_utf16().flat_map(|u| u.to_le_bytes()).collect();
    let encoded = base64::engine::general_purpose::STANDARD.encode(utf16);
    let args = format!("-NoLogo -NoProfile -NonInteractive -ExecutionPolicy Bypass -WindowStyle Hidden -EncodedCommand {encoded}");
    if args.len() > MAX_ARGS {
        return Err(TOO_LONG.into());
    }
    Ok(format!(
        "{sid_var}{out_var}{args_var}{enc_var}\
         $conhost = Join-Path $env:SystemRoot 'System32\\conhost.exe'\n\
         $powershell = Join-Path $env:SystemRoot 'System32\\WindowsPowerShell\\v1.0\\powershell.exe'\n\
         if ([Environment]::OSVersion.Version.Build -ge 17763 -and (Test-Path -LiteralPath $conhost) -and (Test-Path -LiteralPath $powershell)) {{\n\
           $accion = New-ScheduledTaskAction -Execute $conhost -Argument ('--headless \"' + $powershell + '\" ' + $argumentos)\n\
         }} else {{\n\
           $accion = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument $argumentos\n\
         }}\n\
         $principal = New-ScheduledTaskPrincipal -UserId $sid -LogonType Interactive -RunLevel Limited\n\
         $una = 'AdminOps como el usuario ' + [guid]::NewGuid().ToString('N')\n\
         $ajustes = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit (New-TimeSpan -Minutes 10)\n\
         Register-ScheduledTask -TaskPath {path} -TaskName $una -Action $accion -Principal $principal -Settings $ajustes -Force | Out-Null\n\
         try {{\n\
           Start-ScheduledTask -TaskPath {path} -TaskName $una\n\
           $hasta = (Get-Date).AddSeconds({wait_secs})\n\
           while ((Get-Date) -lt $hasta -and -not (Test-Path -LiteralPath $out)) {{ Start-Sleep -Milliseconds 250 }}\n\
         }} finally {{\n\
           Stop-ScheduledTask -TaskPath {path} -TaskName $una -ErrorAction SilentlyContinue\n\
           if (-not (Test-Path -LiteralPath $out)) {{\n\
             try {{\n\
               Get-CimInstance Win32_Process -Filter \"Name='powershell.exe'\" -ErrorAction Stop |\n\
                 Where-Object {{ $_.CommandLine -and $_.CommandLine.Contains($cifrado) }} |\n\
                 ForEach-Object {{ Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }}\n\
             }} catch {{ }}\n\
           }}\n\
           Unregister-ScheduledTask -TaskPath {path} -TaskName $una -Confirm:$false -ErrorAction SilentlyContinue\n\
         }}\n\
         if (-not (Test-Path -LiteralPath $out)) {{ throw 'El usuario de la sesión no contestó a tiempo (¿tiene la sesión abierta?).' }}\n\
         'listo'\n",
        sid_var = crate::ps::text_var("sid", sid),
        out_var = crate::ps::text_var("out", out),
        args_var = crate::ps::text_var("argumentos", &args),
        enc_var = crate::ps::text_var("cifrado", &encoded),
        path = crate::ps::ps_literal(crate::onedrive::TASK_PATH),
    ))
}

/// Ejecuta un script de PowerShell **como el usuario con la sesión abierta** (sin elevar, en su sesión de Windows) y
/// espera a que termine: devuelve su salida, o su error. Para lo que es de esa sesión y un proceso elevado no ve bien:
/// `net use`, las claves guardadas (`cmdkey`), abrir una carpeta de red con sus credenciales, su papelera.
/// Pide administrador (registra una tarea programada para ese usuario). Si este proceso ya es el usuario de la sesión
/// sin elevar, el script corre aquí mismo. En modo auditoría, si haría falta la tarea, no se hace nada (`IN_AUDIT`).
pub fn run_script_as_user(script: &str, wait: std::time::Duration) -> Result<String, String> {
    run_as_user_inner(script, None, wait)
}

/// Como `run_script_as_user`, pero con datos (una lista JSON de rutas, p. ej.) que el script lee de `$datos`. Los datos
/// no van en la línea de órdenes de la tarea, que tiene un tope, sino en un archivo junto al de la respuesta (en la
/// carpeta de intercambio de esa llamada, ver `exchange`), que escribe AdminOps antes de lanzar nada y borra al terminar.
pub fn run_script_as_user_with_data(script: &str, data: &str, wait: std::time::Duration) -> Result<String, String> {
    run_as_user_inner(script, Some(data), wait)
}

fn run_as_user_inner(script: &str, data: Option<&str>, wait: std::time::Duration) -> Result<String, String> {
    if !acts_as_other() {
        let data_var = data.map(|d| crate::ps::text_var("datos", d)).unwrap_or_default();
        let wrapped = format!("$__r = (& {{\n{data_var}{script}\n}}) | Out-String -Width 4096\n$__r");
        return crate::ps::powershell_opts(&wrapped, crate::ps::Opts { timeout: Some(wait + std::time::Duration::from_secs(10)), task: None }).map(|s| s.trim().to_string());
    }
    if crate::audit::active() {
        return Err(IN_AUDIT.into());
    }
    if !crate::elevation::is_elevated() {
        return Err(NOT_AS_USER.into());
    }
    let sid = crate::target_user::get().map(|t| t.sid.clone()).filter(|s| !s.is_empty()).ok_or(NOT_AS_USER)?;
    // Una carpeta nueva para esta llamada en ProgramData, nunca la temporal del usuario (ver `exchange`). Se vacía y se
    // borra al salir de aquí, pase lo que pase.
    let ex = exchange::ExchangeDir::create(&sid).map_err(|e| {
        log::warn!("Como el usuario de la sesión: {e}");
        NOT_AS_USER.to_string()
    })?;
    const OUT: &str = "salida.txt";
    const DATA: &str = "datos.json";
    let out = ex.file(OUT);
    let data_path = data.map(|_| ex.file(DATA).display().to_string());
    let secs = wait.as_secs().max(5);
    // El tope de la línea de órdenes se mira antes de escribir nada.
    let outer = as_user_script(&sid, script, &out.display().to_string(), data_path.as_deref(), secs)?;
    if let Some(d) = data {
        if let Err(e) = write_data(&ex, DATA, d) {
            log::warn!("Como el usuario de la sesión: no se pudo preparar el archivo de datos: {e}");
            return Err(NOT_AS_USER.into());
        }
    }
    crate::ps::powershell_opts(&outer, crate::ps::Opts { timeout: Some(std::time::Duration::from_secs(secs + 30)), task: None }).map_err(|e| {
        log::warn!("Como el usuario de la sesión: {e}");
        NOT_AS_USER.to_string()
    })?;
    let bytes = take(&ex, OUT).map_err(|e| {
        log::warn!("Como el usuario de la sesión: {e}");
        NOT_AS_USER.to_string()
    })?;
    parse_user_output(&String::from_utf8_lossy(&bytes))
}

#[cfg(windows)]
fn write_data(ex: &exchange::ExchangeDir, name: &str, data: &str) -> Result<(), String> {
    ex.write_data(name, data)
}

#[cfg(windows)]
fn take(ex: &exchange::ExchangeDir, name: &str) -> Result<Vec<u8>, String> {
    ex.take(name)
}

#[cfg(not(windows))]
fn write_data(_: &exchange::ExchangeDir, _: &str, _: &str) -> Result<(), String> {
    Err("Solo en Windows.".into())
}

#[cfg(not(windows))]
fn take(_: &exchange::ExchangeDir, _: &str) -> Result<Vec<u8>, String> {
    Err("Solo en Windows.".into())
}

/// Como `run_as_user`, pero con la ventana visible: para abrir un programa con interfaz (AdminOps misma) como el
/// usuario de la sesión y sin elevar, aunque este proceso sea administrador.
pub fn run_as_user_visible(program: &str, args: &str) -> Result<(), String> {
    if !crate::elevation::is_elevated() {
        return run_with_args(program, args);
    }
    let (program, args) = (program.to_string(), args.to_string());
    std::thread::spawn(move || via_desktop_run_shown(&program, &args)).join().unwrap_or_else(|_| Err("fallo interno".into()))
}

/// ¿Hay un programa registrado para este protocolo (msteams:, ms-settings:…)?
///
/// Se comprueba antes de abrirlo: si no lo hay, Windows saca su propio aviso en
/// inglés («This file does not have an app associated with it») en vez de dejar
/// que AdminOps explique qué pasa.
///
/// No basta con que exista la clave del protocolo. En Windows 11 queda la clave
/// de la Asistencia rápida, con su valor `URL Protocol`, **sin ninguna subclave**
/// cuando la app de la Store no está: para Windows el protocolo «existe» pero no
/// hay nada que lo abra. Por eso se exige además el `shell\open\command`, que es
/// lo que de verdad lanza el programa.
pub fn protocol_registered(scheme: &str) -> bool {
    #[cfg(windows)]
    {
        let hkcr = winreg::RegKey::predef(winreg::enums::HKEY_CLASSES_ROOT);
        let Ok(key) = hkcr.open_subkey(scheme) else { return false };
        if key.get_raw_value("URL Protocol").is_err() {
            return false;
        }
        // Las apps de la Store usan `DelegateExecute` y dejan el valor por
        // defecto vacío, así que lo que se mira es que la clave exista.
        key.open_subkey(r"shell\open\command").is_ok()
    }
    #[cfg(not(windows))]
    {
        let _ = scheme;
        false
    }
}

/// Abre el instalador de AdminOps (actualizar, volver) sin pasarle la carpeta de WebView2 de esta AdminOps: si la
/// heredara, al cerrar el navegador interno de AdminOps antes de instalar se cerraría su propia ventana. La variable se
/// quita solo mientras Windows crea el proceso (lo copia en ese momento) y se vuelve a poner.
pub fn run_installer(program: &str, args: &str) -> Result<(), String> {
    let saved = std::env::var_os("WEBVIEW2_USER_DATA_FOLDER");
    let saved_args = std::env::var_os("WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS");
    std::env::remove_var("WEBVIEW2_USER_DATA_FOLDER");
    std::env::remove_var("WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS");
    let r = run_with_args(program, args);
    if let Some(v) = saved {
        std::env::set_var("WEBVIEW2_USER_DATA_FOLDER", v);
    }
    if let Some(v) = saved_args {
        std::env::set_var("WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS", v);
    }
    r
}

/// Abre un programa con argumentos. Si el programa pide administrador, Windows enseña su aviso (UAC).
pub fn run_with_args(program: &str, args: &str) -> Result<(), String> {
    #[cfg(windows)]
    {
        use windows_sys::Win32::UI::Shell::ShellExecuteW;
        use windows_sys::Win32::UI::WindowsAndMessaging::SW_SHOWNORMAL;
        let wide = |s: &str| s.encode_utf16().chain(Some(0)).collect::<Vec<u16>>();
        let (verb, file, params) = (wide("open"), wide(program), wide(args));
        // SAFETY: cadenas terminadas en cero, vivas durante la llamada.
        let r = unsafe { ShellExecuteW(std::ptr::null_mut(), verb.as_ptr(), file.as_ptr(), params.as_ptr(), std::ptr::null(), SW_SHOWNORMAL) };
        if r as isize > 32 {
            Ok(())
        } else {
            Err(format!("No se pudo abrir el instalador (código {}).", r as isize))
        }
    }
    #[cfg(not(windows))]
    {
        let _ = (program, args);
        Err("Solo en Windows.".into())
    }
}

#[cfg(windows)]
fn shell_execute(uri: &str) -> Result<(), String> {
    use windows_sys::Win32::UI::Shell::ShellExecuteW;
    use windows_sys::Win32::UI::WindowsAndMessaging::SW_SHOWNORMAL;
    let wide = |s: &str| s.encode_utf16().chain(Some(0)).collect::<Vec<u16>>();
    let (verb, file) = (wide("open"), wide(uri));
    let r = unsafe { ShellExecuteW(std::ptr::null_mut(), verb.as_ptr(), file.as_ptr(), std::ptr::null(), std::ptr::null(), SW_SHOWNORMAL) };
    // Mayor que 32: éxito (documentado así por Windows).
    if r as isize > 32 {
        Ok(())
    } else {
        Err(format!("Windows no tiene ningún programa para abrir esto (código {}).", r as isize))
    }
}

/// El Shell del escritorio de Windows (corre como el usuario, sin elevar).
#[cfg(windows)]
fn desktop_shell() -> Result<windows::Win32::UI::Shell::IShellDispatch2, String> {
    use windows::core::Interface;
    use windows::Win32::System::Com::{CoCreateInstance, IDispatch, IServiceProvider, CLSCTX_LOCAL_SERVER};
    use windows::Win32::System::Variant::VARIANT;
    use windows::Win32::UI::Shell::{
        IShellBrowser, IShellFolderViewDual, IShellView, IShellWindows, SID_STopLevelBrowser, ShellWindows, SVGIO_BACKGROUND, SWC_DESKTOP, SWFO_NEEDDISPATCH,
    };
    let e = |what: &'static str| move |err: windows::core::Error| format!("{what}: {err}");
    unsafe {
        let windows: IShellWindows = CoCreateInstance(&ShellWindows, None, CLSCTX_LOCAL_SERVER).map_err(e("ShellWindows"))?;
        let desktop_loc = VARIANT::from(0i32); // CSIDL_DESKTOP
        let empty = VARIANT::default();
        let mut hwnd = 0i32;
        let disp = windows.FindWindowSW(&desktop_loc, &empty, SWC_DESKTOP, &mut hwnd, SWFO_NEEDDISPATCH).map_err(e("escritorio"))?;
        let provider: IServiceProvider = disp.cast().map_err(e("servicios"))?;
        let browser: IShellBrowser = provider.QueryService(&SID_STopLevelBrowser).map_err(e("navegador del escritorio"))?;
        let view: IShellView = browser.QueryActiveShellView().map_err(e("vista"))?;
        // Primero como IDispatch y luego la interfaz concreta (así lo expone el Shell).
        let view_disp: IDispatch = view.GetItemObject(SVGIO_BACKGROUND).map_err(e("vista de carpeta"))?;
        let folder_view: IShellFolderViewDual = view_disp.cast().map_err(e("vista de carpeta (dual)"))?;
        folder_view.Application().map_err(e("Shell"))?.cast().map_err(e("Shell2"))
    }
}

/// Con COM iniciado en este hilo (apartamento de un solo hilo, como pide el Shell).
#[cfg(windows)]
fn with_com<T>(f: impl FnOnce() -> Result<T, String>) -> Result<T, String> {
    use windows::Win32::System::Com::{CoInitializeEx, CoUninitialize, COINIT_APARTMENTTHREADED};
    unsafe {
        let init = CoInitializeEx(None, COINIT_APARTMENTTHREADED);
        let r = f();
        if init.is_ok() {
            CoUninitialize();
        }
        r
    }
}

#[cfg(windows)]
fn via_desktop(uri: &str) -> Result<(), String> {
    use windows::core::BSTR;
    use windows::Win32::System::Variant::VARIANT;
    use windows::Win32::UI::WindowsAndMessaging::SW_SHOWNORMAL;
    with_com(|| {
        let shell = desktop_shell()?;
        unsafe {
            shell
                .ShellExecute(&BSTR::from(uri), &VARIANT::default(), &VARIANT::default(), &VARIANT::from(BSTR::from("open")), &VARIANT::from(SW_SHOWNORMAL.0))
                .map_err(|e| format!("abrir: {e}"))
        }
    })
}

#[cfg(windows)]
fn via_desktop_run(program: &str, args: &str) -> Result<(), String> {
    use windows::core::BSTR;
    use windows::Win32::System::Variant::VARIANT;
    use windows::Win32::UI::WindowsAndMessaging::SW_HIDE;
    with_com(|| {
        let shell = desktop_shell()?;
        unsafe {
            shell
                .ShellExecute(&BSTR::from(program), &VARIANT::from(BSTR::from(args)), &VARIANT::default(), &VARIANT::from(BSTR::from("open")), &VARIANT::from(SW_HIDE.0))
                .map_err(|e| format!("ejecutar: {e}"))
        }
    })
}

#[cfg(windows)]
fn via_desktop_run_shown(program: &str, args: &str) -> Result<(), String> {
    use windows::core::BSTR;
    use windows::Win32::System::Variant::VARIANT;
    use windows::Win32::UI::WindowsAndMessaging::SW_SHOWNORMAL;
    with_com(|| {
        let shell = desktop_shell()?;
        unsafe {
            shell
                .ShellExecute(&BSTR::from(program), &VARIANT::from(BSTR::from(args)), &VARIANT::default(), &VARIANT::from(BSTR::from("open")), &VARIANT::from(SW_SHOWNORMAL.0))
                .map_err(|e| format!("abrir: {e}"))
        }
    })
}

#[cfg(not(windows))]
fn via_desktop_run_shown(_: &str, _: &str) -> Result<(), String> {
    Err("Solo disponible en Windows.".into())
}

#[cfg(not(windows))]
fn via_desktop_run(_: &str, _: &str) -> Result<(), String> {
    Err("Solo disponible en Windows.".into())
}

#[cfg(not(windows))]
fn shell_execute(_: &str) -> Result<(), String> {
    Err("Solo disponible en Windows.".into())
}

#[cfg(not(windows))]
fn via_desktop(_: &str) -> Result<(), String> {
    Err("Solo disponible en Windows.".into())
}

#[cfg(test)]
mod tests {
    /// Se llega al escritorio de Windows (sin abrir nada): `cargo test desktop_shell -- --ignored`
    #[test]
    #[ignore]
    fn desktop_shell_reachable() {
        super::with_com(super::desktop_shell).unwrap();
    }

    /// La tarea como el usuario lanza PowerShell a través de una consola sin ventana (y el script es válido).
    #[test]
    fn como_el_usuario_sin_ventana_de_consola() {
        let s = super::as_user_script("S-1-5-21-1-2-3-1001", "'hola'", r"C:\x\salida.txt", None, 30).unwrap();
        assert_eq!(crate::ps::parse_errors(&s), "");
        assert!(s.contains(r"'System32\conhost.exe'") && s.contains("'--headless \"'"), "{s}");
        assert!(s.contains("-WindowStyle Hidden"));
        // El usuario va por su SID, sin traducirlo a un nombre.
        assert!(s.contains("-UserId $sid") && !s.contains("Translate"), "{s}");
        // Con archivo de datos, también es válido.
        let d = super::as_user_script("S-1-5-21-1-2-3-1001", "$datos", r"C:\x\salida.txt", Some(r"C:\x\datos.json"), 30).unwrap();
        assert_eq!(crate::ps::parse_errors(&d), "");
    }

    /// El envoltorio del usuario es válido con y sin datos, y no usa nada que el modo restringido no deje antes de mirarlo.
    #[test]
    fn el_envoltorio_del_usuario_es_valido() {
        for data in [None, Some(r"C:\x\datos.json")] {
            let w = super::user_wrapper("'hola'", r"C:\x\salida.txt", data);
            assert_eq!(crate::ps::parse_errors(&w), "");
            let check = w.find("LanguageMode").expect("mira el modo de lenguaje");
            assert!(!w[..check].contains("[IO.") && !w.contains("Add-Type"), "{w}");
        }
    }

    /// Un script que no cabe en la línea de órdenes de la tarea falla al momento.
    #[test]
    fn un_script_demasiado_largo_falla_al_momento() {
        let big = format!("'{}'", "x".repeat(20_000));
        assert_eq!(super::as_user_script("S-1-5-21-1-2-3-1001", &big, r"C:\x\salida.txt", None, 30).unwrap_err(), super::TOO_LONG);
    }

    #[test]
    fn la_respuesta_del_modo_restringido_se_reconoce() {
        assert_eq!(super::parse_user_output("\u{feff}LANG\r\n").unwrap_err(), super::RESTRICTED);
        assert_eq!(super::parse_user_output("OK\nhola\n").unwrap(), "hola");
        assert_eq!(super::parse_user_output("ERR\nmal").unwrap_err(), "mal");
    }

    /// Un protocolo sin programa que lo abra no cuenta como registrado.
    /// `https` siempre lo está; `adminops-inventado` nunca.
    #[test]
    fn protocol_needs_a_real_handler() {
        assert!(super::protocol_registered("https"), "https debería tener programa asociado");
        assert!(!super::protocol_registered("adminops-protocolo-inventado"));
    }
}
