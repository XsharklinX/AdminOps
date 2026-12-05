//! Lo último que se capturó o grabó, para la barra (M4): clic derecho en «Captura» o «Grabar» enseña las últimas seis
//! en miniatura. Se arrastran directamente a un correo, a Teams o a un ticket (con el arrastre del Explorador, que es
//! el que entienden todos los programas) y «Copiar» deja la imagen (o el vídeo) en el portapapeles.
//!
//! Capturas: la carpeta «Capturas de pantalla» de Windows (donde las guarda la Herramienta Recortes, que es lo que abre
//! el botón Captura). Grabaciones: las de «Grabar el fallo» (faultrec), exportadas con su nombre al arrastrarlas.

use serde::Serialize;
use std::path::{Path, PathBuf};

/// Cuántas se enseñan.
const RECENT: usize = 6;
/// Ancho de las miniaturas (píxeles).
const THUMB_W: u32 = 168;
/// Una imagen más grande que esto no se abre para la miniatura (se enseña sin ella).
const MAX_IMAGE_BYTES: u64 = 25 * 1024 * 1024;

#[derive(Serialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Recent {
    /// `rec:<id>` para una grabación; la ruta del archivo para una captura.
    pub id: String,
    pub name: String,
    /// Segundos desde 1970.
    pub at: u64,
    /// JPEG pequeño como data URL; vacía si no se pudo hacer.
    pub thumb: Option<String>,
}

/// La carpeta «Capturas de pantalla» del usuario según Windows (puede estar redirigida o en OneDrive).
fn screenshots_dir() -> Option<PathBuf> {
    #[cfg(windows)]
    {
        use windows::Win32::System::Com::CoTaskMemFree;
        use windows::Win32::UI::Shell::{FOLDERID_Screenshots, SHGetKnownFolderPath, KF_FLAG_DEFAULT};
        // SAFETY: la cadena la reserva Windows y se libera con CoTaskMemFree tras copiarla.
        let known = unsafe {
            SHGetKnownFolderPath(&FOLDERID_Screenshots, KF_FLAG_DEFAULT, None).ok().and_then(|p| {
                let s = p.to_string().ok();
                CoTaskMemFree(Some(p.0 as *const std::ffi::c_void));
                s.map(PathBuf::from)
            })
        };
        known.filter(|p| p.is_dir()).or_else(|| std::env::var_os("USERPROFILE").map(|u| PathBuf::from(u).join(r"Pictures\Screenshots")).filter(|p| p.is_dir()))
    }
    #[cfg(not(windows))]
    None
}

fn is_image(p: &Path) -> bool {
    p.extension().is_some_and(|e| matches!(e.to_string_lossy().to_ascii_lowercase().as_str(), "png" | "jpg" | "jpeg" | "gif" | "bmp" | "webp"))
}

fn secs(t: std::time::SystemTime) -> u64 {
    t.duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0)
}

/// Las últimas capturas o grabaciones (`kind`: «clip» o «rec»), de la más nueva a la más vieja.
#[tauri::command(async)]
pub fn bar_recent(app: tauri::AppHandle, kind: String) -> Result<Vec<Recent>, String> {
    match kind.as_str() {
        "rec" => Ok(crate::faultrec::recent(&app, RECENT)
            .into_iter()
            .map(|(id, at, name)| Recent { thumb: crate::faultrec::faultrec_thumb(app.clone(), id.clone()).ok(), id: format!("rec:{id}"), name, at })
            .collect()),
        "clip" => {
            let Some(dir) = screenshots_dir() else { return Ok(Vec::new()) };
            let mut files: Vec<(PathBuf, u64, u64)> = std::fs::read_dir(&dir)
                .map_err(|e| format!("No se pudo leer la carpeta de capturas: {e}"))?
                .flatten()
                .filter_map(|e| {
                    let p = e.path();
                    let m = e.metadata().ok()?;
                    (m.is_file() && is_image(&p)).then(|| (p, m.modified().map(secs).unwrap_or(0), m.len()))
                })
                .collect();
            files.sort_by_key(|f| std::cmp::Reverse(f.1));
            Ok(files
                .into_iter()
                .take(RECENT)
                .map(|(p, at, len)| Recent {
                    name: p.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default(),
                    thumb: (len <= MAX_IMAGE_BYTES).then(|| thumb(&p).ok()).flatten(),
                    id: p.to_string_lossy().into_owned(),
                    at,
                })
                .collect())
        }
        _ => Err("Tipo desconocido.".into()),
    }
}

