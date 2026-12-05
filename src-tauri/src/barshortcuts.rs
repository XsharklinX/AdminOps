//! Los accesos propios de la barra (M5): un programa, un acceso directo, una carpeta, un archivo o una web como botón
//! de la barra, con su icono. Se añaden soltándolos sobre el lápiz (o escribiendo la dirección de una web en
//! «Personalizar»). Los de cada técnico van en sus preferencias (uipref «barShortcuts»); los de la barra de los
//! usuarios del equipo los pone el técnico y viven en ProgramData, junto a su lista de herramientas.

use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};

/// Como mucho, en una barra.
pub const MAX: usize = 8;
/// Tamaño del icono (píxeles) y lo más que puede ocupar guardado.
const ICON_PX: i32 = 32;
const MAX_ICON: usize = 24_000;

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct BarShortcut {
    pub name: String,
    /// La ruta (programa, acceso directo, carpeta, archivo) o la dirección web.
    pub target: String,
    /// «app», «folder», «file» o «web».
    pub kind: String,
    /// PNG como data URL; sin él, la barra pone un icono genérico.
    #[serde(default)]
    pub icon: Option<String>,
}

fn is_web(t: &str) -> bool {
    let l = t.trim().to_ascii_lowercase();
    (l.starts_with("https://") || l.starts_with("http://")) && !t.chars().any(|c| c.is_whitespace() || c == '"' || c.is_control())
}

/// ¿Se puede guardar y abrir? (Lo comprueban también los que vienen de las preferencias o de ProgramData.)
pub fn valid(s: &BarShortcut) -> bool {
    let name_ok = !s.name.trim().is_empty() && s.name.chars().count() <= 80;
    let icon_ok = s.icon.as_ref().is_none_or(|i| i.starts_with("data:image/png;base64,") && i.len() <= MAX_ICON);
    let target_ok = s.target.len() <= 2000
        && !s.target.contains('\0')
        && match s.kind.as_str() {
            "web" => is_web(&s.target),
            "app" | "folder" | "file" => Path::new(&s.target).is_absolute(),
            _ => false,
        };
    name_ok && icon_ok && target_ok
}

/// El nombre que se enseña, como mucho de 60 letras (los títulos de las webs suelen ser larguísimos).
fn short_name(n: &str) -> String {
    let n = n.trim();
    if n.chars().count() <= 60 {
        n.to_string()
    } else {
        format!("{}…", n.chars().take(59).collect::<String>().trim_end())
    }
}

/// Un acceso a partir de algo soltado sobre el lápiz.
#[tauri::command(async)]
pub fn bar_shortcut_from_path(path: String) -> Result<BarShortcut, String> {
    let p = PathBuf::from(&path);
    if path.is_empty() || path.len() > 2000 || !p.is_absolute() {
        return Err("Ruta no válida.".into());
    }
    let meta = std::fs::metadata(&p).map_err(|_| "Eso ya no está.".to_string())?;
    let stem = p.file_stem().or_else(|| p.file_name()).map(|n| n.to_string_lossy().into_owned()).unwrap_or_else(|| path.clone());
    let ext = p.extension().map(|e| e.to_string_lossy().to_ascii_lowercase()).unwrap_or_default();
    // Un acceso a Internet (.url, lo que deja el navegador al arrastrar una web al Escritorio): su dirección.
    if meta.is_file() && ext == "url" {
        let text = std::fs::read_to_string(&p).map_err(|e| format!("No se pudo leer el acceso: {e}"))?;
        let url = text.lines().find_map(|l| l.trim().strip_prefix("URL=")).map(str::trim).filter(|u| is_web(u)).ok_or("Ese acceso no lleva una dirección web.")?;
        let s = BarShortcut { name: short_name(&stem), target: url.into(), kind: "web".into(), icon: icon_of(&p) };
        return if valid(&s) { Ok(s) } else { Err("Eso no se puede poner en la barra.".into()) };
    }
    let kind = if meta.is_dir() {
        "folder"
    } else if matches!(ext.as_str(), "exe" | "lnk" | "appref-ms" | "bat" | "cmd" | "msc") {
        "app"
    } else {
        "file"
    };
    // Una carpeta raíz (D:\) no tiene nombre de archivo: se usa la ruta.
    // La carpeta personal entera tiene por nombre el del usuario: no se enseña.
    let home = std::env::var_os("USERPROFILE").map(PathBuf::from);
    let name = if home.as_deref().is_some_and(|h| h.as_os_str().eq_ignore_ascii_case(p.as_os_str())) {
        "Carpeta personal".to_string()
    } else if meta.is_dir() && p.file_name().is_none() {
        path.clone()
    } else {
        stem
    };
    let s = BarShortcut { name: short_name(&name), target: path, kind: kind.into(), icon: icon_of(&p) };
    if !valid(&s) {
        return Err("Eso no se puede poner en la barra.".into());
    }
    Ok(s)
}

