/** Preferencias de la interfaz: apariencia, página de inicio, refresco del Panel y
 * estructura de la barra lateral. Se guardan por equipo en el almacenamiento del
 * webview (en modo portable, junto a AdminOps.exe) y se aplican antes de pintar. */
import type { PanelPrefs } from "./panelLayout";
import { invoke } from "@tauri-apps/api/core";
import { useEffect, useState } from "react";
import type { PageId } from "../components/Sidebar";
import { getTheme, onThemeApplied } from "./theme";
import { zoomFor } from "./zoom";

export type Accent = "blue" | "teal" | "violet" | "orange" | "green" | "graphite" | "contrast";

export interface NavArea {
  id: string;
  label: string;
  icon: string;
  pages: PageId[];
}

export interface NavLayout {
  areas: NavArea[];
  /** Páginas que no aparecen en la barra lateral (siguen en Ctrl+K). */
  hidden: PageId[];
}

/** Aspecto y comportamiento de la barra lateral. */
export interface SidebarPrefs {
  /** full: las áreas y, al lado, sus pantallas y secciones; mini: solo la columna de áreas
   *  (las pantallas del área van en pestañas bajo el título). */
  mode: "full" | "mini";
  position: "left" | "right";
  width: "narrow" | "normal" | "wide";
  /** Ancho exacto en píxeles si se ajustó arrastrando el borde; `null`: el de `width`. */
  widthPx: number | null;
  density: "compact" | "normal" | "comfortable";
  /** Al pulsar un área: su última pantalla usada o la primera. */
  areaClick: "last" | "first";
  /** El buscador en la barra de arriba (Ctrl+K y F1 funcionan igual). */
  showSearch: boolean;
  showSession: boolean;
  /** El estado al lado de cada sección («3» en Diagnóstico, «unido» en Dominio). */
  showBadges: boolean;
  /** Fijados arriba de la barra: pantallas («users») o secciones («users:domain»). */
  favorites: string[];
  /** Pantallas fijadas en la columna de áreas, debajo de ellas (tres como mucho). */
  railPins: string[];
  /** Cuántas páginas recientes mostrar (0: sección oculta). */
  recents: number;
}

/** Cuántas pantallas caben fijadas en la columna de áreas. */
export const RAIL_PINS_MAX = 3;

export const DEFAULT_SIDEBAR: SidebarPrefs = {
  mode: "full",
  position: "left",
  width: "normal",
  widthPx: null,
  density: "normal",
  areaClick: "last",
  showSearch: true,
  showSession: true,
  showBadges: true,
  favorites: [],
  railPins: [],
  recents: 0,
};

/**
 * En qué modo está abierta AdminOps. No se elige: sale de los permisos (`modeFor`).
 *  - `admin`: modo técnico, con permisos de administrador. Todo AdminOps.
 *  - `user`: modo usuario, sin ellos (así abre siempre). Solo ver cómo está el equipo, lo de todos
 *    los días y dejar entrar al técnico; no se muestran los datos del técnico ni lo que puede romper algo.
 *
 * Se cambia relanzando AdminOps (el botón de modo de la cabecera): Windows pide el administrador.
 */
export type AppMode = "admin" | "user";

/** Cómo se abren Teams y el Correo: preguntar (la primera vez), dentro de AdminOps, en el navegador o en su aplicación. */
export type CommMode = "ask" | "adminops" | "browser" | "app";