/// La ruta de lo que se arrastra o se copia. Una captura tiene que estar en la carpeta de capturas (no cualquier
/// archivo del equipo); una grabación se exporta con su nombre.
fn resolve(app: &tauri::AppHandle, id: &str) -> Result<PathBuf, String> {
    if let Some(rec) = id.strip_prefix("rec:") {
        return crate::faultrec::export_copy(app, rec);
    }
    let p = PathBuf::from(id);
    let dir = screenshots_dir().ok_or("No se encontró la carpeta de capturas.")?;
    let inside = p.parent().is_some_and(|d| d == dir.as_path()) && p.is_file() && is_image(&p);
    if !inside {
        return Err("Esa captura ya no está.".into());
    }
    Ok(p)
}

/// Arrastrar una captura o grabación a otro programa: el mismo arrastre que el del Explorador (el archivo), lanzado
/// desde la ventana de la barra mientras el botón del ratón sigue pulsado.
#[tauri::command(async)]
pub fn bar_drag_out(app: tauri::AppHandle, id: String) -> Result<(), String> {
    let path = resolve(&app, &id)?;
    // El arrastre (OLE) tiene que ir en el hilo de las ventanas, que es el que tiene el ratón. Se espera a que acabe
    // (este hilo no es el de las ventanas) para decir a la barra si falló.
    let (tx, rx) = std::sync::mpsc::channel();
    app.run_on_main_thread(move || {
        let _ = tx.send(drag_file(&path));
    })
    .map_err(|e| e.to_string())?;
    rx.recv().unwrap_or_else(|_| Err("No se pudo arrastrar.".into()))
}

/// ¿Sigue pulsado el botón izquierdo? (Preparar una grabación larga tarda: si ya se soltó, el arrastre no empieza.)
/// GetAsyncKeyState mira los botones físicos: con los botones cambiados (zurdos), el principal es el derecho.
#[cfg(windows)]
fn main_button_down() -> bool {
    use windows_sys::Win32::UI::Input::KeyboardAndMouse::{GetAsyncKeyState, VK_LBUTTON, VK_RBUTTON};
    use windows_sys::Win32::UI::WindowsAndMessaging::{GetSystemMetrics, SM_SWAPBUTTON};
    // SAFETY: llamadas sin punteros.
    unsafe {
        let vk = if GetSystemMetrics(SM_SWAPBUTTON) != 0 { VK_RBUTTON } else { VK_LBUTTON };
        GetAsyncKeyState(i32::from(vk)) < 0
    }
}

#[cfg(windows)]
fn drag_file(path: &Path) -> Result<(), String> {
    use windows::core::{HSTRING, Interface};
    use windows::Win32::System::Com::IDataObject;
    use windows::Win32::System::Ole::{IDropSource, DROPEFFECT_COPY, DROPEFFECT_LINK};
    use windows::Win32::UI::Shell::{ILCreateFromPathW, ILFree, SHCreateShellItemArrayFromIDLists, SHDoDragDrop, BHID_DataObject};
    if !main_button_down() {
        return Err("Se soltó antes de que estuviera listo: vuelve a arrastrarla manteniendo pulsado.".into());
    }
    // SAFETY: el PIDL lo crea Windows y se libera al terminar; las interfaces COM se sueltan solas al salir.
    unsafe {
        let pidl = ILCreateFromPathW(&HSTRING::from(path.as_os_str()));
        if pidl.is_null() {
            return Err("Windows no encontró el archivo.".into());
        }
        let r = (|| {
            let items = SHCreateShellItemArrayFromIDLists(&[pidl as *const _]).map_err(|e| e.message())?;
            let data: IDataObject = items.BindToHandler(None, &BHID_DataObject).map_err(|e| e.message())?;
            // Sin origen propio: el Shell pone el suyo (cursor, imagen del archivo arrastrado).
            SHDoDragDrop(None, &data.cast::<IDataObject>().map_err(|e| e.message())?, None::<&IDropSource>, DROPEFFECT_COPY | DROPEFFECT_LINK).map(|_| ()).map_err(|e| e.message())
        })();
        ILFree(Some(pidl as *const _));
        r
    }
}

