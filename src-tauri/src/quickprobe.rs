//! Ctrl+K con una IP o una ruta de red (\\servidor\carpeta): lo rápido que se puede hacer desde ahí mismo,
//! sin ir a Red. Un ping, si un puerto responde (el 9100 de la impresión directa) y abrir la carpeta compartida
//! en el Explorador. Solo mira: no cambia nada del equipo.

use serde::Serialize;
use std::net::{Ipv4Addr, SocketAddr, TcpStream, ToSocketAddrs};
use std::time::Duration;

#[derive(Serialize, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct QuickPing {
    /// La IPv4 a la que se hizo el ping.
    pub ip: String,
    /// Milisegundos de la respuesta; `None` si no respondió.
    pub ms: Option<u32>,
}

/// El equipo de una IP, un nombre o una ruta \\servidor\carpeta.
pub fn host_of(input: &str) -> Result<String, String> {
    let t = input.trim();
    if t.starts_with(r"\\") {
        return crate::sharecheck::parse_target(t).map(|(host, _)| host);
    }
    if crate::office::valid_host(t) {
        return Ok(t.to_string());
    }
    Err("Escribe una IP, un nombre de equipo o una ruta como \\\\servidor\\carpeta.".into())
}

fn ipv4_of(host: &str) -> Result<Ipv4Addr, String> {
    if let Ok(ip) = host.parse::<Ipv4Addr>() {
        return Ok(ip);
    }
    (host, 0)
        .to_socket_addrs()
        .map_err(|_| format!("Windows no encuentra «{host}»: revisa el nombre o prueba con su IP."))?
        .find_map(|a| match a.ip() {
            std::net::IpAddr::V4(v) => Some(v),
            _ => None,
        })
        .ok_or_else(|| format!("«{host}» no tiene dirección IPv4."))
}

/// Un ping (1,5 s como mucho) a una IP, un equipo o el servidor de una ruta de red.
#[tauri::command(async)]
pub fn quick_ping(target: String) -> Result<QuickPing, String> {
    let ip = ipv4_of(&host_of(&target)?)?;
    let (status, _, ms) = crate::network::tools::echo(ip, 64, 1500);
    Ok(QuickPing { ip: ip.to_string(), ms: (status == 0).then_some(ms) })
}

/// ¿Responde ese puerto? (1,5 s como mucho). Para la impresión directa de una impresora (9100).
#[tauri::command(async)]
pub fn quick_port(target: String, port: u16) -> Result<bool, String> {
    let ip = ipv4_of(&host_of(&target)?)?;
    Ok(TcpStream::connect_timeout(&SocketAddr::from((ip, port)), Duration::from_millis(1500)).is_ok())
}

/// `\\servidor` o `\\servidor\carpeta`: siempre se abren como carpeta, sin mirar el disco.
fn is_share_root(path: &str) -> bool {
    path.trim_start_matches('\\').trim_end_matches('\\').split('\\').filter(|s| !s.is_empty()).count() <= 2
}

/// Abre en el Explorador la carpeta compartida (\\servidor\carpeta) o lo que comparte un equipo (\\servidor).
/// Solo carpetas: si la ruta es de un archivo (\\pc\docs\factura.pdf.lnk), se enseña seleccionado en su carpeta y
/// nunca se ejecuta. Asíncrono: mirar si es carpeta en un servidor caído tarda.
#[tauri::command(async)]
pub fn open_share(target: String) -> Result<(), String> {
    let t = target.trim();
    let path = if t.starts_with(r"\\") { crate::sharecheck::parse_target(t)?.1 } else { format!(r"\\{}", host_of(t)?) };
    if path.contains('"') {
        return Err("Esa ruta no es válida.".into());
    }
    let windows = std::env::var("SystemRoot").unwrap_or_else(|_| r"C:\Windows".into());
    let mut cmd = std::process::Command::new(format!(r"{windows}\explorer.exe"));
    if is_share_root(&path) || std::path::Path::new(&path).is_dir() {
        cmd.arg(&path);
    } else {
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            cmd.raw_arg(format!("/select,\"{path}\""));
        }
        #[cfg(not(windows))]
        cmd.arg(format!("/select,{path}"));
    }
    cmd.spawn().map(|_| ()).map_err(|e| format!("No se pudo abrir {path}: {e}"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn host_from_ip_name_or_share() {
        assert_eq!(host_of("192.168.1.50").unwrap(), "192.168.1.50");
        assert_eq!(host_of(r"\\servidor\conta").unwrap(), "servidor");
        assert_eq!(host_of(r"\\192.168.1.10\escaneos\").unwrap(), "192.168.1.10");
        assert!(host_of("hola mundo").is_err());
        assert!(host_of(r"\\").is_err());
    }

    #[test]
    fn only_server_and_share_open_without_looking() {
        assert!(is_share_root(r"\\servidor"));
        assert!(is_share_root(r"\\servidor\conta\"));
        assert!(!is_share_root(r"\\pc\docs\factura.pdf.lnk"));
    }

    #[test]
    fn local_ping_answers() {
        let p = quick_ping("127.0.0.1".into()).unwrap();
        assert_eq!(p.ip, "127.0.0.1");
        assert!(p.ms.is_some());
    }
}