export interface Prefs {
  mode: AppMode;
  /** Instalar: tarjetas con icono grande y para qué sirve cada programa, en vez de la lista compacta. */
  installCards?: boolean;
  accent: Accent;
  /** Tamaño de toda la interfaz (zoom de la ventana): el general, para los monitores sin uno propio. */
  zoom: number;
  /** El tamaño elegido en cada monitor (por el nombre del monitor). */
  zoomByMonitor: Record<string, number>;
  reduceMotion: boolean;
  /** "last": la última página visitada. */
  startPage: "last" | PageId;
  /** La página de inicio la eligió el técnico en Ajustes (y no es la de fábrica). */
  startPageChosen?: boolean;
  /** Cada cuánto se actualiza el Panel (ms). */
  refreshMs: number;
  layout: NavLayout | null;
  /** Atajos propios: combinación ("Ctrl+Alt+D") → página. */
  shortcuts: Record<string, PageId>;
  sidebar: SidebarPrefs;
  /** Nombres propios de las páginas. */
  pageLabels: Partial<Record<PageId, string>>;
  /** Lanzar el diagnóstico en segundo plano al abrir AdminOps. */
  diagnoseOnOpen: boolean;
  /** Cargar en segundo plano el último portal usado (Tickets, inventario, correo). */
  preloadPortals: boolean;
  /** Zoom con el que se abren los portales nuevos (1 = 100 %). */
  portalZoom: number;
  /** Cómo se abren Teams y el Correo desde la barra de arriba. */
  comms: { teams: CommMode; mail: CommMode };
  /** Pestañas con las pantallas abiertas, debajo de la barra de arriba. */
  pageTabs: boolean;
  /** Ancho de las pantallas: toda la ventana, o el de antes (unos 1150 px, centrado). */
  pageWidth: "full" | "limited";
  /** El Panel a medida: orden de las tarjetas y cuáles están ocultas (vacío: de fábrica). */
  panel: PanelPrefs;
  /** Sonidos suaves al terminar una tarea larga o al fallar algo (apagados de fábrica). */
  sounds: boolean;
  /** Volumen de esos sonidos, de 0 a 1. */
  soundVolume: number;
  /** El gran ✓ cuando se resuelve lo último pendiente de una revisión. */
  celebrate: boolean;
  /** Modo demostración: datos de ejemplo en lugar de los reales. */
  demo: boolean;
  /** Resplandor de estado detrás de la cabecera del Panel. */
  aura: boolean;
  /** Los puntos de estado llevan forma (círculo, triángulo, cuadrado) además de color. */
  stateShapes: boolean;
  /** Un consejo breve debajo de las tareas largas. */
  tips: boolean;
}

const KEY = "adminops.prefs";
const DEFAULTS: Prefs = { mode: "admin", accent: "blue", zoom: 1, zoomByMonitor: {}, reduceMotion: false, startPage: "dashboard", refreshMs: 2000, layout: null, shortcuts: {}, sidebar: DEFAULT_SIDEBAR, pageLabels: {}, diagnoseOnOpen: false, preloadPortals: true, portalZoom: 1, comms: { teams: "ask", mail: "ask" }, panel: { order: [], hidden: [], widths: {} }, pageWidth: "full", pageTabs: false, sounds: false, soundVolume: 0.5, celebrate: true, demo: false, aura: true, stateShapes: true, tips: true };

export const ACCENTS: Record<Accent, { label: string; dark: string; light: string }> = {
  blue: { label: "Azul", dark: "#5b8def", light: "#2459c9" },
  teal: { label: "Turquesa", dark: "#2bb3a3", light: "#0f7f72" },
  violet: { label: "Violeta", dark: "#8f7cf6", light: "#6546d8" },
  orange: { label: "Naranja", dark: "#e8914a", light: "#b85a14" },
  green: { label: "Verde", dark: "#4fb477", light: "#1f7f47" },
  graphite: { label: "Grafito", dark: "#a3abb7", light: "#434b57" },
  contrast: { label: "Alto contraste", dark: "#ffffff", light: "#000000" },
};

export const ZOOMS = [
  { value: 0.8, label: "80 %" },
  { value: 0.9, label: "Pequeño" },
  { value: 1, label: "Normal" },
  { value: 1.1, label: "Grande" },
  { value: 1.25, label: "Muy grande" },
  { value: 1.4, label: "140 %" },
  { value: 1.5, label: "150 %" },
];

let cache: Prefs | null = null;

// El modo de la interfaz va con los permisos: sin administrador, la de usuario; con administrador, la de técnico.
// Es lo que dice el botón de modo de la cabecera, y no puede haber dos cosas distintas con el mismo nombre.
// Hasta que el programa lo dice (`setElevated`, al arrancar) vale lo último que se guardó.
let elevated: boolean | null = null;

