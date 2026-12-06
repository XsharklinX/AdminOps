import { emit, listen } from "@tauri-apps/api/event";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { Activity, AppWindow, ArrowDownToLine, BookUser, ChevronLeft, ChevronRight, FolderOpen, FileText, Gauge, Globe, GripHorizontal, IdCard, Keyboard, LifeBuoy, Lock, MonitorUp, NotebookPen, Pencil, Printer, RotateCcw, ScanLine, SquareTerminal, Wifi, Wrench, X } from "lucide-react";
import { Fragment, useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { api, appcareApi, diagApi, faultRecApi, FAULTREC_CAMERA_EVENT, FAULTREC_DONE_EVENT, FAULTREC_DRAW_EVENT, FAULTREC_MARKED_EVENT, FAULTREC_PAUSED_EVENT, FAULTREC_REGION_EVENT, FAULTREC_TICK_EVENT, lanApi, noteApi, notesApi, sheetApi, toolsApi, workApi, type FaultRecDone, type FaultRecWindow, type FaultRegionPicked, type MachineSheet, type Note, type SpeedResult, updateLabel } from "../lib/api";
import { logQuietly } from "../lib/api/core";
import { rocketApi, ROCKET_ASIDE_EVENT, ROCKET_DOCK_EVENT } from "../lib/api/rocket";
import { barHoverMs, loadBarShortcuts, saveBarShortcuts, setBarHover } from "../lib/barPrefs";
import { applyTheme, barTheme, setBarThemeMode } from "../lib/theme";
import { barApi, BAR_EVENT, BAR_TOOL_EVENT, BAR_TOOLS, DEFAULT_TOOLS, TOOL_LABEL, USER_TOOLS, MAX_SHORTCUTS, type BarRecent, type BarShortcut, type BarTool } from "../lib/api/rocketbar";
import { EXTRA_H, ExtraPanel, isExtra, type ExtraTool } from "./BarExtra";
import { BAR_FILE_H, BarFilePanel } from "./BarFilePanel";
import { clock, pillText } from "../lib/faultrec";
import { ago, bytes, friendlyPath } from "../lib/format";
import { speedProgress, speedStore } from "../lib/rocketSpeed";
import { BUBBLE, PANEL_H, PANEL_W } from "../lib/rocket";
import { OutlookIcon, RecDot, TeamsIcon } from "./BrandIcons";
import { bubbleProps, RocketBubble, SidePanel, usePress, useRocket } from "./Rocket";
import logo from "../assets/logo.svg";

/**
 * La barra de herramientas del cohete (aspecto C, elegido el 26 nov): el cohete arriba como cabeza y las
 * herramientas debajo, vertical, pegada al borde derecho (o al izquierdo si se lleva allí). Escondida asoma
 * medio cohete con una flecha; al tocarla sale la barra, y se vuelve a esconder sola a los 5 s sin el ratón.
 * Ctrl+Alt+T la saca o la esconde. Clic derecho en el cohete → «Personalizar la barra».
 * Clic derecho, 500 ms pulsado o Mayús+F10 en una herramienta: su menú, pegado al botón. Con «Pegada al borde»
 * (Ajustes), escondida es una tira fina de color: sale al acercar el ratón y se esconde al alejarlo.
 */

const STEP = 40; // alto de cada herramienta (botón de 36 + hueco)
/** El pie de la barra: el lápiz (32 + 4), la flecha de esconder (28 + 4) y el remate redondeado de abajo (18). */
const FOOT_H = 86;
const TOOL_PANEL_H = { file: BAR_FILE_H, update: 120, menu: 0, msg: 68, rec: 228, recctl: 140, fix: 0, custom: 420, scmenu: 122, speed: 316, card: 350, recdone: 262, glance: 150, notes: 300 } as const;
const HIDE_AFTER_MS = 5000;
/** «Pegada al borde»: la tira de color (px de ancho) y lo que tarda en esconderse al salir (lo que tarda en salir: barPrefs). */
const EDGE_W = 4;
const EDGE_HIDE_MS = 600;
/** Con la barra escondida tanto rato, se descargan los paneles y WebView2 gasta menos memoria. */
const SLEEP_AFTER_MS = 30_000;
/** Mantener pulsada una herramienta este rato abre su menú. */
const LONG_PRESS_MS = 500;
/** Personalizar: cabecera + pie (Guardar) y cada fila (la pastilla del icono mide 22 px aunque se vea al 80 %). */
const CUSTOM_HEAD = 108;
const CUSTOM_ROW = 28;
/** Personalizar, «Tus accesos»: título y explicación, cada acceso y el campo para escribir una web. */
const SC_HEAD = 58;
const SC_ROW = 24;
const SC_FIELD = 30;
const scSectionH = (n: number) => SC_HEAD + n * SC_ROW + (n < MAX_SHORTCUTS ? SC_FIELD : 0);
/** Lo que mide el panel de una herramienta. */
function toolPanelH(t: Exclude<ToolPanel, null>): number {
  // El menú de una herramienta: título + sus opciones + «Quitar de la barra» y «Personalizar la barra».
  if (t.kind === "menu") return 40 + (OPTIONS[t.tool].length + 2) * 26 + (t.tool === "clip" || t.tool === "rec" ? RECENT_H : 0);
  return t.kind === "fix" ? 60 + (t.fixes?.length ?? 2) * 30 : t.kind === "extra" ? EXTRA_H[t.tool] : t.kind === "custom" ? Math.min(CUSTOM_HEAD + t.list.length * CUSTOM_ROW + scSectionH(t.sc), screenMaxH()) : TOOL_PANEL_H[t.kind];
}

/** Las filas de «Datos del equipo». Sin red ni medidas en vivo (lo guardado), esas filas quedan vacías y no se enseñan. */
function cardRows(
  s: MachineSheet,
  net: string,
  live: { disks: { mount: string; available: number; total: number }[]; uptime: number } | null,
  publicIp: string | null,
  extra: { printer: string; antivirus: string; lastUpdate: string },
): [string, string][] {
  const sys = live?.disks.find((d) => /^c:/i.test(d.mount)) ?? live?.disks[0];
  const days = live ? Math.floor(live.uptime / 86400) : null;
  return [
    ["Equipo", s.host],
    ["IP", s.ip],
    ["IP pública", publicIp ?? ""],
    ["Red", net],
    ["Usuario", s.domain ? `${s.domain}\\${s.user}` : s.user],
    ["Windows", [s.os, s.osVersion].filter(Boolean).join(" ")],
    ["Encendido", days === null ? "" : days === 0 ? "hoy" : `${days} ${days === 1 ? "día" : "días"}`],
    ["Impresora", extra.printer],
    ["Antivirus", extra.antivirus],
    ["Espacio en C:", sys ? `${bytes(sys.available)} libres de ${bytes(sys.total)}` : ""],
    ["Última actualización", extra.lastUpdate],
    ["Número de serie", s.serial],
    ["Modelo", [s.manufacturer, s.model].filter(Boolean).join(" ")],
  ];
}

/** De qué herramienta es un panel (para abrirlo a su altura). */
function ownerOf(t: Exclude<ToolPanel, null>, last: string | null): string | null {
  switch (t.kind) {
    case "rec":
    case "recctl":
    case "recdone":
      return "rec";
    case "speed":
    case "card":
    case "fix":
      return t.kind;
    case "extra":
    case "menu":
      return t.tool;
    case "notes":
      return "note";
    case "msg":
      return last;
    case "scmenu":
      return `s:${t.i}`;
    default:
      return null;
  }
}

/** Lo más alto que puede ser la ventana de la barra: la pantalla, en píxeles de la página (con el zoom del cohete). */
function screenMaxH() {
  const zoom = (window as unknown as { __ADMINOPS_ROCKET_ZOOM__?: number }).__ADMINOPS_ROCKET_ZOOM__ ?? 1;
  return Math.max(240, Math.floor(window.screen.availHeight / zoom) - 12);
}
/** La pestaña escondida (solo la flecha) y lo que se espera tras abrir antes de poder esconderse. */
const TAB_W = 22;
const TAB_H = 64;
const GRACE_MS = 1200;

/**
 * V4: las herramientas en grupos (capturar, hablar, el equipo, AdminOps). El orden lo elige el lápiz; donde cambia el
 * grupo entre dos seguidas va una línea fina.
 */
const GROUP: Record<BarTool, number> = { rec: 0, clip: 0, note: 0, help: 1, teams: 1, mail: 1, contacts: 1, speed: 2, mon: 2, fix: 2, card: 2, printer: 2, screens: 2, wifi: 2, keyboard: 2, folders: 2, lock: 2, restart: 2, cmd: 2, app: 3 };
/** Alto de la línea entre grupos: 1 px y 4 de margen encima (el de debajo ya va en STEP; ver .rkb-sep). */
const SEP_H = 5;
/** ¿Va una línea antes de la herramienta `i` de la lista? */
const sepBefore = (list: readonly BarTool[], i: number) => i > 0 && GROUP[list[i]] !== GROUP[list[i - 1]];
const sepCount = (list: readonly BarTool[]) => list.reduce((n, _, i) => n + (sepBefore(list, i) ? 1 : 0), 0);
/** V3: el sitio de la etiqueta de la herramienta bajo el ratón (nombre, atajo y aviso). */
const TIP_W = 214;
/** El ancho de la ventana con la barra abierta: la barra y su etiqueta, o la barra y un panel. */
const OPEN_W = Math.max(PANEL_W, BUBBLE + TIP_W);

/** M1: las herramientas que reciben un archivo soltado encima, y lo que harán con él. */
type DropTool = "mail" | "teams" | "printer" | "note";
const DROP_TEXT: Record<DropTool, string> = {
  mail: "Suéltalo: correo nuevo con el archivo adjunto",
  teams: "Suéltalo: se copia para pegarlo en un chat",
  printer: "Suéltalo: se imprime",
  note: "Suéltalo: nota nueva con el archivo",
};
/** M5: soltado sobre el lápiz, se queda en la barra como botón. */
type DropTarget = DropTool | "edit";
const DROP_TARGET_TEXT: Record<DropTarget, string> = { ...DROP_TEXT, edit: "Suéltalo: se queda en la barra como botón" };
const isDropTarget = (t: string | null | undefined): t is DropTarget => !!t && t in DROP_TARGET_TEXT;

const LABEL = TOOL_LABEL;
const KEY: Partial<Record<BarTool, string>> = { rec: "Ctrl+Alt+G", note: "Ctrl+Alt+N" };

/** Cada herramienta con su color, como grabar o Teams: se reconoce de un vistazo sin leer. */
const TOOL_COLOR: Partial<Record<BarTool, string>> = {
  clip: "#a78bfa",
  note: "#f5b84b",
  mon: "#3ecf8e",
  fix: "#fb923c",
  speed: "#22d3ee",
  card: "#60a5fa",
  help: "#f472b6",
  contacts: "#2dd4bf",
  printer: "#94a3b8",
  screens: "#818cf8",
  wifi: "#38bdf8",
  keyboard: "#e2e8f0",
  folders: "#fcd34d",
  lock: "#fbbf24",
  restart: "#34d399",
  cmd: "#a3e635",
};

/** El icono dentro de una pastilla translúcida de su color. */
function Chip({ t, children }: { t: BarTool; children: ReactNode }) {
  const c = TOOL_COLOR[t] ?? "#e8eef4";
  return (
    <span className="rkb-chip" style={{ color: c, backgroundColor: `${c}29`, boxShadow: `inset 0 0 0 1px ${c}33` }}>
      {children}
    </span>
  );
}

function icon(t: BarTool, recording = false): ReactNode {
  switch (t) {
    case "rec":
      return <RecDot size={20} recording={recording} />;
    case "clip":
      return <Chip t={t}><ScanLine size={16} strokeWidth={2.1} /></Chip>;
    case "note":
      return <Chip t={t}><NotebookPen size={16} strokeWidth={2.1} /></Chip>;
    case "mon":
      return <Chip t={t}><Activity size={16} strokeWidth={2.1} /></Chip>;
    case "fix":
      return <Chip t={t}><Wrench size={16} strokeWidth={2.1} /></Chip>;
    case "teams":
      return <TeamsIcon size={18} />;
    case "mail":
      // El mismo icono de correo que la cabecera de AdminOps.
      return <OutlookIcon size={18} />;
    case "app":
      return <img src={logo} alt="" className="h-[18px] w-[18px]" />;
    case "speed":
      return <Chip t={t}><Gauge size={16} strokeWidth={2.1} /></Chip>;
    case "card":
      return <Chip t={t}><IdCard size={16} strokeWidth={2.1} /></Chip>;
    case "help":
      return <Chip t={t}><LifeBuoy size={16} strokeWidth={2.1} /></Chip>;
    case "contacts":
      return <Chip t={t}><BookUser size={16} strokeWidth={2.1} /></Chip>;
    case "printer":
      return <Chip t={t}><Printer size={16} strokeWidth={2.1} /></Chip>;
    case "screens":
      return <Chip t={t}><MonitorUp size={16} strokeWidth={2.1} /></Chip>;
    case "wifi":
      return <Chip t={t}><Wifi size={16} strokeWidth={2.1} /></Chip>;
    case "keyboard":
      return <Chip t={t}><Keyboard size={16} strokeWidth={2.1} /></Chip>;
    case "folders":
      return <Chip t={t}><FolderOpen size={16} strokeWidth={2.1} /></Chip>;
    case "lock":
      return <Chip t={t}><Lock size={16} strokeWidth={2.1} /></Chip>;
    case "restart":
      return <Chip t={t}><RotateCcw size={16} strokeWidth={2.1} /></Chip>;
    case "cmd":
      return <Chip t={t}><SquareTerminal size={16} strokeWidth={2.1} /></Chip>;
  }
}

/** El icono de un acceso propio: el que pone el Explorador o, sin él, uno según lo que es. */
function ScIcon({ s }: { s: BarShortcut }) {
  if (s.icon) return <img src={s.icon} alt="" width={20} height={20} draggable={false} className="pointer-events-none" />;
  const I = s.kind === "web" ? Globe : s.kind === "folder" ? FolderOpen : s.kind === "file" ? FileText : AppWindow;
  return (
    <span className="rkb-chip" style={{ color: "var(--color-dim)", backgroundColor: "var(--color-panel-2)" }}>
      <I size={16} strokeWidth={2.1} />
    </span>
  );
}

/** Una ruta o dirección larga, recortada por el principio (lo que importa es el final). */
const tail = (t: string, n = 36) => (t.length > n ? `…${t.slice(-(n - 1))}` : t);

type ToolPanel =
  | { kind: "update"; latest: string; size: number; state: "ask" | "busy" | "done"; msg?: string }
  | { kind: "msg"; text: string; ok: boolean }
  | { kind: "menu"; tool: BarTool }
  | { kind: "rec"; windows: FaultRecWindow[] | null; mic: boolean; system: boolean; camera: boolean; msg?: string }
  | { kind: "recctl"; paused: boolean; drawing: boolean; camera: boolean; msg?: string }
  | { kind: "fix"; fixes: [string, string][] | null; msg?: string }
  // `sc`: cuántos accesos propios hay (su parte del panel crece con ellos).
  | { kind: "custom"; list: { id: BarTool; on: boolean }[]; sc: number; msg?: string }
  // El clic derecho de un acceso propio (M5).
  | { kind: "scmenu"; i: number }
  | { kind: "notes"; notes: Note[] | null; copied?: string; msg?: string }
  // La medición vive en `speedStore`; `history` solo viene con «Ver las mediciones anteriores».
  | { kind: "speed"; history?: SpeedResult[] }
  | { kind: "card"; rows: [string, string][] | null; copied?: string; msg?: string; /** Lo guardado se enseña al instante: segundos epoch de su lectura, hasta que llega lo nuevo. */ since?: number }
  | { kind: "recdone"; id: string; thumb: string | null; secs: number | null; msg?: string; ok?: boolean; busy?: "small" | "gif" }
  | { kind: "glance" }
  | { kind: "extra"; tool: ExtraTool }
  // Un archivo soltado en el cohete: qué le pasa.
  | { kind: "file"; path: string }
  | null;

export function RocketBar() {
  const zoom = (window as unknown as { __ADMINOPS_ROCKET_ZOOM__?: number }).__ADMINOPS_ROCKET_ZOOM__ ?? 1;
  const [open, setOpen] = useState(false);
  const [right, setRight] = useState(true);
  const [tools, setTools] = useState<BarTool[]>([...DEFAULT_TOOLS]);
  const [tool, setToolState] = useState<ToolPanel>(null);
  const [holding, setHolding] = useState(false);
  const [recSecs, setRecSecs] = useState<number | null>(null);
  const [fixDot, setFixDot] = useState(false);
  const [lastSpeed, setLastSpeed] = useState<number | null>(null);
  // «Pegada al borde» (Ajustes): escondida, una tira fina de color en vez de la pestaña con la flecha.
  const [edge, setEdge] = useState(false);
  const edgeRef = useRef(false);
  // M3: apartada (una línea fina) porque el ratón va a los botones (la X) de la ventana de delante, que la pestaña tapa.
  const [aside, setAside] = useState(false);
  const asideRef = useRef(false);
  const edgeTimer = useRef(0);
  // Escondida más de SLEEP_AFTER_MS: paneles descargados y WebView2 con poca memoria hasta que se vuelve a sacar.
  const sleepTimer = useRef(0);
  const sleeping = useRef(false);
  // Mantener pulsada una herramienta abre su menú.
  const pressTimer = useRef(0);
  const pressStart = useRef({ x: 0, y: 0 });
  const pressFired = useRef(false);
  // Versión nueva lista para instalar: la flecha verde arriba de la barra.
  const [update, setUpdate] = useState<{ latest: string; size: number } | null>(null);
  // Sin administrador (los PC de los usuarios): ni abrir AdminOps entera ni instalar la actualización (piden credenciales).
  const [admin, setAdmin] = useState(true);
  const adminRef = useRef(true);
  // Los manejadores que se crean al montar leen la lista de ahora, no la de fábrica.
  const toolsRef = useRef<BarTool[]>(tools);
  toolsRef.current = tools;
  const runRef = useRef<(t: BarTool) => Promise<void>>(async () => {});
  // Cada panel se abre a la altura del botón que lo abrió (no siempre arriba, junto al cohete).
  const btnRefs = useRef<Partial<Record<string, HTMLButtonElement | null>>>({});
  const rowRef = useRef<HTMLDivElement | null>(null);
  const lastToolRef = useRef<string | null>(null);
  const [panelTop, setPanelTop] = useState(0);
  // Herramientas trabajando ahora (para no empezarlas otra vez con un segundo toque) y lo que enseñan mientras.
  const busyRef = useRef(new Set<BarTool>());
  const liveRef = useRef<Partial<Record<BarTool, Exclude<ToolPanel, null>>>>({});
  // El aviso abierto es el de Asistencia rápida (los avisos son de varias herramientas).
  const helpOwnRef = useRef(false);
  const hideRef = useRef<() => void>(() => {});
  const glanceTimer = useRef(0);
  const openRef = useRef(false);
  const toolRef = useRef<ToolPanel>(null);
  const inside = useRef(false);
  const hideTimer = useRef(0);
  const kindRef = useRef<keyof typeof PANEL_H | null>(null);
  const openedAt = useRef(0);

  // Cohete + agarre + herramientas + lápiz; como mucho, lo que quepa en la pantalla (el resto, con scroll).
  const maxH = screenMaxH();
  // La flecha verde de actualizar ocupa su sitio en la columna (38 px).
  const updH = update && admin ? 38 : 0;
  // M5: los accesos propios, después de las herramientas y con su línea.
  const [shortcuts, setShortcuts] = useState<BarShortcut[]>([]);
  const shortcutsRef = useRef<BarShortcut[]>(shortcuts);
  shortcutsRef.current = shortcuts;
  const scH = shortcuts.length ? shortcuts.length * STEP + SEP_H : 0;
  const barH = Math.min(BUBBLE + 14 + tools.length * STEP + sepCount(tools) * SEP_H + scH + FOOT_H + updH, maxH);
  const toolsH = barH - BUBBLE - 14 - FOOT_H - updH;
  // V3: la herramienta bajo el ratón (su etiqueta al lado, al instante) y su altura en la ventana.
  // `t`: una herramienta, «edit» (el lápiz) o `s:<n>` (un acceso propio).
  const [tip, setTip] = useState<{ t: string; top: number } | null>(null);
  const tipRef = useRef<string | null>(null);
  const tipTimer = useRef(0);
  // La ventana ya se ensanchó en esta apertura (etiqueta o panel): no se vuelve a estrechar hasta cerrarla.
  const wideRef = useRef(false);
  // V5: los avisos de los iconos (impresora predeterminada con problemas, sin internet).
  const [alerts, setAlerts] = useState<{ printer: string | null; offline: boolean }>({ printer: null, offline: false });
  // M1: la herramienta sobre la que caería el archivo que se está arrastrando.
  const [dropTool, setDropTool] = useState<DropTarget | null>(null);
  // `layout` se usa en manejadores creados al montar (Ctrl+Alt+T, Esc, avisos): lee el alto de ahora por ref, no el
  // del primer render (la lista de fábrica).
  const barHRef = useRef(barH);
  barHRef.current = barH;
  // Coloca la ventana: escondida (medio cohete), abierta (la barra) o con un panel al lado.
  const layout = useCallback(
    (wantOpen: boolean) => {
      const k = kindRef.current;
      const t = toolRef.current;
      const panelH = t ? toolPanelH(t) : k ? PANEL_H[k] : 0;
      const isOpen = wantOpen || !!k || !!t;
      if (isOpen && !openRef.current) openedAt.current = Date.now();
      openRef.current = isOpen;
      setOpen(isOpen);
      // Sale: WebView2 vuelve a su nivel normal antes de pintar la barra. Se esconde: a los 30 s se duerme.
      window.clearTimeout(sleepTimer.current);
      if (isOpen) {
        if (sleeping.current) {
          sleeping.current = false;
          rocketApi.memoryLevel(false).catch(logQuietly("RocketBar.wake"));
        }
      } else {
        sleepTimer.current = window.setTimeout(() => {
          if (openRef.current || sleeping.current) return;
          sleeping.current = true;
          // Nada abierto: se sueltan los paneles que quedaron a medias y lo que guarda la medición de velocidad.
          for (const key of Object.keys(liveRef.current) as BarTool[]) if (!busyRef.current.has(key)) delete liveRef.current[key];
          speedStore.trim();
          rocketApi.memoryLevel(true).catch(logQuietly("RocketBar.sleep"));
        }, SLEEP_AFTER_MS);
      }
      if (!isOpen && tipRef.current) {
        tipRef.current = null;
        setTip(null);
      }
      // Abierta, la barra sola (no tapa la barra de desplazamiento de la ventana de debajo). La primera etiqueta o el
      // primer panel la ensanchan una vez, y así se queda hasta cerrarla: cambiar el ancho con cada herramienta la hacía
      // parpadear. Lo vacío se cierra con un clic, como un menú.
      if (!isOpen) {
        wideRef.current = false;
        window.clearTimeout(hideTimer.current);
      }
      else if (k || t) wideRef.current = true;
      const w = isOpen ? (wideRef.current ? OPEN_W : BUBBLE) : edgeRef.current || asideRef.current ? EDGE_W : TAB_W;
      const h = isOpen ? Math.max(barHRef.current, panelH) : TAB_H;
      // (la tira del borde mide EDGE_W de ancho y lo mismo de alto que la pestaña: el resto de la pantalla queda libre)
      rocketApi
        .bar(isOpen, w * zoom, h * zoom)
        .then(setRight)
        .catch(logQuietly("RocketBar.layout"));
    },
    [zoom],
  );
  const r = useRocket({
    inApp: false,
    onPanel: (k) => {
      kindRef.current = k;
      layout(openRef.current);
    },
  });
  const { panelRef, setPanel } = r;
  const setTool = useCallback(
    (t: ToolPanel) => {
      const changed = toolRef.current?.kind !== t?.kind || (t?.kind === "extra" && toolRef.current?.kind === "extra" && toolRef.current.tool !== t.tool) || (t?.kind === "fix" && toolRef.current?.kind === "fix" && toolRef.current.fixes?.length !== t.fixes?.length) || (t?.kind === "custom" && toolRef.current?.kind === "custom" && toolRef.current.sc !== t.sc);
      toolRef.current = t;
      setToolState(t);
      if (t && panelRef.current) setPanel(null);
      if (changed) layout(openRef.current);
    },
    [layout, setPanel, panelRef],
  );

  // V3: enseña (o quita, con null) la etiqueta de una herramienta a su altura. La ventana se ensancha para ella solo
  // con la barra abierta y sin panel; con un panel al lado no se enseña (lo taparía).
  const showTip = useCallback(
    (t: string | null) => {
      window.clearTimeout(tipTimer.current);
      const el = t ? btnRefs.current[t] : null;
      const next = t && el && openRef.current && !toolRef.current && !kindRef.current ? t : null;
      const top = next && el ? (el.getBoundingClientRect().top - (rowRef.current?.getBoundingClientRect().top ?? 0)) / zoom : 0;
      tipRef.current = next;
      setTip(next ? { t: next, top } : null);
      if (next && !wideRef.current) {
        wideRef.current = true;
        layout(openRef.current);
      }
    },
    [layout, zoom],
  );

  // Un archivo arrastrado encima. Escondida, la barra sale para elegir dónde soltarlo. Sobre el correo, Teams, la
  // impresora o las notas, esa herramienta se ilumina y dice qué hará (M1); en cualquier otro sitio, el cohete dice
  // qué le pasa al archivo (quién lo tiene, dónde está…).
  const [dropping, setDropping] = useState(false);

  // M5: guarda la lista nueva de accesos (Personalizar, si está abierto, crece o encoge con ella).
  const saveShortcuts = useCallback(
    async (next: BarShortcut[]) => {
      await saveBarShortcuts(next);
      shortcutsRef.current = next;
      setShortcuts(next);
      const cur = toolRef.current;
      if (cur?.kind === "custom") setTool({ ...cur, sc: next.length });
    },
    [setTool],
  );
  // Lo soltado sobre el lápiz: cada cosa, un botón (los que quepan).
  const addShortcuts = useCallback(
    async (paths: string[]) => {
      lastToolRef.current = "edit";
      const cur = shortcutsRef.current;
      const room = MAX_SHORTCUTS - cur.length;
      if (room <= 0) return setTool({ kind: "msg", text: `Ya hay ${MAX_SHORTCUTS} accesos en la barra: quita uno (clic derecho sobre él) para poner otro.`, ok: false });
      const made: BarShortcut[] = [];
      let err = "";
      for (const p of paths) {
        if (made.length >= room) break;
        if ([...cur, ...made].some((x) => x.target.toLowerCase() === p.toLowerCase())) {
          err ||= "Eso ya está en la barra.";
          continue;
        }
        try {
          made.push(await barApi.shortcutFromPath(p));
        } catch (e) {
          err = String(e);
        }
      }
      if (!made.length) return setTool({ kind: "msg", text: err || "Eso no se puede poner en la barra.", ok: false });
      try {
        await saveShortcuts([...cur, ...made]);
      } catch (e) {
        return setTool({ kind: "msg", text: `No se pudo guardar: ${String(e)}`, ok: false });
      }
      const left = paths.length - made.length;
      const more = left > 0 && made.length >= room ? ` No caben más de ${MAX_SHORTCUTS}.` : "";
      setTool({ kind: "msg", text: `${made.length === 1 ? `«${made[0].name}» ya está en la barra.` : `${made.length} accesos nuevos en la barra.`} Con clic derecho se quita.${more}`, ok: true });
    },
    [setTool, saveShortcuts],
  );
  const openShortcut = (sc: BarShortcut, i: number) => {
    showTip(null);
    lastToolRef.current = `s:${i}`;
    barApi.openShortcut(sc).then(
      () => setTool(null),
      (e) => setTool({ kind: "msg", text: String(e), ok: false }),
    );
  };

  useEffect(() => {
    // La herramienta bajo el punto (en píxeles físicos de la ventana, como los da Windows).
    const toolAt = (x: number, y: number): DropTarget | null => {
      const el = document.elementFromPoint(x / window.devicePixelRatio, y / window.devicePixelRatio);
      const t = el?.closest?.("[data-tool]")?.getAttribute("data-tool");
      return isDropTarget(t) ? t : null;
    };
    const un = getCurrentWebview().onDragDropEvent((e) => {
      const p = e.payload;
      if (p.type === "enter" || p.type === "over") {
        setDropping(true);
        if (!openRef.current) layout(true);
        const t = toolAt(p.position.x, p.position.y);
        setDropTool(t);
        showTip(t);
      } else if (p.type === "leave") {
        setDropping(false);
        setDropTool(null);
        showTip(null);
        if (openRef.current) hideRef.current();
      } else if (p.type === "drop") {
        setDropping(false);
        setDropTool(null);
        showTip(null);
        const first = p.paths[0];
        if (!first) return;
        const t = toolAt(p.position.x, p.position.y);
        if (!t) return setTool({ kind: "file", path: first });
        if (t === "edit") return void addShortcuts(p.paths);
        lastToolRef.current = t;
        barApi.drop(t, first).then(
          (text) => setTool({ kind: "msg", text: p.paths.length > 1 ? `${text} (solo el primero de ${p.paths.length})` : text, ok: true }),
          (err) => setTool({ kind: "msg", text: String(err), ok: false }),
        );
      }
    });
    return () => void un.then((f) => f(), () => {});
  }, [setTool, layout, showTip, addShortcuts]);

  // V5: los avisos de los iconos, cada minuto mientras la barra está despierta (dormida no se pregunta nada) y solo si
  // lleva la impresora o la velocidad. Lee el spooler y, si Windows dice que no hay internet, una conexión de prueba.
  const watchAlerts = tools.includes("printer") || tools.includes("speed");
  useEffect(() => {
    if (!watchAlerts) return setAlerts({ printer: null, offline: false });
    let alive = true;
    const check = () => {
      if (sleeping.current) return;
      barApi.alerts().then((a) => alive && setAlerts(a), () => {});
    };
    const first = window.setTimeout(check, 3000);
    const every = window.setInterval(check, 60_000);
    return () => {
      alive = false;
      window.clearTimeout(first);
      window.clearInterval(every);
    };
  }, [watchAlerts]);

  // M2: con el ratón quieto en la pestaña (o en la línea del borde) el rato de Ajustes, sale la barra. Solo con clic: nada.
  const hoverOpen = (line: boolean) => {
    window.clearTimeout(edgeTimer.current);
    const ms = barHoverMs(line);
    if (!ms) return;
    edgeTimer.current = window.setTimeout(() => {
      if (openRef.current || asideRef.current) return;
      layout(true);
      hideRef.current();
    }, ms);
  };

  // Se esconde sola a los 5 s sin el ratón, salvo con algo a la vista o grabando.
  // (Con «Pegada al borde», a los 600 ms de sacar el ratón de la barra.)
  const scheduleHide = useCallback(
    (ms: number = HIDE_AFTER_MS) => {
      window.clearTimeout(hideTimer.current);
      hideTimer.current = window.setTimeout(() => {
        if (Date.now() - openedAt.current < GRACE_MS || toolRef.current || panelRef.current || holdOpenRef.current) return scheduleHide(ms);
        // Dónde está el ratón se le pregunta a Windows, no a los avisos del navegador: no llegan si la ventana creció
        // bajo el ratón (la flecha), si se arrastra un archivo o si el ratón sale de golpe. Sin respuesta, los avisos.
        void rocketApi.cursorInside(BUBBLE * zoom).then(
          (over) => {
            if (over) scheduleHide(ms);
            else if (!toolRef.current && !panelRef.current) layout(false);
          },
          () => (inside.current ? scheduleHide(ms) : layout(false)),
        );
      }, ms);
    },
    [layout, panelRef, zoom],
  );
  // Lo que la mantiene abierta, de ahora (la cuenta se programó antes): optimizando, grabando o arrastrando un archivo.
  const holdOpenRef = useRef(false);
  holdOpenRef.current = r.phase === "working" || recSecs !== null || dropping;

  const toggle = useCallback(() => {
    if (openRef.current && !toolRef.current && !panelRef.current) layout(false);
    else {
      layout(true);
      scheduleHide();
    }
  }, [layout, panelRef, scheduleHide]);

  useEffect(() => {
    document.documentElement.style.background = "transparent";
    document.body.style.background = "transparent";
    (document.body.style as CSSStyleDeclaration & { zoom: string }).zoom = String(zoom);
    // AdminOps se abre sin elevar: lo que cuenta es si el USUARIO es administrador del equipo (su token, también por
    // un grupo del dominio), no si esta ventana lo es.
    const profileP = barApi.profile().catch(() => ({ admin: true, userTools: null }));
    void profileP.then((p) => {
      adminRef.current = p.admin;
      setAdmin(p.admin);
      if (!p.admin) setUpdate(null);
      loadBarShortcuts(p.admin).then(setShortcuts, () => {});
    });
    const known = (list: string[]) => list.filter((t): t is BarTool => (BAR_TOOLS as readonly string[]).includes(t));
    workApi
      .settings()
      .then(async (s) => {
        // Tema y «Sacarla con el ratón» de Ajustes (en el archivo de ajustes: la barra aparte de modo técnico tiene
        // otro webview). Al cambiarlos, la barra se vuelve a abrir y pasa por aquí.
        setBarThemeMode(s.rocketTheme ?? "auto");
        setBarHover(s.rocketHover ?? "auto");
        applyTheme(barTheme());
        // «Pegada al borde»: la tira fina en vez de la pestaña (la ventana se encoge a ella).
        if (!!s.rocketEdge !== edgeRef.current) {
          edgeRef.current = !!s.rocketEdge;
          setEdge(edgeRef.current);
          layout(openRef.current);
        }
        // Lo que personalizó él con el lápiz (sus ajustes son suyos: cada usuario tiene los suyos).
        if (s.rocketTools) return setTools(known(s.rocketTools));
        // Sin elegir: un usuario que no es administrador lleva la barra que el técnico eligió para este equipo, o
        // la de fábrica para usuarios.
        const p = await profileP;
        if (!p.admin) setTools(p.userTools ? known(p.userTools) : USER_TOOLS);
      })
      .catch(() => {});
    faultRecApi
      .status()
      .then((s) => setRecSecs(s.recording ? s.secs : null))
      .catch(() => {});
    diagApi
      .latest()
      .then((l) => setFixDot(!!l?.findings.some((f) => f.severity === "warn" || f.severity === "bad")))
      .catch(() => {});
    rocketApi.dockState().then((d) => d && setRight(d === "right"), () => {});
    const checkUpdate = () =>
      appcareApi
        .checkUpdate()
        .then((u) => setUpdate(adminRef.current && u.newer && u.installable ? { latest: updateLabel(u), size: u.size } : null))
        .catch(() => {});
    const firstCheck = window.setTimeout(checkUpdate, 20_000);
    const everyCheck = window.setInterval(checkUpdate, 6 * 3600_000);
    toolsApi
      .speedHistory()
      .then((h) => h.length && setLastSpeed(Math.round(h[h.length - 1].downloadMbps)))
      .catch(() => {});
    layout(false);
    const offs = [
      listen(BAR_EVENT, () => toggle()),
      // Se conectó o quitó la base o un monitor: el cohete ya está en su sitio nuevo; la barra se recoge allí.
      listen("rocket://screens", () => {
        setTool(null);
        setPanel(null);
        layout(false);
      }),
      // Ctrl+Alt+Mayús+número: abre la barra y la herramienta de ese puesto.
      listen<number>(BAR_TOOL_EVENT, (e) => {
        const t = toolsRef.current[e.payload];
        if (!t) return;
        layout(true);
        void runRef.current(t);
        hideRef.current();
      }),
      listen<"left" | "right" | null>(ROCKET_DOCK_EVENT, (e) => e.payload && setRight(e.payload === "right")),
      // M3: el ratón va a la X de una ventana maximizada y la pestaña la tapa: se aparta (y vuelve).
      listen<boolean>(ROCKET_ASIDE_EVENT, (e) => {
        asideRef.current = e.payload;
        setAside(e.payload);
        // Iba a salir por el ratón en la pestaña, pero el ratón sigue hacia la X: no sale.
        if (e.payload) window.clearTimeout(edgeTimer.current);
        if (!openRef.current) layout(false);
      }),
      listen<number>(FAULTREC_TICK_EVENT, (e) => setRecSecs(e.payload)),
      // Pausar y seguir (desde aquí, desde la píldora o desde AdminOps): el panel de controles lo refleja.
      listen<boolean>(FAULTREC_PAUSED_EVENT, (e) => toolRef.current?.kind === "recctl" && setTool({ ...toolRef.current, paused: e.payload })),
      listen<boolean>(FAULTREC_DRAW_EVENT, (e) => toolRef.current?.kind === "recctl" && setTool({ ...toolRef.current, drawing: e.payload })),
      listen<boolean>(FAULTREC_CAMERA_EVENT, (e) => toolRef.current?.kind === "recctl" && setTool({ ...toolRef.current, camera: e.payload })),
      // Una marca puesta con Ctrl+Alt+M: se confirma en el panel de controles, si está abierto.
      listen<number>(FAULTREC_MARKED_EVENT, (e) => toolRef.current?.kind === "recctl" && setTool({ ...toolRef.current, msg: `Marca puesta en ${clock(e.payload)}` })),
      // El reinicio de esta noche no se hizo (el equipo estaba suspendido a esa hora).
      listen("rocketbar://restart-skipped", () => {
        layout(true);
        setTool({ kind: "msg", text: "No se reinició esta noche: el equipo estaba suspendido a esa hora. Se puede volver a programar.", ok: false });
      }),
      listen<FaultRecDone>(FAULTREC_DONE_EVENT, (e) => {
        setRecSecs(null);
        const id = e.payload.id;
        if (!id || e.payload.replay) return;
        layout(true);
        setTool({ kind: "recdone", id, thumb: null, secs: null });
        faultRecApi.thumb(id).then((thumb) => toolRef.current?.kind === "recdone" && setTool({ ...toolRef.current, thumb }), () => {});
        faultRecApi.get(id).then((d) => toolRef.current?.kind === "recdone" && setTool({ ...toolRef.current, secs: Math.round(d.meta.secs) }), () => {});
      }),
    ];
    const custom = () => {
      const now = toolsRef.current;
      setTool({ kind: "custom", list: [...now.map((id) => ({ id, on: true })), ...BAR_TOOLS.filter((t) => !now.includes(t)).map((id) => ({ id, on: false }))], sc: shortcutsRef.current.length });
    };
    window.addEventListener("rocket:custom", custom);
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      const cur = toolRef.current;
      // Midiendo la velocidad, Esc corta la descarga (el panel se queda con «Medir otra vez»); otro Esc lo cierra.
      if (cur?.kind === "speed" && speedStore.get().running) return speedStore.stop();
      if (cur) {
        setTool(null);
        // El menú de una herramienta devuelve el foco a su botón (se abrió con el teclado o con el ratón).
        if (cur.kind === "menu") window.setTimeout(() => btnRefs.current[cur.tool]?.focus(), 0);
      } else if (panelRef.current) setPanel(null);
      else layout(false);
    };
    // El menú de una herramienta se cierra al pulsar fuera de él (o en otra herramienta, que abre el suyo).
    const outside = (e: PointerEvent) => {
      if (toolRef.current?.kind === "menu" && !(e.target as Element | null)?.closest?.(".rk-panel")) setTool(null);
    };
    const blur = () => {
      if (toolRef.current?.kind === "menu") setTool(null);
    };
    window.addEventListener("keydown", key);
    window.addEventListener("pointerdown", outside, true);
    window.addEventListener("blur", blur);
    return () => {
      window.clearTimeout(edgeTimer.current);
      window.clearTimeout(sleepTimer.current);
      window.clearTimeout(pressTimer.current);
      window.removeEventListener("pointerdown", outside, true);
      window.removeEventListener("blur", blur);
      window.clearTimeout(firstCheck);
      window.clearInterval(everyCheck);
      offs.forEach((o) => void o.then((f) => f()));
      window.removeEventListener("rocket:custom", custom);
      window.removeEventListener("keydown", key);
    };
    // Una sola vez al montar: los manejadores leen por refs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Cambió el alto de la barra (otra lista al guardar Personalizar, o salió la flecha de actualizar): abierta,
  // la ventana se ajusta ya, sin esperar a que se esconda y vuelva a salir.
  useEffect(() => {
    if (openRef.current) layout(true);
  }, [barH, layout]);

  const press = usePress({
    // Escondida, tocar el cohete saca la barra; abierta, despega.
    tap: () => (openRef.current ? void r.launch() : toggle()),
    hold: () => (openRef.current ? r.deep() : toggle()),
    pressing: (on) => setHolding(on && openRef.current),
    // Se mueve escondida: al soltarla se pega al borde más cercano, a esa altura.
    drag: () => {
      if (openRef.current) return;
      void getCurrentWindow().startDragging().catch(logQuietly("RocketBar.drag"));
    },
  });
  // Arrastrar abierta: por el agarre. Se recoge y se arrastra el cohete.
  const grip = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    setTool(null);
    setPanel(null);
    layout(false);
    window.setTimeout(() => void getCurrentWindow().startDragging().catch(logQuietly("RocketBar.grip")), 120);
  };

  /** Lo que hace cada opción del clic derecho de una herramienta. */
  const option = async (t: BarTool, o: string) => {
    lastToolRef.current = t;
    try {
      if (o === "remove") {
        // «Quitar de la barra»: lo mismo que desmarcarla en Personalizar, sin abrirlo.
        const next = toolsRef.current.filter((x) => x !== t);
        const cur = await workApi.settings();
        await workApi.saveSettings({ ...cur, rocketTools: next });
        setTools(next);
      } else if (o === "custom") window.dispatchEvent(new Event("rocket:custom"));
      else if (t === "rec" && o === "now") await faultRecApi.start(null, { input: false, mic: false, systemAudio: false });
      else if (t === "rec" && o === "window") {
        const windows = await faultRecApi.windows();
        setTool({ kind: "rec", windows: windows.slice(0, 5), mic: false, system: false, camera: false });
      } else if (t === "rec" && o === "region") {
        // El panel de grabar espera la zona dibujada (ToolSide escucha FAULTREC_REGION_EVENT mientras está abierto).
        setTool({ kind: "rec", windows: null, mic: false, system: false, camera: false });
        await faultRecApi.pickRegion(null);
      } else if (t === "rec" && o === "camera") {
        await faultRecApi.start(null, { input: false, mic: false, systemAudio: false });
        await faultRecApi.camera(true);
      } else if (t === "speed" && o === "history") setTool({ kind: "speed", history: await toolsApi.speedHistory() });
      else if (t === "note" && o === "all") {
        // Sin administrador no se abre AdminOps entera (pide credenciales): las notas, aquí al lado.
        if (!adminRef.current) {
          setTool({ kind: "notes", notes: null });
          const notes = await notesApi.list();
          if (toolRef.current?.kind === "notes") setTool({ kind: "notes", notes });
          return;
        }
        try {
          localStorage.setItem("adminops.knowledge.tab", "notebook");
        } catch {
          /* sin almacenamiento */
        }
        await rocketApi.openMain();
        await emit("tray-action", "notebook");
      }
      else if (t === "mon" && o === "glance") setTool({ kind: "glance" });
      else if (t === "card" && o === "copy") {
        const s = await sheetApi.get();
        await navigator.clipboard.writeText([`Equipo: ${s.host}`, `IP: ${s.ip}`, `Usuario: ${s.user}`, `Número de serie: ${s.serial}`, `Modelo: ${s.manufacturer} ${s.model}`].join("\n"));
        setTool({ kind: "msg", text: "Datos del equipo copiados", ok: true });
      } else if (t === "mail" && o === "open") await barApi.openComm("outlook");
      else if (t === "screens" && (o === "clone" || o === "extend")) {
        await barApi.displayMode(o);
        setTool({ kind: "msg", text: o === "clone" ? "Pantallas duplicadas" : "Escritorio extendido", ok: true });
      } else if (t === "wifi" && o === "reconnect") setTool({ kind: "msg", text: await barApi.wifiReconnect(), ok: true });
      else if (t === "folders" && (o === "desktop" || o === "downloads")) await barApi.openFolder(o);
      else if (t === "cmd" && (o === "cmd-admin" || o === "powershell")) await barApi.console(o);
      else if (t === "restart" && o === "tonight") {
        const r = await barApi.restart("tonight");
        setTool({ kind: "msg", text: r.tonight ? `Se reiniciará a las ${new Date(r.tonight * 1000).toLocaleTimeString("es", { hour: "2-digit", minute: "2-digit" })}. Deja AdminOps abierto.` : "Programado", ok: true });
      }
      else await run(t);
    } catch (e) {
      setTool({ kind: "msg", text: String(e), ok: false });
    }
  };
  /** Mide y apunta la cifra en la insignia del botón; la medición sigue aunque se cierre el panel. */
  const measureSpeed = async () => {
    const result = await speedStore.start();
    if (result) setLastSpeed(Math.round(result.downloadMbps));
  };
  /** «Medir otra vez» desde el propio panel (no pasa por `run`, que con el panel abierto lo cerraría). */
  const speedAgain = async () => {
    if (busyRef.current.has("speed") || speedStore.get().running) return;
    busyRef.current.add("speed");
    liveRef.current.speed = { kind: "speed" };
    try {
      await measureSpeed();
    } finally {
      busyRef.current.delete("speed");
      delete liveRef.current.speed;
    }
  };
  const openMenu = (t: BarTool) => {
    lastToolRef.current = t;
    setTool({ kind: "menu", tool: t });
  };
  const run = async (t: BarTool) => {
    lastToolRef.current = t;
    const cur = toolRef.current;
    // ¿El panel abierto es el de esta herramienta?
    const own =
      !!cur &&
      (cur.kind === "extra" ? cur.tool === t : t === "rec" ? cur.kind === "rec" || cur.kind === "recctl" : t === "help" ? cur.kind === "msg" && helpOwnRef.current : cur.kind === t);
    // Trabajando (midiendo, leyendo, abriendo): otro toque no la vuelve a empezar ni la cierra. Si su panel se cerró
    // mientras tanto, vuelve a verse tal como va.
    if (busyRef.current.has(t)) {
      const back = liveRef.current[t];
      if ((!own || (cur?.kind === "speed" && cur.history)) && back) setTool(back);
      return;
    }
    // Terminada y con su panel abierto: otro toque lo cierra.
    if (own) {
      setTool(null);
      return;
    }
    busyRef.current.add(t);
    helpOwnRef.current = false;
    try {
      if (t === "rec") {
        // Grabando, el botón abre los controles (pausar, marcar, parar) en vez de parar de golpe.
        if (recSecs !== null) {
          const s = await faultRecApi.status().catch(() => null);
          setTool({ kind: "recctl", paused: !!s?.paused, drawing: !!s?.drawing, camera: !!s?.camera });
        } else setTool({ kind: "rec", windows: null, mic: false, system: false, camera: false });
      } else if (t === "clip") await barApi.screenClip();
      else if (t === "note") await noteApi.open();
      else if (t === "mon") await workApi.miniMonitor();
      else if (t === "fix") {
        liveRef.current.fix = { kind: "fix", fixes: null };
        setTool({ kind: "fix", fixes: null });
        const fixes = await barApi.fixes();
        if (toolRef.current?.kind === "fix") setTool({ kind: "fix", fixes });
      } else if (t === "teams" || t === "mail") await barApi.openComm(t);
      else if (t === "app") await rocketApi.openMain();
      else if (t === "lock") await barApi.lock();
      else if (t === "cmd") await barApi.console("cmd");
      else if (isExtra(t)) setTool({ kind: "extra", tool: t });
      else if (t === "help") {
        liveRef.current.help = { kind: "msg", text: "Abriendo Asistencia rápida…", ok: true };
        setTool(liveRef.current.help);
        helpOwnRef.current = true;
        const text = await barApi.quickAssist();
        setTool({ kind: "msg", text, ok: true });
        helpOwnRef.current = true;
      }
      else if (t === "speed") {
        liveRef.current.speed = { kind: "speed" };
        setTool(liveRef.current.speed);
        // Terminó con el panel cerrado: se enseña lo que salió en vez de empezar otra. Si no, mide.
        const sp = speedStore.get();
        if (!sp.running && !sp.unseen) await measureSpeed();
        else if (!sp.running) speedStore.seen();
      } else if (t === "card") {
        liveRef.current.card = { kind: "card", rows: null };
        setTool(liveRef.current.card);
        // Lo último guardado, al instante; mientras, se vuelve a leer.
        const saved = await sheetApi.cached().catch(() => null);
        if (saved && toolRef.current?.kind === "card" && toolRef.current.rows === null) {
          const quick = cardRows(saved.sheet, "", null, null, { printer: "", antivirus: "", lastUpdate: "" }).filter(([, v]) => v);
          if (quick.length) setTool({ kind: "card", rows: quick, since: saved.at });
        }
        const s = await sheetApi.get();
        // La IP pública se pregunta ahora (la de la última prueba de velocidad puede ser de otra red).
        const [net, live, pub, extra] = await Promise.all([
          barApi.network().catch(() => ""),
          api.liveMetrics().catch(() => null),
          lanApi.publicIp().catch(() => null),
          barApi.ticketExtras().catch(() => ({ printer: "", antivirus: "", lastUpdate: "" })),
        ]);
        const rows = cardRows(s, net, live, pub?.ip ?? null, extra);
        if (toolRef.current?.kind === "card") setTool({ kind: "card", rows: rows.filter(([, v]) => v) });
      }
    } catch (e) {
      setTool({ kind: "msg", text: String(e), ok: false });
    } finally {
      busyRef.current.delete(t);
      delete liveRef.current[t];
    }
  };
  // Los atajos (manejador creado al montar) usan el `run` de ahora, con el estado de ahora.
  runRef.current = run;
  hideRef.current = scheduleHide;

  // A la altura del botón de su herramienta; si ahí no cabe, sube lo justo para entrar en la barra.
  useLayoutEffect(() => {
    if (!tool || !rowRef.current) return setPanelTop(0);
    const owner = ownerOf(tool, lastToolRef.current);
    const el = owner ? btnRefs.current[owner] : null;
    if (!el) return setPanelTop(0);
    const y = (el.getBoundingClientRect().top - rowRef.current.getBoundingClientRect().top) / zoom;
    setPanelTop(Math.max(0, Math.min(Math.round(y), barH - toolPanelH(tool))));
  }, [tool, barH, zoom]);

  const trackInside = (over: boolean) => {
    if (over === inside.current) return;
    inside.current = over;
    // Al entrar no se para la cuenta: al cumplirse mira dónde está el ratón y, si sigue en la barra, vuelve a contar
    // (si el aviso de «salió» no llega, la barra no se queda abierta para siempre). Al salir, cuenta desde cero.
    if (!over && openRef.current) scheduleHide(edgeRef.current ? EDGE_HIDE_MS : HIDE_AFTER_MS);
  };

  const tucked = !open;
  const memBadge = r.mem !== null && r.mem >= 80 ? `${r.mem}%` : null;
  const side = right ? "left" : "right";
  return (
    <div
      ref={rowRef}
      className={`relative flex h-screen w-screen select-none items-start ${right ? "flex-row-reverse" : ""} ${dropping && !dropTool ? "rounded-xl ring-2 ring-neon ring-inset" : ""}`}
      title={dropping && !dropTool ? "Suéltalo: te digo qué le pasa" : undefined}
      // Dentro es sobre la barra, la etiqueta o un panel; lo vacío de la ventana (el sitio de la etiqueta) es fuera.
      onPointerEnter={(e) => trackInside(e.target !== e.currentTarget)}
      onPointerMove={(e) => trackInside(e.target !== e.currentTarget)}
      onPointerLeave={() => trackInside(false)}
      // Un clic en lo vacío, como fuera de un menú: se cierra.
      onPointerDown={(e) => {
        if (e.target !== e.currentTarget || !openRef.current) return;
        // Personalizar (cambios sin guardar), la medición de velocidad o los controles de la grabación no se cierran así.
        const k = toolRef.current?.kind;
        if (k === "custom" || k === "speed" || k === "recctl" || k === "rec") return;
        setTool(null);
        setPanel(null);
        layout(false);
      }}
    >
      {tucked && (edge || aside) && (
        // «Pegada al borde» (o apartada de la X de la ventana de delante, M3): una tira de 4 px del
        // color de acento. Con el ratón encima un momento sale la barra (M2); la ventana mide lo mismo que la tira, así
        // que el resto del borde de la pantalla sigue siendo de los demás programas.
        <button
          type="button"
          className="block shrink-0 cursor-pointer"
          style={{ width: EDGE_W, height: TAB_H, background: "var(--color-neon)", borderRadius: right ? "3px 0 0 3px" : "0 3px 3px 0" }}
          aria-label="Sacar la barra de AdminOps"
          title="Sacar la barra (Ctrl+Alt+T)"
          onPointerDown={press}
          // Apartada (M3), el ratón va a la X de la ventana de debajo: ahí solo sale con clic.
          onPointerEnter={() => !aside && hoverOpen(edge)}
          onPointerLeave={() => window.clearTimeout(edgeTimer.current)}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              toggle();
            }
          }}
        />
      )}
      {tucked && !edge && !aside && (
        <button
          type="button"
          className={`rkb-tab ${right ? "rkb-tab-r" : "rkb-tab-l"}`}
          aria-label="Sacar la barra de AdminOps"
          title="Sacar la barra (Ctrl+Alt+T)"
          onPointerDown={press}
          // M2: basta con dejar el ratón en la pestaña (en el borde de la pantalla) un momento.
          onPointerEnter={() => hoverOpen(false)}
          onPointerLeave={() => window.clearTimeout(edgeTimer.current)}
        >
          {right ? <ChevronLeft size={16} /> : <ChevronRight size={16} />}
        </button>
      )}
      {!tucked && (
      <div className={`rkb-col ${right ? "rkb-right" : "rkb-left"}`}>
        <div
          className="relative"
          // Con el ratón quieto 600 ms sobre el cohete (también si ya estaba encima al abrir la barra).
          onPointerMove={() => {
            if (!openRef.current || toolRef.current || panelRef.current) return;
            window.clearTimeout(glanceTimer.current);
            glanceTimer.current = window.setTimeout(() => {
              if (!toolRef.current && !panelRef.current && openRef.current) setTool({ kind: "glance" });
            }, 600);
          }}
          onPointerDown={() => {
            window.clearTimeout(glanceTimer.current);
            if (toolRef.current?.kind === "glance") setTool(null);
          }}
          onPointerLeave={() => {
            window.clearTimeout(glanceTimer.current);
            if (toolRef.current?.kind === "glance") setTool(null);
          }}
        >
          <button {...bubbleProps(r, press)} title={tucked ? "Sacar la barra (Ctrl+Alt+T)" : undefined}>
            <RocketBubble phase={r.phase} mem={r.mem} hung={!!r.hung} pulse={r.high && r.phase === "idle"} holding={holding} />
          </button>
          {memBadge && !tucked && <span className="rkb-badge">{memBadge}</span>}
        </div>
        {!tucked && (
          <>
            <button type="button" className="rkb-grip" title="Arrastrar para moverla" onPointerDown={grip}>
              <GripHorizontal size={14} />
            </button>
            {update && admin && (
              <button type="button" className="rkb-btn rkb-update" aria-label={`Actualizar a la ${update.latest}`} title={`Versión ${update.latest} lista: actualizar ahora`} onClick={() => setTool({ kind: "update", latest: update.latest, size: update.size, state: "ask" })}>
                <ArrowDownToLine size={17} />
              </button>
            )}
            <div className="rkb-tools" style={{ maxHeight: toolsH }}>
            {tools.map((t, i) => (
              <Fragment key={t}>
              {sepBefore(tools, i) && <div className="rkb-sep" aria-hidden />}
              <button
                type="button"
                data-tool={t}
                className={`rkb-btn ${t === "rec" && recSecs !== null ? "rkb-on" : ""} ${dropTool === t ? "rkb-drop" : ""}`}
                aria-label={LABEL[t]}
                ref={(el) => {
                  btnRefs.current[t] = el;
                }}
                // V3: su nombre y su atajo al lado, al instante (no el aviso de Windows, que tarda y sale pequeño).
                onPointerEnter={() => showTip(t)}
                onFocus={() => showTip(t)}
                onBlur={() => showTip(null)}
                // Mantener pulsada la herramienta (500 ms) abre su menú, y ese clic no la ejecuta.
                onPointerDown={(e) => {
                  if (e.button !== 0) return;
                  pressFired.current = false;
                  pressStart.current = { x: e.clientX, y: e.clientY };
                  window.clearTimeout(pressTimer.current);
                  pressTimer.current = window.setTimeout(() => {
                    pressFired.current = true;
                    openMenu(t);
                  }, LONG_PRESS_MS);
                }}
                onPointerMove={(e) => {
                  if (Math.hypot(e.clientX - pressStart.current.x, e.clientY - pressStart.current.y) > 6) window.clearTimeout(pressTimer.current);
                }}
                onPointerUp={() => window.clearTimeout(pressTimer.current)}
                onPointerLeave={() => {
                  window.clearTimeout(pressTimer.current);
                  // Un momento antes de quitarla: de una herramienta a la de al lado no parpadea.
                  window.clearTimeout(tipTimer.current);
                  tipTimer.current = window.setTimeout(() => showTip(null), 120);
                }}
                onPointerCancel={() => window.clearTimeout(pressTimer.current)}
                onClick={() => {
                  showTip(null);
                  if (pressFired.current) {
                    pressFired.current = false;
                    return;
                  }
                  void run(t);
                }}
                onContextMenu={(e) => {
                  e.preventDefault();
                  window.clearTimeout(pressTimer.current);
                  openMenu(t);
                }}
                // Con el teclado: la tecla Menú o Mayús+F10 sobre el botón con foco.
                onKeyDown={(e) => {
                  if (e.key === "ContextMenu" || (e.shiftKey && e.key === "F10")) {
                    e.preventDefault();
                    openMenu(t);
                  }
                }}
              >
                {icon(t, t === "rec" && recSecs !== null)}
                {t === "speed" && <SpeedRing />}
                {t === "rec" && recSecs !== null && <span className="rkb-badge rkb-rec rkb-blink">{pillText(recSecs).replace(/^.*?(\d+:\d+).*$/, "$1")}</span>}
                {t === "fix" && fixDot && <span className="rkb-dot" />}
                {/* V5: sin internet, el punto rojo en vez de la última medida. */}
                {t === "speed" && alerts.offline && <span className="rkb-dot rkb-dot-bad" />}
                {t === "speed" && !alerts.offline && lastSpeed !== null && <span className="rkb-badge rkb-ok">{lastSpeed}</span>}
                {t === "printer" && alerts.printer && <span className="rkb-dot" />}
              </button>
              </Fragment>
            ))}
            {shortcuts.length > 0 && <div className="rkb-sep" aria-hidden />}
            {shortcuts.map((sc, i) => (
              <button
                key={`s:${i}:${sc.target}`}
                type="button"
                data-tool={`s:${i}`}
                className="rkb-btn"
                aria-label={sc.name}
                ref={(el) => {
                  btnRefs.current[`s:${i}`] = el;
                }}
                onPointerEnter={() => showTip(`s:${i}`)}
                onFocus={() => showTip(`s:${i}`)}
                onBlur={() => showTip(null)}
                onPointerLeave={() => {
                  window.clearTimeout(tipTimer.current);
                  tipTimer.current = window.setTimeout(() => showTip(null), 120);
                }}
                onClick={() => openShortcut(sc, i)}
                onContextMenu={(e) => {
                  e.preventDefault();
                  showTip(null);
                  lastToolRef.current = `s:${i}`;
                  setTool({ kind: "scmenu", i });
                }}
                onKeyDown={(e) => {
                  if (e.key === "ContextMenu" || (e.shiftKey && e.key === "F10")) {
                    e.preventDefault();
                    setTool({ kind: "scmenu", i });
                  }
                }}
              >
                <ScIcon s={sc} />
              </button>
            ))}
            </div>
            {/* El lápiz: Personalizar y, soltando encima un programa, una carpeta o una web, un acceso nuevo (M5). */}
            <button
              type="button"
              data-tool="edit"
              className={`rkb-btn rkb-edit ${dropTool === "edit" ? "rkb-drop" : ""}`}
              aria-label="Personalizar la barra"
              ref={(el) => {
                btnRefs.current.edit = el;
              }}
              onPointerEnter={() => showTip("edit")}
              onPointerLeave={() => {
                window.clearTimeout(tipTimer.current);
                tipTimer.current = window.setTimeout(() => showTip(null), 120);
              }}
              onClick={() => {
                showTip(null);
                window.dispatchEvent(new Event("rocket:custom"));
              }}
            >
              <Pencil size={15} />
            </button>
            {/* Esconderla a mano (además de sola a los 5 s y Ctrl+Alt+T): la flecha apunta al borde donde se guarda. */}
            <button
              type="button"
              className="rkb-btn rkb-hide"
              aria-label="Esconder la barra"
              title="Esconder la barra (Ctrl+Alt+T)"
              onClick={() => {
                setTool(null);
                setPanel(null);
                layout(false);
              }}
            >
              {right ? <ChevronRight size={17} /> : <ChevronLeft size={17} />}
            </button>
          </>
        )}
      </div>
      )}
      {tip && !tool && !r.panel && (
        <div className={`rkb-tip2 ${right ? "rkb-tip2-l" : "rkb-tip2-r"}`} style={{ top: tip.top + 18, [right ? "right" : "left"]: BUBBLE + 6 }} role="tooltip">
          {dropTool === tip.t ? (
            <b>{DROP_TARGET_TEXT[dropTool]}</b>
          ) : tip.t === "edit" ? (
            <>
              <b>Personalizar la barra</b>
              <small>Suelta aquí un programa, una carpeta o una web para tenerlo a mano</small>
            </>
          ) : tip.t.startsWith("s:") ? (
            (() => {
              const sc = shortcuts[Number(tip.t.slice(2))];
              return (
                sc && (
                  <>
                    <b>{sc.name}</b>
                    <small>{tail(sc.kind === "web" ? sc.target.replace(/^https?:\/\//i, "") : friendlyPath(sc.target))}</small>
                  </>
                )
              );
            })()
          ) : (
            <>
              <b>{tip.t === "rec" && recSecs !== null ? "Controles de la grabación" : LABEL[tip.t as BarTool]}</b>
              {(() => {
                const i = tools.indexOf(tip.t as BarTool);
                const key = KEY[tip.t as BarTool] ?? (i >= 0 && i < 9 ? `Ctrl+Alt+Mayús+${i + 1}` : "");
                return key && <small>{key}</small>;
              })()}
              {tip.t === "printer" && alerts.printer && <em className="rkb-tip-warn">{alerts.printer}</em>}
              {tip.t === "speed" && alerts.offline && <em className="rkb-tip-bad">Sin internet en este momento</em>}
              {tip.t === "fix" && fixDot && <em className="rkb-tip-warn">Hay cosas por arreglar</em>}
              {tip.t === "rec" && recSecs !== null && <em className="rkb-tip-bad">Grabando · {clock(recSecs)}</em>}
            </>
          )}
        </div>
      )}
      {r.panel && <SidePanel panel={r.panel} side={side} inApp={false} setPanel={r.setPanel} act={r.act} ops={r.ops} />}
      {tool && (
        <div className="min-w-0 flex-1" style={{ marginTop: panelTop, maxWidth: 274 }}>
          <ToolSide tool={tool} recSecs={recSecs} side={side} setTool={setTool} tools={tools} setTools={setTools} shortcuts={shortcuts} onShortcuts={saveShortcuts} onOpenShortcut={openShortcut} onOption={(t, o) => void option(t, o)} onSpeedAgain={() => void speedAgain()} />
        </div>
      )}
    </div>
  );
}

/** M4: lo que ocupa en el menú la tira de lo último (título, dos filas de tres miniaturas y la ayuda). */
const RECENT_H = 158;

/**
 * M4: las últimas seis capturas o grabaciones, en miniatura, arriba del menú de Captura y de Grabar. Se arrastran a
 * un correo, a Teams o a un ticket (el arrastre del Explorador, lanzado desde aquí); un clic la copia.
 */
function RecentStrip({ kind }: { kind: "clip" | "rec" }) {
  const [list, setList] = useState<BarRecent[] | null>(null);
  const [msg, setMsg] = useState<{ text: string; ok: boolean } | null>(null);
  const press = useRef<{ x: number; y: number; id: string; dragged: boolean } | null>(null);
  useEffect(() => {
    let alive = true;
    barApi.recent(kind).then(
      (l) => alive && setList(l),
      () => alive && setList([]),
    );
    return () => {
      alive = false;
    };
  }, [kind]);
  const copy = (id: string) =>
    barApi.copyRecent(id).then(
      (text) => setMsg({ text, ok: true }),
      (e) => setMsg({ text: String(e), ok: false }),
    );
  const what = kind === "clip" ? "capturas" : "grabaciones";
  return (
    <div className="mb-1.5 border-b border-line-2 pb-1.5" style={{ height: RECENT_H - 8 }}>
      <div className="mb-1 text-[10.5px] text-mute">{kind === "clip" ? "Las últimas capturas" : "Las últimas grabaciones"}</div>
      {list === null ? (
        <div className="text-[11px] text-mute">Buscando…</div>
      ) : list.length === 0 ? (
        <div className="text-[11px] leading-[15px] text-mute">{kind === "clip" ? "Aún no hay capturas en la carpeta «Capturas de pantalla»." : "Aún no hay grabaciones."}</div>
      ) : (
        <div className="grid grid-cols-3 gap-1.5">
          {list.map((it) => (
            <button
              key={it.id}
              type="button"
              className="group relative h-[50px] overflow-hidden rounded-md border border-line-2 bg-void hover:border-neon"
              title={`${it.name} · arrástrala a un correo o a Teams; clic para copiarla`}
              aria-label={`${it.name}: clic para copiarla`}
              onPointerDown={(e) => {
                if (e.button === 0) press.current = { x: e.clientX, y: e.clientY, id: it.id, dragged: false };
              }}
              onPointerMove={(e) => {
                const p = press.current;
                if (!p || p.dragged || !(e.buttons & 1) || Math.hypot(e.clientX - p.x, e.clientY - p.y) < 6) return;
                p.dragged = true;
                barApi.dragOut(p.id).catch((err) => setMsg({ text: String(err), ok: false }));
              }}
              onClick={() => {
                const p = press.current;
                press.current = null;
                if (!p?.dragged) void copy(it.id);
              }}
            >
              {it.thumb ? <img src={it.thumb} alt="" draggable={false} className="h-full w-full object-cover" /> : <span className="text-[10px] text-mute">{it.name.split(".").pop()?.toUpperCase()}</span>}
            </button>
          ))}
        </div>
      )}
      <div className={`mt-1 truncate text-[10.5px] ${msg ? (msg.ok ? "text-ok" : "text-bad") : "text-mute"}`}>{msg ? msg.text : list?.length ? `Arrastra las ${what} a un correo o a Teams; clic para copiar` : ""}</div>
    </div>
  );
}

const btn = "rounded-md px-2 py-[4px] text-left text-[11.5px] font-medium text-ink transition-colors hover:bg-line-2 disabled:opacity-50";

/** Las opciones del clic derecho de cada herramienta: [id, texto]. «main» es lo mismo que un clic normal. */
const OPTIONS: Record<BarTool, [string, string][]> = {
  rec: [["now", "Toda la pantalla"], ["window", "Una ventana"], ["region", "Una zona"], ["camera", "Con la cámara en una esquina"], ["main", "Más opciones (voz, sonido)…"]],
  clip: [["main", "Recortar una zona"]],
  speed: [["main", "Medir ahora"], ["history", "Ver las mediciones anteriores"]],
  note: [["main", "Nota nueva"], ["all", "Ver todas"]],
  mon: [["main", "Abrir el mini monitor"], ["glance", "Vistazo aquí al lado"]],
  fix: [["main", "Ver los arreglos rápidos"]],
  card: [["main", "Ver los datos"], ["copy", "Copiar todo"]],
  help: [["main", "Abrir Asistencia rápida"]],
  teams: [["main", "Abrir Teams"]],
  mail: [["main", "Correo nuevo"], ["open", "Abrir Outlook"]],
  app: [["main", "Abrir AdminOps"]],
  contacts: [["main", "Buscar un contacto"]],
  printer: [["main", "Ver la impresora"]],
  screens: [["clone", "Duplicar (proyector)"], ["extend", "Extender"], ["main", "Más opciones…"]],
  wifi: [["main", "Ver la Wi-Fi y el Bluetooth"], ["reconnect", "Reconectar la Wi-Fi"]],
  keyboard: [["main", "Ver el teclado"]],
  folders: [["desktop", "Abrir el Escritorio"], ["downloads", "Abrir Descargas"], ["main", "Todas mis carpetas…"]],
  lock: [["main", "Bloquear ahora (Win+L)"]],
  restart: [["main", "Reiniciar…"], ["tonight", "Reiniciar esta noche"]],
  cmd: [["main", "Abrir CMD"], ["cmd-admin", "CMD como administrador"], ["powershell", "Abrir PowerShell"]],
};

function ToolSide({ tool, recSecs, side, setTool, tools, setTools, shortcuts, onShortcuts, onOpenShortcut, onOption, onSpeedAgain }: { tool: Exclude<ToolPanel, null>; recSecs: number | null; side: "left" | "right"; setTool: (t: ToolPanel) => void; tools: BarTool[]; setTools: (t: BarTool[]) => void; shortcuts: BarShortcut[]; onShortcuts: (next: BarShortcut[]) => Promise<void>; onOpenShortcut: (s: BarShortcut, i: number) => void; onOption: (t: BarTool, o: string) => void; onSpeedAgain: () => void }) {
  const base = `rk-panel ${side === "left" ? "rk-panel-left" : "rk-panel-right"}`;
  const drag = useRef<number | null>(null);
  // Personalizar: la web que se está escribiendo para añadirla como acceso.
  const [web, setWeb] = useState("");
  // Ordenar en «Personalizar»: soltar el botón en cualquier sitio termina el arrastre.
  useEffect(() => {
    const up = () => (drag.current = null);
    window.addEventListener("pointerup", up);
    return () => window.removeEventListener("pointerup", up);
  }, []);
  // Grabar una zona: la capa de dibujo responde con un aviso.
  useEffect(() => {
    if (tool.kind !== "rec") return;
    const off = listen<FaultRegionPicked>(FAULTREC_REGION_EVENT, (e) => {
      if (!e.payload.region) return;
      faultRecApi
        .start(e.payload.monitor, { region: e.payload.region, input: false, mic: tool.mic, systemAudio: tool.system })
        .then(
          () => {
            if (tool.camera) void faultRecApi.camera(true).catch(logQuietly("RocketBar.camera"));
            setTool(null);
          },
          (err) => setTool({ ...tool, msg: String(err) }),
        );
    });
    return () => void off.then((f) => f());
  }, [tool, setTool]);

  if (tool.kind === "rec") {
    const start = (opts: { window?: number }) =>
      faultRecApi.start(null, { window: opts.window ?? null, input: false, mic: tool.mic, systemAudio: tool.system }).then(
        () => {
          // Grabando una ventana la cámara no saldría en el vídeo: solo con la pantalla entera o una zona.
          if (tool.camera && opts.window == null) void faultRecApi.camera(true).catch(logQuietly("RocketBar.camera"));
          setTool(null);
        },
        (e) => setTool({ ...tool, msg: String(e) }),
      );
    return (
      <div className={base} role="menu">
        <div className="mb-1 text-[12px] font-semibold text-ink">Grabar pantalla</div>
        <button type="button" className={`${btn} block w-full`} onClick={() => void start({})}>
          Pantalla entera
        </button>
        <button
          type="button"
          className={`${btn} block w-full`}
          onClick={() =>
            faultRecApi.windows().then(
              (w) => setTool({ ...tool, windows: w.slice(0, 5) }),
              (e) => setTool({ ...tool, msg: String(e) }),
            )
          }
        >
          Una ventana…
        </button>
        {tool.windows?.map((w) => (
          <button key={w.id} type="button" className={`${btn} ml-3 block w-[calc(100%-12px)] truncate text-dim`} onClick={() => void start({ window: w.id })}>
            {w.title}
          </button>
        ))}
        <button type="button" className={`${btn} block w-full`} onClick={() => void faultRecApi.pickRegion(null).catch((e) => setTool({ ...tool, msg: String(e) }))}>
          Una zona (dibujarla)
        </button>
        <label className="mt-1 flex items-center gap-2 px-2 text-[11px] text-dim">
          <input type="checkbox" className="accent-neon" checked={tool.mic} onChange={(e) => setTool({ ...tool, mic: e.target.checked })} /> Con mi voz
        </label>
        <label className="flex items-center gap-2 px-2 text-[11px] text-dim">
          <input type="checkbox" className="accent-neon" checked={tool.system} onChange={(e) => setTool({ ...tool, system: e.target.checked })} /> Con el sonido del equipo
        </label>
        <label className="flex items-center gap-2 px-2 text-[11px] text-dim" title="Sale en el vídeo con la pantalla entera o una zona; no al grabar una ventana">
          <input type="checkbox" className="accent-neon" checked={tool.camera} onChange={(e) => setTool({ ...tool, camera: e.target.checked })} /> Con mi cámara en una esquina
        </label>
        {tool.msg && <div className="mt-1 text-[11px] text-bad">{tool.msg}</div>}
      </div>
    );
  }
  if (tool.kind === "recctl") {
    // Los controles de la grabación en marcha. «Parar» guarda y abre el panel «Grabación terminada».
    const act = (p: Promise<unknown>, ok?: string) => p.then(() => ok && setTool({ ...tool, msg: ok }), (e) => setTool({ ...tool, msg: String(e) }));
    return (
      <div className={base} role="dialog" aria-label="Controles de la grabación">
        <div className="mb-1 text-[12px] font-semibold text-ink">{tool.paused ? "En pausa" : "● Grabando"} {recSecs !== null ? clock(recSecs) : ""}</div>
        <div className="flex flex-wrap gap-1">
          <button type="button" className={btn} onClick={() => void (tool.paused ? faultRecApi.resume() : faultRecApi.pause()).then((s) => setTool({ ...tool, paused: !!s.paused, msg: undefined }), (e) => setTool({ ...tool, msg: String(e) }))}>
            {tool.paused ? "Seguir" : "Pausar"}
          </button>
          <button type="button" className={btn} onClick={() => void act(faultRecApi.mark().then((t) => setTool({ ...tool, msg: `Marca puesta en ${clock(t)}` })))}>
            Marcar
          </button>
          <button type="button" className={btn} onClick={() => void faultRecApi.draw(!tool.drawing).then((on) => setTool({ ...tool, drawing: on, msg: on ? "Dibuja con el ratón; Esc la quita" : undefined }), (e) => setTool({ ...tool, msg: String(e) }))}>
            {tool.drawing ? "Quitar dibujo" : "Dibujar"}
          </button>
          <button type="button" className={btn} onClick={() => void faultRecApi.camera(!tool.camera).then((on) => setTool({ ...tool, camera: on, msg: on ? "Cámara en la esquina: arrástrala para moverla" : undefined }), (e) => setTool({ ...tool, msg: String(e) }))}>
            {tool.camera ? "Quitar cámara" : "Cámara"}
          </button>
          <button type="button" className="rounded-md bg-bad px-2.5 py-[3px] text-[11.5px] font-semibold text-on-neon" onClick={() => void act(faultRecApi.stop())}>
            Parar
          </button>
        </div>
        {tool.msg && <div className="mt-1 text-[11px] text-dim">{tool.msg}</div>}
      </div>
    );
  }
  if (tool.kind === "update")
    return (
      <div className={base} role="dialog" aria-label="Actualizar AdminOps">
        <div className="text-[12px] font-semibold text-ink">AdminOps {tool.latest} está lista</div>
        {tool.state === "ask" ? (
          <>
            <div className="mt-0.5 text-[11px] text-dim">Se descarga{tool.size ? ` (${bytes(tool.size)})` : ""}, se comprueba y se instala sola; AdminOps se vuelve a abrir al terminar.</div>
            <button
              type="button"
              className="mt-1.5 rounded-md bg-ok px-2.5 py-[3px] text-[11.5px] font-semibold text-on-neon"
              onClick={() => {
                setTool({ ...tool, state: "busy" });
                appcareApi.installUpdate().then(
                  () => setTool({ ...tool, state: "done", msg: "Instalando: AdminOps se cerrará y volverá a abrirse sola." }),
                  (e) => setTool({ ...tool, state: "ask", msg: String(e) }),
                );
              }}
            >
              Actualizar ahora
            </button>
          </>
        ) : (
          <div className="mt-1 text-[11px] text-dim">{tool.state === "busy" ? "Descargando y comprobando…" : tool.msg}</div>
        )}
        {tool.state === "ask" && tool.msg && <div className="mt-1 text-[11px] text-bad">{tool.msg}</div>}
      </div>
    );
  if (tool.kind === "scmenu") {
    const sc = shortcuts[tool.i];
    if (!sc) return null;
    const remove = () =>
      onShortcuts(shortcuts.filter((_, j) => j !== tool.i)).then(
        () => setTool(null),
        (e) => setTool({ kind: "msg", text: `No se pudo quitar: ${String(e)}`, ok: false }),
      );
    return (
      <div className={base} role="menu" aria-label={sc.name}>
        <div className="mb-1 truncate text-[12px] font-semibold text-ink">{sc.name}</div>
        <button type="button" role="menuitem" autoFocus className={`${btn} block w-full`} onClick={() => onOpenShortcut(sc, tool.i)}>
          Abrir
        </button>
        <button type="button" role="menuitem" className={`${btn} block w-full`} onClick={() => void remove()}>
          Quitar de la barra
        </button>
        <button type="button" role="menuitem" className={`${btn} block w-full`} onClick={() => window.dispatchEvent(new Event("rocket:custom"))}>
          Personalizar la barra
        </button>
      </div>
    );
  }
  if (tool.kind === "menu") {
    // Grabando, las formas de empezar no valen: queda abrir los controles. Al final, siempre quitarla y personalizar.
    const items: [string, string][] = [...(tool.tool === "rec" && recSecs !== null ? [["main", "Controles de la grabación"] as [string, string]] : OPTIONS[tool.tool]), ["remove", "Quitar de la barra"], ["custom", "Personalizar la barra"]];
    // Flechas arriba y abajo recorren las opciones.
    const move = (e: React.KeyboardEvent<HTMLDivElement>) => {
      if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
      e.preventDefault();
      const all = Array.from(e.currentTarget.querySelectorAll<HTMLButtonElement>('[role="menuitem"]'));
      const at = all.indexOf(document.activeElement as HTMLButtonElement);
      all[(at + (e.key === "ArrowDown" ? 1 : -1) + all.length) % all.length]?.focus();
    };
    return (
      <div className={base} role="menu" aria-label={LABEL[tool.tool]} onKeyDown={move}>
        <div className="mb-1 text-[12px] font-semibold text-ink">{LABEL[tool.tool]}</div>
        {(tool.tool === "clip" || tool.tool === "rec") && <RecentStrip kind={tool.tool} />}
        {items.map(([id, label], i) => (
          <button
            key={id}
            type="button"
            role="menuitem"
            // Foco en la primera opción: se llega con el teclado y Esc o Intro funcionan sin tocar el ratón.
            autoFocus={i === 0}
            className={`${btn} block w-full`}
            onClick={() => {
              setTool(null);
              onOption(tool.tool, id);
            }}
          >
            {label}
          </button>
        ))}
      </div>
    );
  }
  if (tool.kind === "msg")
    return (
      <div className={base} role="status">
        <div className={`text-[11.5px] leading-[15px] ${tool.ok ? "text-ok" : "text-bad"}`}>{tool.text}</div>
        <button type="button" className={`${btn} mt-1`} onClick={() => setTool(null)}>
          Cerrar
        </button>
      </div>
    );
  if (tool.kind === "speed") return <SpeedPanel base={base} tool={tool} onAgain={onSpeedAgain} />;
  if (tool.kind === "file") return <BarFilePanel base={base} path={tool.path} onClose={() => setTool(null)} />;
  if (tool.kind === "card") {
    const copy = (label: string, text: string) =>
      navigator.clipboard.writeText(text).then(
        () => setTool({ ...tool, copied: label }),
        () => setTool({ ...tool, msg: "No se pudo copiar" }),
      );
    return (
      <div className={base} role="dialog" aria-label="Datos del equipo">
        <div className="mb-1 text-[12px] font-semibold text-ink">Datos del equipo</div>
        {tool.rows === null ? (
          <div className="text-[11px] text-dim">Leyendo… (Windows tarda unos segundos)</div>
        ) : (
          <>
            {tool.rows.map(([k, v]) => (
              <div key={k} className="flex items-center justify-between gap-2 py-[2px] text-[11.5px]">
                <span className="min-w-0 truncate text-ink" title={k}>
                  {v}
                </span>
                <button type="button" className={`${btn} shrink-0 py-[1px] text-[10.5px]`} onClick={() => void copy(k, v)}>
                  {tool.copied === k ? "✓" : "Copiar"}
                </button>
              </div>
            ))}
            {tool.since && <div className="mt-1 text-[10.5px] text-dim">Actualizado {ago(tool.since)} · leyendo de nuevo…</div>}
            <button type="button" className="mt-1 rounded-md bg-neon px-2.5 py-[3px] text-[11.5px] font-semibold text-on-neon" onClick={() => void copy("todo", tool.rows!.map(([k, v]) => `${k}: ${v}`).join("\n"))}>
              {tool.copied === "todo" ? "✓ Copiado todo" : "Copiar todo"}
            </button>
          </>
        )}
        {tool.msg && <div className="mt-1 text-[11px] text-bad">{tool.msg}</div>}
      </div>
    );
  }
  if (tool.kind === "recdone") {
    const done = (p: Promise<unknown>, ok: string) => p.then(() => setTool({ ...tool, msg: ok, ok: true, busy: undefined }), (e) => setTool({ ...tool, msg: String(e), ok: false, busy: undefined }));
    // Lo pesado (recomprimir o sacar el GIF) tarda: se dice y no se puede pulsar dos veces.
    const slow = (what: "small" | "gif", p: () => Promise<unknown>, ok: string) => {
      if (tool.busy) return;
      setTool({ ...tool, busy: what, msg: what === "gif" ? "Preparando el GIF…" : "Preparando la copia pequeña…", ok: true });
      void done(p(), ok);
    };
    // El GIF, de los últimos 8 s: el fallo suele estar al final, justo antes de parar.
    const gifFrom = tool.secs !== null ? Math.max(0, tool.secs - 8) : 0;
    return (
      <div className={base} role="dialog" aria-label="Grabación terminada">
        <div className="mb-1 text-[12px] font-semibold text-ink">Grabación{tool.secs !== null ? ` de ${pillText(tool.secs).replace(/^.*?(\d+:\d+).*$/, "$1")}` : ""}</div>
        {tool.thumb ? <img src={tool.thumb} alt="" className="mb-1 h-[86px] w-full rounded-md object-cover" /> : <div className="mb-1 h-[86px] rounded-md bg-void" />}
        <button
          type="button"
          className="mb-1 w-full rounded-md bg-ok px-2.5 py-[5px] text-[12px] font-semibold text-on-neon"
          onClick={() => void barApi.saveDesktop(tool.id).then((name) => setTool({ ...tool, msg: `Guardado en el Escritorio: «${name}»`, ok: true }), (e) => setTool({ ...tool, msg: String(e), ok: false }))}
        >
          Guardar en el Escritorio
        </button>
        <div className="flex flex-wrap gap-1">
          <button type="button" className="rounded-md bg-neon px-2.5 py-[3px] text-[11.5px] font-semibold text-on-neon" onClick={() => void done(faultRecApi.attachCase(tool.id).then((already) => already), "En el caso")}>
            Al caso
          </button>
          <button type="button" className={btn} onClick={() => void done(faultRecApi.copyFile(tool.id), "Copiada: pégala en Teams o en el correo")}>
            Copiar
          </button>
          <button type="button" className={btn} onClick={() => void done(faultRecApi.openFile(tool.id), "Abierta")}>
            Abrir
          </button>
          <button type="button" className={btn} disabled={!!tool.busy} onClick={() => slow("small", () => faultRecApi.exportSmall(tool.id), "Copia pequeña copiada: pégala en Teams o en el correo")}>
            {tool.busy === "small" ? "Preparando…" : "Para enviar"}
          </button>
          <button type="button" className={btn} disabled={!!tool.busy || tool.secs === null} title="Los últimos 8 segundos" onClick={() => slow("gif", () => faultRecApi.exportGif(tool.id, gifFrom * 1000, (gifFrom + 8) * 1000), "GIF copiado: pégalo en Teams o en el correo")}>
            {tool.busy === "gif" ? "Preparando…" : "GIF de 8 s"}
          </button>
          <button type="button" className={`${btn} ml-auto text-dim`} onClick={() => setTool(null)}>
            Cerrar
          </button>
        </div>
        {tool.msg && <div className={`mt-1 text-[11px] ${tool.ok ? "text-ok" : "text-bad"}`}>{tool.msg}</div>}
      </div>
    );
  }
  if (tool.kind === "notes") {
    // Sin administrador: sus notas aquí al lado (las fijadas y las más nuevas primero), para leerlas y copiarlas.
    const list = (tool.notes ?? []).slice().sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.updated - a.updated).slice(0, 6);
    const copy = (n: Note) =>
      navigator.clipboard.writeText([n.title, n.text].filter(Boolean).join("\n")).then(
        () => setTool({ ...tool, copied: n.id }),
        () => setTool({ ...tool, msg: "No se pudo copiar" }),
      );
    return (
      <div className={base} role="dialog" aria-label="Mis notas">
        <div className="mb-1 text-[12px] font-semibold text-ink">Mis notas</div>
        {tool.notes === null ? (
          <div className="text-[11px] text-dim">Cargando…</div>
        ) : list.length === 0 ? (
          <div className="text-[11px] text-dim">Aún no hay notas. Apunta una con «Nota nueva» o Ctrl+Alt+N.</div>
        ) : (
          <div className="max-h-[218px] overflow-y-auto">
            {list.map((n) => (
              <div key={n.id} className="flex items-start justify-between gap-2 border-b border-line-2 py-[3px] last:border-0">
                <div className="min-w-0">
                  <div className="truncate text-[11.5px] font-medium text-ink">{n.pinned ? "📌 " : ""}{n.title || n.text.split("\n")[0] || "Sin título"}</div>
                  {n.title && n.text && <div className="line-clamp-2 text-[10.5px] text-dim">{n.text}</div>}
                </div>
                <button type="button" className={`${btn} shrink-0 py-[1px] text-[10.5px]`} onClick={() => void copy(n)}>
                  {tool.copied === n.id ? "✓" : "Copiar"}
                </button>
              </div>
            ))}
          </div>
        )}
        <button type="button" className="mt-1.5 rounded-md bg-neon px-2.5 py-[3px] text-[11.5px] font-semibold text-on-neon" onClick={() => void noteApi.open().then(() => setTool(null), (e) => setTool({ ...tool, msg: String(e) }))}>
          Nota nueva
        </button>
        {tool.msg && <div className="mt-1 text-[11px] text-bad">{tool.msg}</div>}
      </div>
    );
  }
  if (tool.kind === "glance") return <Glance base={base} />;
  if (tool.kind === "extra") return <ExtraPanel key={tool.tool} tool={tool.tool} base={base} />;
  if (tool.kind === "fix")
    return (
      <div className={base} role="menu">
        <div className="mb-1 text-[12px] font-semibold text-ink">Arreglos rápidos</div>
        {tool.fixes === null ? (
          <div className="text-[11px] text-dim">Cargando…</div>
        ) : tool.fixes.length === 0 ? (
          <div className="text-[11px] text-dim">Ninguno activado (Ajustes → General → Icono junto al reloj).</div>
        ) : (
          tool.fixes.map(([id, label]) => (
            <button
              key={id}
              type="button"
              className={`${btn} block w-full`}
              onClick={() =>
                workApi.trayRunFix(id).then(
                  () => setTool({ ...tool, msg: `Hecho: ${label}` }),
                  (e) => setTool({ ...tool, msg: String(e) }),
                )
              }
            >
              {label}
            </button>
          ))
        )}
        {tool.msg && <div className={`mt-1 text-[11px] ${tool.msg.startsWith("Hecho") ? "text-ok" : "text-bad"}`}>{tool.msg}</div>}
      </div>
    );
  // Personalizar: marcar y arrastrar para ordenar.
  const move = (from: number, to: number) => {
    const list = [...tool.list];
    const [x] = list.splice(from, 1);
    list.splice(to, 0, x);
    setTool({ ...tool, list });
  };
  const save = () => {
    const next = tool.list.filter((x) => x.on).map((x) => x.id);
    workApi
      .settings()
      .then((s) => workApi.saveSettings({ ...s, rocketTools: next }))
      .then(() => {
        setTools(next);
        setTool(null);
      })
      .catch((e) => setTool({ ...tool, msg: `No se pudo guardar: ${String(e)}` }));
  };
  return (
    <div className={base} role="dialog" aria-label="Personalizar la barra">
      <div className="mb-1 text-[12px] font-semibold text-ink">Personalizar la barra</div>
      <div className="mb-1 text-[10.5px] text-mute">Marca las que quieres y arrástralas para ordenarlas.</div>
      {/* En una pantalla baja la lista hace scroll y «Guardar» queda siempre a la vista. */}
      <div className="overflow-y-auto" style={{ maxHeight: Math.max(CUSTOM_ROW * 3, screenMaxH() - CUSTOM_HEAD - scSectionH(shortcuts.length)) }}>
      {tool.list.map((x, i) => (
        <div
          key={x.id}
          // Se ordena con el puntero (no con el arrastrar de HTML: la ventana del cohete recibe archivos soltados y
          // así ese arrastrar no funciona). Se pulsa en la fila y se lleva a otra.
          onPointerDown={(e) => {
            if ((e.target as HTMLElement).tagName === "INPUT") return;
            drag.current = i;
          }}
          onPointerEnter={() => {
            if (drag.current !== null && drag.current !== i) {
              move(drag.current, i);
              drag.current = i;
            }
          }}
          onPointerUp={() => (drag.current = null)}
          className="flex cursor-grab items-center gap-2 rounded-md px-1.5 py-[3px] text-[11.5px] text-ink hover:bg-panel-2"
        >
          <GripHorizontal size={12} className="text-mute" />
          <input type="checkbox" className="accent-neon" checked={x.on} onChange={(e) => setTool({ ...tool, list: tool.list.map((y) => (y.id === x.id ? { ...y, on: e.target.checked } : y)) })} />
          <span className="flex h-[22px] w-[22px] scale-[0.8] items-center justify-center">{icon(x.id)}</span>
          {LABEL[x.id]}
        </div>
      ))}
      </div>
      {/* M5: los accesos propios. Se guardan al momento (no esperan a «Guardar», que es de la lista de arriba). */}
      <div className="mt-1.5 border-t border-line pt-1.5">
        <div className="text-[11.5px] font-semibold text-ink">Tus accesos</div>
        <div className="mb-1 text-[10.5px] leading-[13px] text-mute">Arrastra al lápiz un programa, una carpeta o un archivo, o escribe una web.</div>
        {shortcuts.map((sc, i) => (
          <div key={`${i}:${sc.target}`} className="flex items-center gap-2 rounded-md px-1.5 py-[1px] text-[11.5px] text-ink hover:bg-panel-2">
            <span className="flex h-[22px] w-[22px] shrink-0 scale-[0.8] items-center justify-center">
              <ScIcon s={sc} />
            </span>
            <span className="min-w-0 flex-1 truncate" title={sc.kind === "web" ? sc.target : friendlyPath(sc.target)}>
              {sc.name}
            </span>
            <button
              type="button"
              className="rounded p-0.5 text-mute hover:bg-line-2 hover:text-ink"
              aria-label={`Quitar ${sc.name}`}
              onClick={() => void onShortcuts(shortcuts.filter((_, j) => j !== i)).catch((e) => setTool({ ...tool, msg: `No se pudo quitar: ${String(e)}` }))}
            >
              <X size={12} />
            </button>
          </div>
        ))}
        {shortcuts.length < MAX_SHORTCUTS && (
          <form
            className="mt-0.5 flex gap-1"
            onSubmit={(e) => {
              e.preventDefault();
              if (!web.trim()) return;
              barApi
                .shortcutFromUrl(web)
                .then((sc) => {
                  if (shortcuts.some((x) => x.target.toLowerCase() === sc.target.toLowerCase())) throw new Error("Esa web ya está en la barra.");
                  return onShortcuts([...shortcuts, sc]);
                })
                .then(
                  () => setWeb(""),
                  (err) => setTool({ ...tool, msg: err instanceof Error ? err.message : String(err) }),
                );
            }}
          >
            <input
              value={web}
              onChange={(e) => setWeb(e.target.value)}
              placeholder="intranet.empresa.com"
              aria-label="Dirección web para añadir a la barra"
              className="min-w-0 flex-1 rounded-md border border-line bg-panel-2 px-2 py-[3px] text-[11.5px] text-ink outline-none placeholder:text-mute focus:border-neon"
            />
            <button type="submit" className={btn} disabled={!web.trim()}>
              Añadir
            </button>
          </form>
        )}
      </div>
      <div className="mt-1.5 flex gap-1">
        <button type="button" className="rounded-md bg-neon px-2.5 py-[3px] text-[11.5px] font-semibold text-on-neon" onClick={save}>
          Guardar
        </button>
        <button type="button" className={btn} onClick={() => setTool(null)}>
          Cancelar
        </button>
        <span className="ml-auto self-center text-[10.5px] text-mute">{tools.length} en la barra</span>
      </div>
      {tool.msg && <div className="mt-1 text-[11px] text-bad">{tool.msg}</div>}
    </div>
  );
}

