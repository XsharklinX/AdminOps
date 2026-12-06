// El cohete de «Optimizar ya» (rocket.rs y rocketplus.rs).
import { invoke } from "./core";

export type RocketMode = "desktop" | "app" | "off";

export interface Freed {
  name: string;
  bytes: number;
}

export interface RocketBoost {
  ramFreed: number;
  ramUsedBefore: number;
  ramUsedAfter: number;
  ramTotal: number;
  trimmed: number;
  standby: boolean;
  tempFreed: number;
  tempFiles: number;
  tempSkipped: number;
  dns: boolean;
  ms: number;
  /** Qué se llevó: memoria por programa y temporales por carpeta. */
  apps: Freed[];
  folders: Freed[];
  /** Los de «No tocar nunca» que estaban abiertos y se respetaron. */
  kept?: string[];
}

export interface DeepItem {
  id: "update" | "delivery" | "recycle" | "thumbs" | "chrome" | "edge" | "brave" | "firefox";
  label: string;
  bytes: number;
}

export interface RocketHung {
  pid: number;
  name: string;
  secs: number;
}

export interface AutoNote {
  at: string;
  beforePct: number;
  afterPct: number;
  reason: "memoria" | "sin usar" | "mañana";
}

export interface CallStep {
  ok: boolean;
  text: string;
}

/** Hacia dónde creció la ventanita del escritorio al desplegarse. */
export interface Grow {
  left: boolean;
  up: boolean;
}

/** De dónde viene un cambio de modo del cohete (queda apuntado con la hora). */
export type RocketOrigin = "menu" | "ajustes" | "lateral" | "bandeja" | "vigilante";

/** Último cambio de la barra: cuándo (hora local, «2026-11-28T10:12:00»), desde dónde y qué. */
export interface RocketChange {
  at: string;
  from: RocketOrigin | "otro";
  what: RocketMode | "hidden" | "reopened";
}

/** El estado de la barra de uso rápido (`rocket_status`). */
export interface RocketStatus {
  mode: RocketMode;
  /** La ventanita del escritorio existe y su WebView está vivo. */
  windowAlive: boolean;
  /** Oculta hasta reiniciar (el modo guardado sigue en «escritorio»). */
  hiddenUntilRestart: boolean;
  /** El vigilante dejó de reabrirla: se cierra sola. */
  gaveUp: boolean;
  lastChange: RocketChange | null;
}

/** Aviso del programa cuando cambia el modo del cohete (desde su menú o desde Ajustes). */
export const ROCKET_MODE_EVENT = "rocket://mode";
/** Cambió algo del estado de la barra (ocultación temporal, vigilante, cambio de modo). */
export const ROCKET_STATUS_EVENT = "rocket://status";
/** Ctrl+K, Ctrl+Alt+O o el menú del reloj: el cohete que esté a la vista despega. */
export const ROCKET_LAUNCH_EVENT = "rocket://launch";
export const ROCKET_DOCK_EVENT = "rocket://dock";
/** M3: la pestaña se aparta (true) de la X y del desplazamiento de la ventana de delante, o vuelve (false). */
export const ROCKET_ASIDE_EVENT = "rocket://aside";
export const ROCKET_HUNG_EVENT = "rocket://hung";
export const ROCKET_AUTO_EVENT = "rocket://auto";

export const rocketApi = {
  boost: () => invoke<RocketBoost>("rocket_boost"),
  /** Tamaño de la ventanita del escritorio (px lógicos); el de la burbuja la pliega. */
  size: (width: number, height: number) => invoke<Grow>("rocket_size", { width, height }),
  peek: (out: boolean) => invoke<void>("rocket_peek", { out }),
  /** La barra: abierta (con ese tamaño) o escondida en su borde. Devuelve si está en el borde derecho. */
  bar: (open: boolean, width: number, height: number) => invoke<boolean>("rocket_bar", { open, width, height }),
  /** La barra escondida mucho rato gasta menos memoria (`low`); al sacarla vuelve al nivel normal. */
  memoryLevel: (low: boolean) => invoke<void>("rocket_memory_level", { low }),
  memory: () => invoke<number>("rocket_memory"),
  deepScan: () => invoke<DeepItem[]>("rocket_deep_scan"),
  deepClean: (ids: string[]) => invoke<number>("rocket_deep_clean", { ids }),
  restartHung: (pid: number, expected: string) => invoke<string>("rocket_restart_hung", { pid, expected }),
  dockState: () => invoke<"left" | "right" | null>("rocket_dock_state"),
  /** ¿El ratón está de verdad encima de la barra? (El navegador no se entera si la ventana crece bajo el ratón.) */
  /** ¿El ratón está en la ventana de la barra? Con `band` (píxeles desde el borde donde está pegada), solo en esa franja. */
  cursorInside: (band: number | null) => invoke<boolean>("rocket_cursor_inside", { band }),
  prepareCall: () => invoke<CallStep[]>("rocket_prepare_call"),
  startupEnabled: () => invoke<boolean>("rocket_startup_enabled"),
  setStartup: (enabled: boolean) => invoke<void>("rocket_set_startup", { enabled }),
  setMode: (mode: RocketMode, origin?: RocketOrigin) => invoke<void>("rocket_set_mode", { mode, origin }),
  status: () => invoke<RocketStatus>("rocket_status"),
  /** «Ocultar hasta reiniciar»: cierra la ventanita sin cambiar el modo guardado. */
  hideUntilRestart: (origin?: RocketOrigin) => invoke<void>("rocket_hide_until_restart", { origin }),
  /** Saca la barra, como Ctrl+Alt+T. */
  showBar: () => invoke<void>("rocket_show_bar"),
  openMain: () => invoke<void>("rocket_open_main"),
};