/** La prueba del .exe abre sin administrador y aun así recorre la interfaz de técnico. */
function fullUiForTests(): boolean {
  try {
    return sessionStorage.getItem("adminops.interfazCompleta") === "1";
  } catch {
    return false;
  }
}

/** La regla: mandan los permisos; mientras no se saben, lo último guardado. */
export function modeFor(stored: unknown, admin: boolean | null, fullUi = false): AppMode {
  if (fullUi) return "admin";
  if (admin === null) return stored === "user" ? "user" : "admin";
  return admin ? "admin" : "user";
}

function modeNow(stored: AppMode): AppMode {
  return modeFor(stored, elevated, fullUiForTests());
}

/** Lo llama el arranque en cuanto sabe si AdminOps tiene permisos de administrador. */
export function setElevated(admin: boolean) {
  if (elevated === admin) return;
  elevated = admin;
  if (getPrefs().mode !== modeNow(getPrefs().mode)) setPrefs({});
}

export function getPrefs(): Prefs {
  if (cache) return cache;
  let p: Prefs;
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? "{}");
    p = { ...DEFAULTS, ...(raw && typeof raw === "object" ? raw : {}) };
  } catch {
    p = { ...DEFAULTS };
  }
  if (!ACCENTS[p.accent]) p.accent = "blue";
  if (!ZOOMS.some((z) => z.value === p.zoom)) p.zoom = 1;
  const byMon: Record<string, number> = {};
  if (p.zoomByMonitor && typeof p.zoomByMonitor === "object") {
    for (const [k, v] of Object.entries(p.zoomByMonitor)) if (ZOOMS.some((z) => z.value === v)) byMon[k] = v;
  }
  p.zoomByMonitor = byMon;
  if (p.pageWidth !== "limited") p.pageWidth = "full";
  // Rediseño de la navegación (1.2.10): la tira de pantallas abiertas se apaga una
  // vez para todos. Quien la quiera la vuelve a encender en Ajustes → Navegación.
  const raw2 = p as Prefs & { navV2?: boolean };
  if (!raw2.navV2) {
    p.pageTabs = false;
    raw2.navV2 = true;
  }
  if (![1000, 2000, 5000].includes(p.refreshMs)) p.refreshMs = 2000;
  if (typeof p.soundVolume !== "number" || !(p.soundVolume >= 0 && p.soundVolume <= 1)) p.soundVolume = 0.5;
  p.sounds = p.sounds === true;
  p.celebrate = p.celebrate !== false;
  p.demo = p.demo === true;
  p.aura = p.aura !== false;
  p.stateShapes = p.stateShapes !== false;
  p.tips = p.tips !== false;
  if (!p.shortcuts || typeof p.shortcuts !== "object") p.shortcuts = {};
  p.sidebar = { ...DEFAULT_SIDEBAR, ...(p.sidebar && typeof p.sidebar === "object" ? p.sidebar : {}) };
  if (!Array.isArray(p.sidebar.favorites)) p.sidebar.favorites = [];
  p.sidebar.favorites = p.sidebar.favorites.filter((f): f is string => typeof f === "string");
  p.sidebar.railPins = (Array.isArray(p.sidebar.railPins) ? p.sidebar.railPins : []).filter((f): f is string => typeof f === "string").slice(0, RAIL_PINS_MAX);
  if (!p.pageLabels || typeof p.pageLabels !== "object") p.pageLabels = {};
  const modes = ["ask", "adminops", "browser", "app"];
  const panel = (p.panel && typeof p.panel === "object" ? p.panel : {}) as Partial<PanelPrefs>;
  p.panel = {
    order: Array.isArray(panel.order) ? panel.order : [],
    hidden: Array.isArray(panel.hidden) ? panel.hidden : [],
    widths: panel.widths && typeof panel.widths === "object" ? panel.widths : {},
    // «Qué frena» pasó a venir apagada en la 1.6.3: a quien ya la tenía colocada y a la vista se le deja encendida.
    shown: Array.isArray(panel.shown)
      ? panel.shown.filter((s): s is string => typeof s === "string")
      : Array.isArray(panel.order) && panel.order.includes("slow") && !(Array.isArray(panel.hidden) && panel.hidden.includes("slow"))
        ? ["slow"]
        : [],
    tools: Array.isArray(panel.tools) ? panel.tools.filter((s): s is string => typeof s === "string") : null,
  };
  const c = (p.comms && typeof p.comms === "object" ? p.comms : {}) as Partial<Prefs["comms"]>;
  p.comms = { teams: modes.includes(c.teams as string) ? c.teams! : "ask", mail: modes.includes(c.mail as string) ? c.mail! : "ask" };
  // AdminOps abre siempre en el Panel salvo que el técnico haya elegido otra
  // página. Antes venía «la última que usé» de fábrica, y como las preferencias
  // se guardan enteras al tocar cualquier ajuste, ese valor quedaba escrito
  // aunque nadie lo hubiera elegido. Solo se respeta si se eligió a propósito.
  if (!p.startPageChosen && p.startPage === "last") p.startPage = "dashboard";
  p.mode = modeNow(p.mode);
  cache = p;
  return p;
}