/** El vistazo: procesador (con su línea del último medio minuto), memoria, disco del sistema y red, cada segundo. */
function Glance({ base }: { base: string }) {
  const [cpu, setCpu] = useState<number[]>([]);
  const [m, setM] = useState<{ mem: number; disk: string; rx: number; tx: number } | null>(null);
  useEffect(() => {
    let alive = true;
    const tick = () =>
      api
        .liveMetrics()
        .then((x) => {
          if (!alive) return;
          setCpu((c) => [...c, x.cpuTotal].slice(-30));
          const sys = x.disks.find((d) => /^c:/i.test(d.mount)) ?? x.disks[0];
          setM({
            mem: x.memoryTotal ? Math.round((x.memoryUsed / x.memoryTotal) * 100) : 0,
            disk: sys ? `${Math.round(((sys.total - sys.available) / Math.max(1, sys.total)) * 100)} % lleno` : "—",
            rx: x.netRxPerSec,
            tx: x.netTxPerSec,
          });
        })
        .catch(() => {});
    void tick();
    const id = window.setInterval(() => void tick(), 1000);
    return () => {
      alive = false;
      window.clearInterval(id);
    };
  }, []);
  const last = cpu[cpu.length - 1] ?? 0;
  const pts = cpu.map((v, i) => `${(i / 29) * 180},${16 - (v / 100) * 15}`).join(" ");
  const row = (k: string, v: ReactNode, warn = false) => (
    <div className="flex justify-between text-[11px]">
      <span className="text-dim">{k}</span>
      <b className={warn ? "text-warn" : "text-ink"}>{v}</b>
    </div>
  );
  return (
    <div className={base} role="status">
      {!m ? (
        <div className="text-[11px] text-dim">Midiendo…</div>
      ) : (
        <>
          {row("Procesador", `${Math.round(last)} %`, last >= 85)}
          <svg width="180" height="18" className="my-[2px]">
            <polyline points={pts} fill="none" stroke="var(--color-neon)" strokeWidth="1.5" />
          </svg>
          {row("Memoria", `${m.mem} %`, m.mem >= 80)}
          {row("Disco del sistema", m.disk)}
          {row("Red", `↓ ${bytes(m.rx)}/s · ↑ ${bytes(m.tx)}/s`)}
        </>
      )}
    </div>
  );
}