#[cfg(not(windows))]
fn drag_file(_: &Path) -> Result<(), String> {
    Err("Solo en Windows.".into())
}

/// «Copiar»: una captura queda como imagen (se pega en un chat, un correo o Word); una grabación, como archivo.
#[tauri::command(async)]
pub fn bar_copy_recent(app: tauri::AppHandle, id: String) -> Result<String, String> {
    let path = resolve(&app, &id)?;
    if id.starts_with("rec:") {
        crate::rocketbar::copy_file_to_clipboard(&path)?;
        return Ok("Vídeo copiado: pégalo con Ctrl+V".into());
    }
    copy_image(&path)?;
    Ok("Captura copiada: pégala con Ctrl+V".into())
}

/// Lee una imagen con el decodificador de Windows (WIC): sus píxeles BGRA de arriba abajo, con su ancho y alto.
#[cfg(windows)]
fn decode(path: &Path) -> Result<(windows::Graphics::Imaging::SoftwareBitmap, u32, u32), String> {
    use windows::Graphics::Imaging::{BitmapAlphaMode, BitmapDecoder, BitmapPixelFormat};
    use windows::Storage::Streams::{DataWriter, InMemoryRandomAccessStream};
    let fail = |e: windows::core::Error| format!("No se pudo abrir la imagen: {}", e.message());
    let bytes = std::fs::read(path).map_err(|e| format!("No se pudo leer la imagen: {e}"))?;
    let stream = InMemoryRandomAccessStream::new().map_err(fail)?;
    let writer = DataWriter::CreateDataWriter(&stream).map_err(fail)?;
    writer.WriteBytes(&bytes).map_err(fail)?;
    writer.StoreAsync().map_err(fail)?.get().map_err(fail)?;
    writer.FlushAsync().map_err(fail)?.get().map_err(fail)?;
    writer.DetachStream().map_err(fail)?;
    stream.Seek(0).map_err(fail)?;
    let decoder = BitmapDecoder::CreateAsync(&stream).map_err(fail)?.get().map_err(fail)?;
    let (w, h) = (decoder.PixelWidth().map_err(fail)?, decoder.PixelHeight().map_err(fail)?);
    if w == 0 || h == 0 || u64::from(w) * u64::from(h) > 60_000_000 {
        return Err("La imagen es demasiado grande.".into());
    }
    let bmp = decoder.GetSoftwareBitmapConvertedAsync(BitmapPixelFormat::Bgra8, BitmapAlphaMode::Ignore).map_err(fail)?.get().map_err(fail)?;
    Ok((bmp, w, h))
}

/// Miniatura JPEG (THUMB_W de ancho) de una imagen, como data URL.
#[cfg(windows)]
fn thumb(path: &Path) -> Result<String, String> {
    use base64::Engine;
    use windows::Graphics::Imaging::{BitmapEncoder, BitmapInterpolationMode};
    use windows::Storage::Streams::{DataReader, InMemoryRandomAccessStream};
    let fail = |e: windows::core::Error| format!("No se pudo hacer la miniatura: {}", e.message());
    let (bmp, w, h) = decode(path)?;
    let tw = THUMB_W.min(w);
    let th = ((u64::from(h) * u64::from(tw)) / u64::from(w)).max(1) as u32;
    let out = InMemoryRandomAccessStream::new().map_err(fail)?;
    let enc = BitmapEncoder::CreateAsync(BitmapEncoder::JpegEncoderId().map_err(fail)?, &out).map_err(fail)?.get().map_err(fail)?;
    enc.SetSoftwareBitmap(&bmp).map_err(fail)?;
    let t = enc.BitmapTransform().map_err(fail)?;
    t.SetScaledWidth(tw).map_err(fail)?;
    t.SetScaledHeight(th).map_err(fail)?;
    t.SetInterpolationMode(BitmapInterpolationMode::Fant).map_err(fail)?;
    enc.FlushAsync().map_err(fail)?.get().map_err(fail)?;
    let size = out.Size().map_err(fail)? as u32;
    let reader = DataReader::CreateDataReader(&out.GetInputStreamAt(0).map_err(fail)?).map_err(fail)?;
    reader.LoadAsync(size).map_err(fail)?.get().map_err(fail)?;
    let mut bytes = vec![0u8; size as usize];
    reader.ReadBytes(&mut bytes).map_err(fail)?;
    Ok(format!("data:image/jpeg;base64,{}", base64::engine::general_purpose::STANDARD.encode(bytes)))
}

