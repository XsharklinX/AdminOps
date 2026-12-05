import { AppWindow, BadgeCheck, BellOff, Bluetooth, Camera, Cloud, Compass, FileSearch, FolderX, Gauge, Globe, Keyboard, Link2Off, Mail, MailWarning, Monitor, Printer, RefreshCcwDot, Usb, UserX, Volume2, Wifi, type LucideIcon } from "lucide-react";
import type { Symptom } from "./api";

// Síntomas de «Solucionar problemas» (también en la búsqueda global).
export const SYMPTOMS: { id: Symptom; title: string; hint: string; icon: LucideIcon; keywords: string }[] = [
  { id: "internet", title: "No hay Internet", hint: "No cargan las webs, «sin Internet», cortes", icon: Globe, keywords: "red conexion internet navegar dns router proxy" },
  { id: "wifi", title: "La Wi-Fi no funciona", hint: "No aparece, no conecta o se corta", icon: Wifi, keywords: "wifi wireless inalambrica tarjeta" },
  { id: "audio", title: "No se oye o no me oyen", hint: "Sin sonido, micrófono en Teams, cascos", icon: Volume2, keywords: "audio sonido altavoces auriculares cascos microfono volumen teams llamada no me oyen" },
  { id: "camera", title: "No me ven", hint: "La cámara en Teams: negra, no aparece, otra cámara", icon: Camera, keywords: "camara webcam video no me ven teams zoom imagen negra" },
  { id: "bluetooth", title: "Bluetooth", hint: "No aparece, no empareja o no conecta", icon: Bluetooth, keywords: "bluetooth auriculares raton teclado emparejar" },
  { id: "display", title: "Pantalla o monitor", hint: "Monitor sin imagen, parpadeos, resolución", icon: Monitor, keywords: "pantalla monitor grafica video hdmi resolucion negra" },
  { id: "printer", title: "No imprime", hint: "Cola atascada, sin conexión, predeterminada", icon: Printer, keywords: "impresora imprimir cola spooler" },
  { id: "slow", title: "Va lento", hint: "Tarda en abrir, se congela, arranca lento", icon: Gauge, keywords: "lento lentitud rendimiento memoria cpu disco congelado" },
  { id: "winupdate", title: "Windows Update falla", hint: "Qué actualización falla y por qué, con el arreglo en orden", icon: RefreshCcwDot, keywords: "actualizaciones windows update error parches kb dism sfc cbs 0x800f081f 0x80073712" },
  { id: "outlook", title: "Outlook y Office", hint: "Lento, pide la contraseña, archivo de datos lleno, complementos", icon: Mail, keywords: "outlook office correo ost pst complementos lento contraseña perfil reparar licencia" },
  { id: "onedrive", title: "OneDrive o Teams no sincronizan", hint: "Archivos que no suben, conflictos, Teams en blanco", icon: Cloud, keywords: "onedrive sincronizar subir nube teams cache conflicto ruta larga sharepoint" },
  { id: "profile", title: "Perfil temporal", hint: "«Iniciaste sesión con un perfil temporal», escritorio vacío", icon: UserX, keywords: "perfil temporal usuario escritorio vacio bak profilelist sesion" },
  { id: "browser", title: "Navegador raro o lento", hint: "Buscador cambiado, extensiones, «Administrado por tu organización»", icon: Compass, keywords: "navegador chrome edge firefox secuestrado buscador extensiones administrado organizacion lento cache" },
  { id: "license", title: "Licencias de Windows y Office", hint: "Tipo de licencia, clave de la placa, activación", icon: BadgeCheck, keywords: "licencia activacion windows office oem retail kms clave placa bios" },
  { id: "usb", title: "USB que se desconecta", hint: "Ratón, teclado o lector que se va y vuelve", icon: Usb, keywords: "usb desconecta raton teclado receptor ahorro energia puerto" },
  { id: "keyboard", title: "El teclado no escribe", hint: "Hay que mantener las teclas, Mayús pegada, clic que se queda", icon: Keyboard, keywords: "teclado no escribe teclas filtro especiales mantener mayus pegada raton numerico clicklock accesibilidad" },
  { id: "explorer", title: "El Explorador se congela", hint: "Tarda 30 s en abrir, «No responde» al abrir carpetas", icon: FolderX, keywords: "explorador congela no responde lento abrir carpetas acceso rapido recientes servidor red" },
  { id: "alerts", title: "No me salen los avisos", hint: "Teams u Outlook no avisan, No molestar puesto", icon: BellOff, keywords: "avisos notificaciones no molestar concentracion teams outlook reunion no suena" },
  { id: "search", title: "La búsqueda no encuentra nada", hint: "El archivo está, pero Inicio o el Explorador no lo encuentran", icon: FileSearch, keywords: "busqueda buscar indice indizacion no encuentra archivos inicio explorador" },
  { id: "winapps", title: "Calculadora, Fotos o Recortes no abren", hint: "Apps de Windows que se cierran solas o no aparecen", icon: AppWindow, keywords: "calculadora fotos recortes paint bloc notas camara apps windows no abre se cierra store" },
  { id: "shortcuts", title: "Accesos directos que no abren", hint: "Cambió el servidor o la letra de la unidad", icon: Link2Off, keywords: "accesos directos rotos no abren servidor letra unidad escritorio cambiar ruta lnk" },
  { id: "mail", title: "Correo que no sale o no llega", hint: "Spam, rechazos: MX, SPF, DKIM, DMARC y listas negras", icon: MailWarning, keywords: "correo spam rechazado dominio mx spf dkim dmarc smtp lista negra" },
];