const PLAN_KEY = "adminops.speedPlan";

/** El anillo de progreso alrededor del icono de la velocidad mientras mide (aunque el panel esté cerrado). */
function SpeedRing() {
  const st = useSyncExternalStore(speedStore.subscribe, speedStore.get);
  if (!st.running) return null;
  const C = 2 * Math.PI * 16;
  const p = Math.max(0.05, speedProgress(st));
  return (
    <svg className="pointer-events-none absolute inset-0" width="38" height="36" viewBox="0 0 38 36" aria-hidden>
      <circle cx="19" cy="18" r="16" fill="none" stroke="var(--color-line)" strokeWidth="2" />
      <circle cx="19" cy="18" r="16" fill="none" stroke="#22d3ee" strokeWidth="2" strokeLinecap="round" strokeDasharray={`${(p * C).toFixed(1)} ${C.toFixed(1)}`} transform="rotate(-90 19 18)" style={{ transition: "stroke-dasharray .3s" }} />
    </svg>
  );
}

/** Velocímetro: arco con la aguja en `v` (de 0 a `max`). */
function SpeedGauge({ v, max, color }: { v: number; max: number; color: string }) {
  const a = Math.PI * (1 - Math.min(Math.max(v, 0), max) / max);
  const x = 60 + 46 * Math.cos(a);
  const y = 58 - 46 * Math.sin(a);
  return (
    <svg width="150" height="76" viewBox="0 0 120 64" className="mx-auto block">
      <path d="M14 58 A46 46 0 0 1 106 58" fill="none" stroke="var(--color-line)" strokeWidth="8" strokeLinecap="round" />
      {v > 0 && <path d={`M14 58 A46 46 0 0 1 ${x.toFixed(1)} ${y.toFixed(1)}`} fill="none" stroke={color} strokeWidth="8" strokeLinecap="round" />}
      <line x1="60" y1="58" x2={x.toFixed(1)} y2={y.toFixed(1)} stroke="var(--color-ink)" strokeWidth="2.5" strokeLinecap="round" style={{ transition: "all .25s" }} />
      <circle cx="60" cy="58" r="4" fill="var(--color-ink)" />
    </svg>
  );
}