#[cfg(not(windows))]
fn thumb(_: &Path) -> Result<String, String> {
    Err("Solo en Windows.".into())
}

/// La imagen al portapapeles como mapa de bits (CF_DIB): la entienden todos los programas que pegan imágenes.
#[cfg(windows)]
fn copy_image(path: &Path) -> Result<(), String> {
    use windows::Storage::Streams::{Buffer, DataReader};
    use windows_sys::Win32::Foundation::{GlobalFree, HANDLE};
    use windows_sys::Win32::Graphics::Gdi::{BITMAPINFOHEADER, BI_RGB};
    use windows_sys::Win32::System::DataExchange::{CloseClipboard, EmptyClipboard, OpenClipboard, SetClipboardData};
    use windows_sys::Win32::System::Memory::{GlobalAlloc, GlobalLock, GlobalUnlock, GMEM_MOVEABLE};
    const CF_DIB: u32 = 8;
    let fail = |e: windows::core::Error| format!("No se pudo copiar la imagen: {}", e.message());
    let (bmp, w, h) = decode(path)?;
    let size = (w as usize) * (h as usize) * 4;
    let buffer = Buffer::Create(size as u32).map_err(fail)?;
    buffer.SetLength(size as u32).map_err(fail)?;
    bmp.CopyToBuffer(&buffer).map_err(fail)?;
    let mut pixels = vec![0u8; size];
    DataReader::FromBuffer(&buffer).map_err(fail)?.ReadBytes(&mut pixels).map_err(fail)?;
    let head = BITMAPINFOHEADER {
        biSize: std::mem::size_of::<BITMAPINFOHEADER>() as u32,
        biWidth: w as i32,
        // Negativo: las filas van de arriba abajo, como salen del decodificador.
        biHeight: -(h as i32),
        biPlanes: 1,
        biBitCount: 32,
        biCompression: BI_RGB,
        biSizeImage: size as u32,
        biXPelsPerMeter: 0,
        biYPelsPerMeter: 0,
        biClrUsed: 0,
        biClrImportant: 0,
    };
    let hs = std::mem::size_of::<BITMAPINFOHEADER>();
    // SAFETY: memoria global propia del tamaño exacto; si SetClipboardData la acepta, pasa a ser del sistema.
    unsafe {
        let mem = GlobalAlloc(GMEM_MOVEABLE, hs + size);
        if mem.is_null() {
            return Err("Sin memoria para copiar la imagen.".into());
        }
        let p = GlobalLock(mem) as *mut u8;
        if p.is_null() {
            GlobalFree(mem);
            return Err("Sin memoria para copiar la imagen.".into());
        }
        std::ptr::copy_nonoverlapping((&head as *const BITMAPINFOHEADER).cast::<u8>(), p, hs);
        std::ptr::copy_nonoverlapping(pixels.as_ptr(), p.add(hs), size);
        GlobalUnlock(mem);
        if OpenClipboard(std::ptr::null_mut()) == 0 {
            GlobalFree(mem);
            return Err("El portapapeles está ocupado por otro programa: inténtalo otra vez.".into());
        }
        EmptyClipboard();
        let ok = !SetClipboardData(CF_DIB, mem as HANDLE).is_null();
        CloseClipboard();
        if !ok {
            GlobalFree(mem);
            return Err("No se pudo dejar la imagen en el portapapeles.".into());
        }
    }
    Ok(())
}

#[cfg(not(windows))]
fn copy_image(_: &Path) -> Result<(), String> {
    Err("Solo en Windows.".into())
}
