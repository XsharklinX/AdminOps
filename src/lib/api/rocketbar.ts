// La barra de herramientas del cohete (rocketbar.rs).
import { invoke } from "./core";

/** Todas, en su orden. Las de después de «app» son opcionales: apagadas de fábrica, se encienden en «Personalizar». */
export const BAR_TOOLS = ["rec", "clip", "speed", "note", "mon", "fix", "card", "help", "teams", "mail", "app", "contacts", "printer", "screens", "wifi", "keyboard", "folders", "lock", "restart", "cmd"] as const;
export type BarTool = (typeof BAR_TOOLS)[number];
/** La barra de fábrica (con administrador), por grupos: capturar, el equipo, hablar y AdminOps. */
export const DEFAULT_TOOLS: BarTool[] = ["rec", "clip", "note", "speed", "mon", "fix", "card", "help", "teams", "mail", "app"];
/** La barra de los usuarios sin administrador (en sus PC solo está el cohete): lo que usan ellos. */
export const USER_TOOLS: BarTool[] = ["rec", "clip", "note", "speed", "help", "mail", "teams"];

/** Ctrl+Alt+T: saca o esconde la barra. */
/** El nombre de cada herramienta de la barra (el aviso del botón, Personalizar y Ajustes). */
export const TOOL_LABEL: Record<BarTool, string> = {
  rec: "Grabar pantalla",
  clip: "Captura de pantalla",
  note: "Notas",
  mon: "Mini monitor",
  fix: "Arreglos rápidos",
  teams: "Teams",
  mail: "Correo",
  app: "Abrir AdminOps",
  speed: "Velocidad de internet",
  card: "Datos del equipo",
  help: "Asistencia rápida",
  contacts: "Contactos",
  printer: "La impresora",
  screens: "Pantallas: duplicar o extender",
  wifi: "Wi-Fi y Bluetooth",
  keyboard: "El teclado, en español",
  folders: "Mis carpetas",
  lock: "Bloquear el equipo",
  restart: "Reiniciar sin miedo",
  cmd: "CMD",
};

export const BAR_EVENT = "rocket://bar";
/** Ctrl+Alt+Mayús+1…9: la herramienta de ese puesto (0 a 8). */
export const BAR_TOOL_EVENT = "rocket://tool";

/** Qué barra le toca a quien la abre: administrador del equipo (completa) o usuario (la elegida por el técnico). */
export interface BarProfile {
  admin: boolean;
  userTools: string[] | null;
}

/** Si Windows aceptó un atajo de la barra («bar» o «1»…«9»). `ok: false`: lo tiene otro programa. */
export interface HotkeyStatus {
  id: string;
  combo: string;
  ok: boolean;
}

/** Una captura o grabación reciente (M4). */
export interface BarRecent {
  /** `rec:<id>` para una grabación; la ruta para una captura. */
  id: string;
  name: string;
  /** Segundos desde 1970. */
  at: number;
  thumb: string | null;
}

/** Un acceso propio de la barra (M5): un programa, una carpeta, un archivo o una web, con su icono. */
export interface BarShortcut {
  name: string;
  target: string;
  kind: "app" | "folder" | "file" | "web";
  icon?: string | null;
}
/** Como mucho, en una barra (lo mismo que `barshortcuts::MAX`). */
export const MAX_SHORTCUTS = 8;

export function isShortcutList(v: unknown): v is BarShortcut[] {
  return (
    Array.isArray(v) &&
    v.every((s) => !!s && typeof s === "object" && typeof (s as BarShortcut).name === "string" && typeof (s as BarShortcut).target === "string" && ["app", "folder", "file", "web"].includes((s as BarShortcut).kind))
  );
}

/** Un documento de la cola de una impresora. */
export interface PrintJob {
  id: number;
  document: string;
  user: string;
  status: string;
  /** Es de quien tiene abierto AdminOps: se cancela sin administrador. */
  mine: boolean;
}

export interface PrintJobs {
  jobs: PrintJob[];
  /** AdminOps tiene el administrador: puede cancelar también lo de otros usuarios. */
  elevated: boolean;
}

/** El estado de energía común de los vigilantes (energy.rs). */
export interface Energy {
  battery: boolean;
  /** Pantalla apagada o sesión bloqueada. */
  resting: boolean;
  /** Por cuánto multiplicar un intervalo (1, o 3 con batería). */
  factor: number;
}

export const energyState = () => invoke<Energy>("energy_state");