/// Un acceso a una web escrita en «Personalizar»: nombre, el del sitio (sin «www.»).
#[tauri::command]
pub fn bar_shortcut_from_url(url: String) -> Result<BarShortcut, String> {
    let url = url.trim().to_string();
    let url = if url.contains("://") { url } else { format!("https://{url}") };
    if !is_web(&url) {
        return Err("Escribe una dirección web (por ejemplo, intranet.empresa.com).".into());
    }
    let host = url.split("://").nth(1).unwrap_or("").split(['/', '?', '#', ':']).next().unwrap_or("").trim_start_matches("www.").to_string();
    if host.is_empty() {
        return Err("Escribe una dirección web (por ejemplo, intranet.empresa.com).".into());
    }
    let s = BarShortcut { name: short_name(&host), target: url, kind: "web".into(), icon: None };
    if !valid(&s) {
        return Err("Esa dirección es demasiado larga para la barra.".into());
    }
    Ok(s)
}

/// Abre un acceso de la barra (como el usuario de la sesión, sin elevar).
#[tauri::command(async)]
pub fn bar_open_shortcut(shortcut: BarShortcut) -> Result<(), String> {
    if !valid(&shortcut) {
        return Err("Ese acceso no es válido.".into());
    }
    if shortcut.kind != "web" && !Path::new(&shortcut.target).exists() {
        return Err(format!("«{}» ya no está donde estaba: quítalo de la barra (clic derecho) y vuelve a ponerlo.", shortcut.name));
    }
    crate::shellopen::open(&shortcut.target)
}

fn user_file() -> Option<PathBuf> {
    std::env::var_os("ProgramData").map(|p| PathBuf::from(p).join("AdminOps").join("barra-usuarios-accesos.json"))
}

/// Los accesos que el técnico puso en la barra de los usuarios de este equipo (vacío si ninguno).
pub fn user_shortcuts() -> Vec<BarShortcut> {
    user_file()
        .and_then(|f| std::fs::read(f).ok())
        .and_then(|b| serde_json::from_slice::<Vec<BarShortcut>>(&b).ok())
        .map(|v| v.into_iter().filter(valid).take(MAX).collect())
        .unwrap_or_default()
}

/// Ajustes → «La barra de los usuarios»: sus accesos (los del técnico). `None` o vacía los quita. Modo técnico.
#[tauri::command(async)]
pub fn bar_set_user_shortcuts(list: Option<Vec<BarShortcut>>) -> Result<(), String> {
    if !crate::elevation::is_elevated() {
        return Err("Hace falta modo técnico (administrador) para esto.".into());
    }
    let f = user_file().ok_or("No se encuentra la carpeta de datos de programas (ProgramData).")?;
    match list {
        Some(l) if !l.is_empty() => {
            if l.len() > MAX || !l.iter().all(valid) {
                return Err("Lista de accesos no válida.".into());
            }
            crate::paths::write_json(&f, &l).map_err(|e| format!("No se pudieron guardar los accesos: {e}"))
        }
        _ => match std::fs::remove_file(&f) {
            Err(e) if e.kind() != std::io::ErrorKind::NotFound => Err(e.to_string()),
            _ => Ok(()),
        },
    }
}

#[tauri::command(async)]
pub fn bar_user_shortcuts() -> Vec<BarShortcut> {
    user_shortcuts()
}

/// El icono que pone el Explorador a esa ruta (32 px), como PNG en data URL. Los comandos corren en hilos sin COM:
/// se inicia aquí (si el hilo ya lo tenía, se queda como estaba).
#[cfg(windows)]
fn icon_of(path: &Path) -> Option<String> {
    use windows::Win32::System::Com::{CoInitializeEx, CoUninitialize, COINIT_MULTITHREADED};
    // SAFETY: se inicia y se cierra en este hilo; lo que crea `icon_png` se suelta al salir de ella, antes de cerrarlo.
    unsafe {
        let com = CoInitializeEx(None, COINIT_MULTITHREADED);
        let r = icon_png(path);
        if com.is_ok() {
            CoUninitialize();
        }
        r
    }
}