/** Pinta un acento (y el alto contraste) sin guardarlo. */
function paintAccent(accent: Accent) {
  const root = document.documentElement;
  const a = ACCENTS[accent] ?? ACCENTS.blue;
  const light = getTheme() === "light";
  if (accent === "blue") {
    root.style.removeProperty("--color-neon");
    root.style.removeProperty("--color-on-neon");
  } else {
    root.style.setProperty("--color-neon", light ? a.light : a.dark);
    root.style.setProperty("--color-on-neon", accent === "contrast" ? (light ? "#ffffff" : "#000000") : light ? "#ffffff" : "#0c1422");
  }
  root.classList.toggle("high-contrast", accent === "contrast");
}

/** Enseña un acento mientras el ratón está encima, sin guardarlo; `null` vuelve al elegido. */
export function previewAccent(accent: Accent | null) {
  paintAccent(accent ?? getPrefs().accent);
}

/** Acento, animaciones y zoom según las preferencias y el tema actual. */
export function applyAppearance(p: Prefs = getPrefs()) {
  const root = document.documentElement;
  paintAccent(p.accent);
  root.classList.toggle("reduce-motion", p.reduceMotion);
  root.classList.toggle("plain-states", !p.stateShapes);
  // Las pantallas leen este tope (max-w-(--page-max)): sin él usan toda la ventana.
  root.style.setProperty("--page-max", p.pageWidth === "limited" ? "72rem" : "none");
  invoke("set_ui_zoom", { scale: effectiveZoom(p) }).catch(() => {});
}

/** En qué monitor está la ventana (null: no se sabe). Lo pone `ZoomKeys` al abrir y al cambiar de monitor. */
let monitorName: string | null = null;

export function setMonitorName(name: string | null) {
  monitorName = name;
}

/** El tamaño que se aplica ahora: el del monitor en el que está la ventana o, si no tiene, el general. */
export function effectiveZoom(p: Prefs = getPrefs()): number {
  return zoomFor(p.zoom, p.zoomByMonitor, monitorName);
}

/** Cambia el tamaño para el monitor actual (o el general si no se sabe cuál es). */
export function setZoomHere(z: number) {
  const p = getPrefs();
  if (monitorName) setPrefs({ zoomByMonitor: { ...p.zoomByMonitor, [monitorName]: z } });
  else setPrefs({ zoom: z });
}

/** Elegir un tamaño en Ajustes: pasa a ser el general y deja sin tamaño propio a este monitor. */
export function setZoomGeneral(z: number) {
  const p = getPrefs();
  const { ...by } = p.zoomByMonitor;
  if (monitorName) delete by[monitorName];
  setPrefs({ zoom: z, zoomByMonitor: by });
}