export const barApi = {
  /** Cómo quedó cada atajo; espera a que termine un cambio recién guardado. */
  hotkeyStatus: () => invoke<HotkeyStatus[]>("bar_hotkey_status"),
  /** Suelta (true) o vuelve a registrar (false) los atajos de la barra mientras Ajustes captura uno nuevo. */
  hotkeysSuspend: (on: boolean) => invoke<void>("bar_hotkeys_suspend", { on }),
  /** La cola de esa impresora. */
  printJobs: (name: string) => invoke<PrintJobs>("bar_print_jobs", { name }),
  cancelPrintJob: (name: string, id: number) => invoke<void>("bar_cancel_print_job", { name, id }),
  profile: () => invoke<BarProfile>("bar_profile"),
  /** Impresora predeterminada, antivirus (y si está al día) y última actualización de Windows. */
  ticketExtras: () => invoke<{ printer: string; antivirus: string; lastUpdate: string }>("bar_ticket_extras"),
  /** Avisos en los iconos: la impresora predeterminada con problemas y si no hay internet. */
  alerts: () => invoke<{ printer: string | null; offline: boolean }>("bar_alerts"),
  /** Un archivo soltado sobre una herramienta (correo, Teams, impresora, notas): lo que se le dice al usuario. */
  drop: (tool: "mail" | "teams" | "printer" | "note", path: string) => invoke<string>("bar_drop", { tool, path }),
  /** Las últimas capturas («clip») o grabaciones («rec»), con miniatura. */
  recent: (kind: "clip" | "rec") => invoke<BarRecent[]>("bar_recent", { kind }),
  /** Arrastrarla a otro programa (con el botón del ratón aún pulsado): el arrastre del Explorador. */
  dragOut: (id: string) => invoke<void>("bar_drag_out", { id }),
  /** «Copiar»: la captura como imagen; la grabación como archivo. Devuelve lo que se le dice al usuario. */
  copyRecent: (id: string) => invoke<string>("bar_copy_recent", { id }),
  /** M5: un acceso a partir de algo soltado sobre el lápiz, o de una web escrita en «Personalizar». */
  shortcutFromPath: (path: string) => invoke<BarShortcut>("bar_shortcut_from_path", { path }),
  shortcutFromUrl: (url: string) => invoke<BarShortcut>("bar_shortcut_from_url", { url }),
  openShortcut: (shortcut: BarShortcut) => invoke<void>("bar_open_shortcut", { shortcut }),
  /** Los accesos que el técnico puso en la barra de los usuarios de este equipo. */
  userShortcuts: () => invoke<BarShortcut[]>("bar_user_shortcuts"),
  /** Ajustes: los accesos de la barra de los usuarios (null o vacía los quita). Modo técnico. */
  setUserShortcuts: (list: BarShortcut[] | null) => invoke<void>("bar_set_user_shortcuts", { list }),
  /** Ajustes → la barra de los usuarios de este equipo; null vuelve a la de fábrica. */
  setUserTools: (tools: string[] | null) => invoke<void>("bar_set_user_tools", { tools }),
  /** Los arreglos rápidos activos (los del menú del reloj): [id, nombre]. */
  fixes: () => invoke<[string, string][]>("bar_fixes"),
  openComm: (kind: "teams" | "mail" | "outlook") => invoke<void>("bar_open_comm", { kind }),
  /** Asistencia rápida de Windows. */
  quickAssist: () => invoke<string>("bar_quick_assist"),
  /** «Wi-Fi «Oficina» · señal 68 %» o «Cable». */
  network: () => invoke<string>("bar_network"),
  /** Guarda la grabación en el Escritorio del usuario; devuelve el nombre del archivo. */
  saveDesktop: (id: string) => invoke<string>("bar_save_desktop", { id }),
  /** La herramienta de recortes; si no está, Win+Mayús+S. */
  screenClip: () => invoke<void>("bar_screen_clip"),
  /** Lo de Win+P. */
  displayMode: (mode: "clone" | "extend" | "internal" | "external") => invoke<void>("bar_display_mode", { mode }),
  /** La Wi-Fi y el Bluetooth (null: no hay o no se pudo leer) y la red conectada. */
  wireless: () => invoke<BarWireless>("bar_wireless"),
  setRadio: (kind: "wifi" | "bluetooth", on: boolean) => invoke<boolean>("bar_set_radio", { kind, on }),
  wifiReconnect: () => invoke<string>("bar_wifi_reconnect"),
  /** «desktop», «downloads», «documents» o la ruta completa de una carpeta elegida. */
  openFolder: (which: string) => invoke<void>("bar_open_folder", { which }),
  lock: () => invoke<void>("bar_lock"),
  console: (kind: "cmd" | "cmd-admin" | "powershell") => invoke<void>("bar_console", { kind }),
  /** «now», «tonight», «cancel» o «» para leer si hay un reinicio programado. */
  restart: (when: "now" | "tonight" | "cancel" | "") => invoke<{ tonight: number | null }>("bar_restart", { when }),
};

export interface BarWireless {
  wifi: boolean | null;
  bluetooth: boolean | null;
  line: string;
}