#[cfg(windows)]
fn icon_png(path: &Path) -> Option<String> {
    use base64::Engine;
    use windows::core::HSTRING;
    use windows::Graphics::Imaging::{BitmapAlphaMode, BitmapEncoder, BitmapPixelFormat};
    use windows::Storage::Streams::{DataReader, InMemoryRandomAccessStream};
    use windows::Win32::Foundation::SIZE;
    use windows::Win32::Graphics::Gdi::{CreateCompatibleDC, DeleteDC, DeleteObject, GetDIBits, BITMAPINFO, BITMAPINFOHEADER, BI_RGB, DIB_RGB_COLORS, HGDIOBJ};
    use windows::Win32::UI::Shell::{IShellItemImageFactory, SHCreateItemFromParsingName, SIIGBF_BIGGERSIZEOK, SIIGBF_ICONONLY};
    // SAFETY: interfaces COM que se sueltan solas; el mapa de bits y el DC se liberan al terminar.
    let bgra = unsafe {
        let factory: IShellItemImageFactory = SHCreateItemFromParsingName(&HSTRING::from(path.as_os_str()), None).ok()?;
        let hbm = factory.GetImage(SIZE { cx: ICON_PX, cy: ICON_PX }, SIIGBF_ICONONLY | SIIGBF_BIGGERSIZEOK).ok()?;
        let dc = CreateCompatibleDC(None);
        let mut info = BITMAPINFO {
            bmiHeader: BITMAPINFOHEADER {
                biSize: std::mem::size_of::<BITMAPINFOHEADER>() as u32,
                biWidth: ICON_PX,
                biHeight: -ICON_PX,
                biPlanes: 1,
                biBitCount: 32,
                biCompression: BI_RGB.0,
                ..Default::default()
            },
            ..Default::default()
        };
        let mut px = vec![0u8; (ICON_PX * ICON_PX * 4) as usize];
        let rows = GetDIBits(dc, hbm, 0, ICON_PX as u32, Some(px.as_mut_ptr().cast()), &mut info, DIB_RGB_COLORS);
        let _ = DeleteDC(dc);
        let _ = DeleteObject(HGDIOBJ(hbm.0));
        if rows == 0 {
            return None;
        }
        px
    };
    let out = InMemoryRandomAccessStream::new().ok()?;
    let enc = BitmapEncoder::CreateAsync(BitmapEncoder::PngEncoderId().ok()?, &out).ok()?.get().ok()?;
    enc.SetPixelData(BitmapPixelFormat::Bgra8, BitmapAlphaMode::Premultiplied, ICON_PX as u32, ICON_PX as u32, 96.0, 96.0, &bgra).ok()?;
    enc.FlushAsync().ok()?.get().ok()?;
    let size = out.Size().ok()? as u32;
    let reader = DataReader::CreateDataReader(&out.GetInputStreamAt(0).ok()?).ok()?;
    reader.LoadAsync(size).ok()?.get().ok()?;
    let mut bytes = vec![0u8; size as usize];
    reader.ReadBytes(&mut bytes).ok()?;
    let url = format!("data:image/png;base64,{}", base64::engine::general_purpose::STANDARD.encode(bytes));
    (url.len() <= MAX_ICON).then_some(url)
}

#[cfg(not(windows))]
fn icon_of(_: &Path) -> Option<String> {
    None
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn webs_y_rutas() {
        let web = |t: &str| BarShortcut { name: "x".into(), target: t.into(), kind: "web".into(), icon: None };
        assert!(valid(&web("https://intranet.empresa.com/a?b=1")));
        assert!(!valid(&web("javascript:alert(1)")));
        assert!(!valid(&web("https://a b")));
        assert!(!valid(&web("file:///C:/Windows")));
        let app = BarShortcut { name: "Contabilidad".into(), target: r"C:\Programas\conta.exe".into(), kind: "app".into(), icon: None };
        assert!(valid(&app));
        assert!(!valid(&BarShortcut { target: r"conta.exe".into(), ..app.clone() }));
        assert!(!valid(&BarShortcut { kind: "otro".into(), ..app.clone() }));
        assert!(!valid(&BarShortcut { icon: Some("data:text/html,x".into()), ..app }));
    }

    /// Con el Explorador de verdad: el icono del Bloc de notas y el acceso de una carpeta.
    #[test]
    #[ignore]
    #[cfg(windows)]
    fn icono_de_verdad() {
        let s = bar_shortcut_from_path(r"C:\Windows\System32\notepad.exe".into()).unwrap();
        assert_eq!((s.name.as_str(), s.kind.as_str()), ("notepad", "app"));
        let icon = s.icon.expect("sin icono");
        assert!(icon.starts_with("data:image/png;base64,") && icon.len() > 200, "{}", icon.len());
        // Para mirarlo: ADMINOPS_ICONO=<ruta.png>.
        if let Some(out) = std::env::var_os("ADMINOPS_ICONO") {
            use base64::Engine;
            let png = base64::engine::general_purpose::STANDARD.decode(&icon["data:image/png;base64,".len()..]).unwrap();
            std::fs::write(out, png).unwrap();
        }
        let d = bar_shortcut_from_path(r"C:\Windows".into()).unwrap();
        assert_eq!((d.name.as_str(), d.kind.as_str()), ("Windows", "folder"));
        assert!(d.icon.is_some());
    }

    #[test]
    fn web_escrita_a_mano() {
        let s = bar_shortcut_from_url("www.intranet.es/portal".into()).unwrap();
        assert_eq!((s.name.as_str(), s.target.as_str(), s.kind.as_str()), ("intranet.es", "https://www.intranet.es/portal", "web"));
        assert!(bar_shortcut_from_url("hola que tal".into()).is_err());
    }
}