/** Lo que lleva el aviso «adminops-prefs»: cómo estaban antes (para «Deshacer» en Ajustes). */
export interface PrefsChange {
  before: Prefs;
}

export function setPrefs(patch: Partial<Prefs>) {
  const before = getPrefs();
  cache = { ...before, ...patch };
  cache.mode = modeNow(cache.mode);
  try {
    localStorage.setItem(KEY, JSON.stringify(cache));
  } catch {
    /* sin almacenamiento: dura esta sesión */
  }
  applyAppearance(cache);
  window.dispatchEvent(new CustomEvent<PrefsChange>("adminops-prefs", { detail: { before } }));
}

export function usePrefs(): Prefs {
  const [p, set] = useState(getPrefs);
  useEffect(() => {
    const on = () => set(getPrefs());
    window.addEventListener("adminops-prefs", on);
    return () => window.removeEventListener("adminops-prefs", on);
  }, []);
  return p;
}

/** Rectángulo de un elemento en píxeles de la ventana (con el zoom aplicado), para las vistas web incrustadas. */
export function windowRect(el: HTMLElement) {
  const r = el.getBoundingClientRect();
  const z = effectiveZoom();
  return { x: r.left * z, y: r.top * z, width: r.width * z, height: r.height * z };
}

/** Copia de seguridad de las preferencias (para exportar la configuración). */
export function exportPrefs(): Prefs {
  return getPrefs();
}

export function importPrefs(p: unknown) {
  if (p && typeof p === "object") setPrefs({ ...DEFAULTS, ...(p as Partial<Prefs>) });
}

/** Combinaciones que ya usa AdminOps o Windows: no se pueden asignar. */
export const RESERVED = new Set(["Ctrl+K", "Ctrl+,", "Ctrl+L", "Ctrl+C", "Ctrl+V", "Ctrl+X", "Ctrl+A", "Ctrl+Z", "Ctrl+Y", "Ctrl+F", "Ctrl+P", "Ctrl+R", "Alt+F4", "F5", "Alt+Tab"]);

/** "Ctrl+Alt+D" a partir de una pulsación; null si no es una combinación válida para un atajo. */
export function comboOf(e: KeyboardEvent): string | null {
  const k = e.key;
  if (["Control", "Alt", "Shift", "Meta", "AltGraph"].includes(k)) return null;
  // AltGr (Ctrl+Alt en Windows) escribe @, #, €…: nunca es un atajo.
  if (e.getModifierState?.("AltGraph")) return null;
  let key: string;
  if (/^F([1-9]|1[0-2])$/.test(k)) key = k;
  else if (/^[a-z0-9]$/i.test(k)) key = k.toUpperCase();
  else if (e.code.startsWith("Digit")) key = e.code.slice(5);
  else if (e.code.startsWith("Key")) key = e.code.slice(3);
  else return null;
  const mods = [e.ctrlKey && "Ctrl", e.altKey && "Alt", e.shiftKey && "Shift"].filter(Boolean) as string[];
  // Sin modificadores solo valen las teclas F (las letras se escriben en los campos de texto).
  if (!mods.length && !key.startsWith("F")) return null;
  return [...mods, key].join("+");
}

/** Cambia solo algunas opciones de la barra lateral. */
export function setSidebar(patch: Partial<SidebarPrefs>) {
  setPrefs({ sidebar: { ...getPrefs().sidebar, ...patch } });
}

// Al cambiar de tema (a mano, con Windows o por horario), el acento se recalcula.
onThemeApplied(() => applyAppearance());

/** Fija una pantalla en la columna de áreas o la quita. `full`: ya hay tres y no cabe otra. */
export function toggleRailPin(page: string): "added" | "removed" | "full" {
  const pins = getPrefs().sidebar.railPins;
  if (pins.includes(page)) {
    setSidebar({ railPins: pins.filter((p) => p !== page) });
    return "removed";
  }
  if (pins.length >= RAIL_PINS_MAX) return "full";
  setSidebar({ railPins: [...pins, page] });
  return "added";
}