/**
 * Velocidad de internet: aguja en vivo con la cifra grande, tres fases (ping, bajada, subida) que se completan,
 * el porcentaje de lo contratado (se pone una vez) y las mediciones de antes.
 */
function SpeedPanel({ base, tool, onAgain }: { base: string; tool: Extract<ToolPanel, { kind: "speed" }>; onAgain: () => void }) {
  const st = useSyncExternalStore(speedStore.subscribe, speedStore.get);
  const { live } = st;
  const [plan, setPlan] = useState<number>(() => Number(localStorage.getItem(PLAN_KEY) ?? 0) || 0);
  const [editPlan, setEditPlan] = useState(false);
  // Con el panel a la vista, lo que terminó mientras estaba cerrado ya se ha visto.
  const only = tool.history !== undefined;
  useEffect(() => {
    if (!only) speedStore.seen();
  }, [only, st.result, st.msg]);
  const running = st.running;
  const res = only ? null : st.result;
  const msg = only ? undefined : st.msg;
  const history = tool.history ?? st.history;
  const order = ["latency", "download", "upload"];
  const cur = res ? 3 : live ? Math.max(0, order.indexOf(live.phase)) : 0;
  const mbps = res ? res.downloadMbps : live && live.phase !== "latency" ? live.mbps : 0;
  const max = plan > 0 ? plan * 1.2 : mbps > 500 ? 1000 : mbps > 150 ? 500 : 150;
  const pct = res && plan > 0 ? Math.round((res.downloadMbps / plan) * 100) : null;
  const color = pct === null ? "var(--color-neon)" : pct >= 70 ? "var(--color-ok)" : pct >= 40 ? "var(--color-warn)" : "var(--color-bad)";
  // «Ver las mediciones anteriores»: solo la lista, sin la aguja a 0.
  const historyOnly = only;
  const phaseLabel = res ? "Bajada" : live?.phase === "upload" ? "Subida · midiendo" : live?.phase === "download" ? "Bajada · midiendo" : "Midiendo el ping…";
  return (
    <div className={base} role="status">
      <div className="text-[12px] font-semibold text-ink">{historyOnly ? "Mediciones anteriores" : "Velocidad de internet"}</div>
      {historyOnly ? (
        history.length === 0 && <div className="mt-1 text-[11px] text-dim">Aún no hay ninguna medición.</div>
      ) : msg ? (
        <div className={`mt-1 text-[11px] ${/cancelado/i.test(msg) ? "text-dim" : "text-bad"}`}>{msg}</div>
      ) : (
        <>
          <SpeedGauge v={mbps} max={max} color={color} />
          <div className="-mt-1 text-center">
            <b className="text-[22px] text-ink">{Math.round(mbps)}</b> <span className="text-[11px] text-mute">Mb/s</span>
            <div className="text-[10.5px] text-mute">{phaseLabel}</div>
          </div>
          <div className="mt-1.5 flex gap-1">
            {[["Ping", res ? `${Math.round(res.latencyMs)} ms` : live?.latencyMs ? `${Math.round(live.latencyMs)} ms` : ""], ["Bajada", res ? `${res.downloadMbps.toFixed(0)}` : ""], ["Subida", res ? `${res.uploadMbps.toFixed(0)}` : ""]].map(([l, v], i) => (
              <div key={l} className="flex-1 text-center text-[10px]">
                <div className="h-1 overflow-hidden rounded bg-line">
                  <div className="h-full rounded" style={{ width: i < cur ? "100%" : i === cur && live ? `${Math.round(live.progress * 100)}%` : "0%", background: i < cur ? "var(--color-ok)" : "var(--color-neon)" }} />
                </div>
                <span className={i < cur ? "text-ok" : i === cur ? "font-semibold text-ink" : "text-mute"}>{l}</span>
                {v && <div className="font-mono text-dim">{v}</div>}
              </div>
            ))}
          </div>
          {res && (
            <div className="mt-1.5 text-center text-[11px]">
              {pct !== null ? <span style={{ color }}>Al {pct} % de {plan} Mb contratados{pct >= 70 ? " · va bien" : pct >= 40 ? " · algo lento" : " · muy por debajo"}</span> : null}{" "}
              {editPlan ? (
                <input
                  autoFocus
                  type="number"
                  min={1}
                  placeholder="Mb contratados"
                  className="w-24 rounded border border-line-2 bg-void px-1 text-[11px] text-ink"
                  onKeyDown={(e) => {
                    if (e.key !== "Enter") return;
                    const n = Math.max(0, Math.round(Number((e.target as HTMLInputElement).value) || 0));
                    setPlan(n);
                    localStorage.setItem(PLAN_KEY, String(n));
                    setEditPlan(false);
                  }}
                />
              ) : (
                <button type="button" className="text-neon hover:underline" onClick={() => setEditPlan(true)}>
                  {plan > 0 ? "cambiar" : "¿Cuánto tienes contratado?"}
                </button>
              )}
            </div>
          )}
        </>
      )}
      {!only && (
        <div className="mt-1.5 flex gap-1">
          {running ? (
            <button type="button" className={btn} onClick={() => speedStore.stop()} title="Esc también la para">
              Parar
            </button>
          ) : (
            <button type="button" className={btn} onClick={onAgain}>
              Medir otra vez
            </button>
          )}
        </div>
      )}
      {history.length > 0 && !running && (
        <div className="mt-1.5 border-t border-line-2 pt-1">
          {history
            .slice(-3)
            .reverse()
            .map((h) => (
              <div key={h.timestamp} className="flex justify-between text-[10.5px] text-dim">
                <span>{new Date(h.timestamp * (h.timestamp < 1e12 ? 1000 : 1)).toLocaleString("es", { weekday: "short", hour: "2-digit", minute: "2-digit" })}</span>
                <span className="font-mono">
                  {h.downloadMbps.toFixed(0)} / {h.uploadMbps.toFixed(0)} · {Math.round(h.latencyMs)} ms
                </span>
              </div>
            ))}
        </div>
      )}
    </div>
  );
}
