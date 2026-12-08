import { listen } from "@tauri-apps/api/event";
import { WEB_TICKETS } from "../lib/features";
import { rocketApi, ROCKET_MODE_EVENT, ROCKET_STATUS_EVENT, type RocketStatus } from "../lib/api/rocket";
import { rocketDot } from "../lib/rocket";
import { useToast } from "./feedback";
import { cancelPrefetch, prefetchPage } from "../lib/prefetch";
import { SlideMark } from "./SlideMark";
import { useNarrow } from "../lib/useNarrow";
import { useFlip, useReorder } from "../lib/reorder";
import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { type UpdateInfo, updateLabel } from "../lib/api";
import { getPrefs, setSidebar, usePrefs, type NavLayout } from "../lib/prefs";
import { goToPage } from "../lib/navigate";
import type { Badge } from "../lib/machineState";
import { navKey, parseNavKey, sectionLabel, sectionsOf } from "../lib/sections";
import { markSeen, useNewMarks } from "../lib/whatsNew";
import { useCurrentSections } from "../lib/sectionState";
import { setUserView, useUserPanel, useUserView, type UserView } from "../lib/userPanel";
import {
  Activity,
  Bookmark,
  PanelLeftClose,
  PanelLeftOpen,
  Box,
  Briefcase,
  Bug,
  Building2,
  Cloud,
  Cpu,
  Database,
  Folder,
  Gauge,
  Globe,
  HardDrive,
  Headset,
  Heart,
  Home,
  Layers,
  Lock,
  Lock as LockIcon,
  MessagesSquare,
  Monitor,
  Network,
  Package,
  Pin,
  Printer,
  Rocket,
  ScreenShare,
  Settings as SettingsIcon,
  Shield,
  SlidersHorizontal,
  Star,
  Stethoscope,
  Terminal,
  Users,
  Wifi,
  Wrench,
  Zap,
  type LucideIcon,
} from "lucide-react";

export type PageId =
  | "dashboard"
  | "machine"
  | "diagnostics"
  | "troubleshoot"
  | "security"
  | "hardware"
  | "connected"
  | "processes"
  | "space"
  | "profiles"
  | "tweaks"
  | "cleanup"
  | "performance"
  | "privacy"
  | "services"
  | "startup"
  | "bloatware"
  | "apps"
  | "software"
  | "install"
  | "uninstall"
  | "winupdate"
  | "router"
  | "devices"
  | "network"
  | "nettools"
  | "session"
  | "tickets"
  | "people"
  | "mail"
  | "teams"
  | "agenda"
  | "clients"
  | "contacts"
  | "knowledge"
  | "recipes"
  | "stations"
  | "report"
  | "history"
  | "shortcuts"
  | "tools"
  | "users"
  | "accounts"
  | "domain"
  | "migrate"
  | "printers"
  | "repair"
  | "vault"
  | "wipe"
  | "recover"
  | "family"
  | "inventory"
  | "data"
  | "shares"
  | "scanners"
  | "drivers"
  | "remote"
  | "settings";

/** Cada página: su nombre completo (búsqueda, títulos) y el corto de su pestaña. */
interface NavItem {
  id: PageId;
  label: string;
  tab: string;
  /** Qué es y para qué sirve (ayuda junto al título). */
  help: string;
}

export const NAV: NavItem[] = [
  // Inicio
  { id: "dashboard", label: "Panel", tab: "Panel", help: "El equipo en vivo y lo que conviene hacer ahora, en orden de importancia." },
  {
    id: "troubleshoot",
    label: "Solucionar problemas",
    tab: "Solucionar",
    help: "Eliges el síntoma (no hay Internet, no suena, va lento…) y AdminOps revisa las causas típicas y ofrece la reparación. Abajo, las reparaciones de Windows (SFC, DISM, red, Windows Update…). Si buscas los pasos explicados, están en Soluciones.",
  },
  { id: "session", label: "Sesión de servicio", tab: "Sesión", help: "Una visita de principio a fin: diagnóstico antes y después, checklist que se marca sola, presupuesto y firma. En la pestaña Informe generas el PDF que entregas al cliente." },
  // Equipo
  {
    id: "machine",
    label: "Estado del equipo",
    tab: "Estado",
    help: "Qué es este equipo y cómo está: el diagnóstico con lo que hay que arreglar, sus piezas y temperaturas, su seguridad, y el historial de todo lo que ha pasado en él.",
  },
  { id: "processes", label: "Procesos", tab: "Procesos", help: "Qué está usando procesador, memoria y disco ahora mismo, y finalizar lo que se cuelga." },
  {
    id: "space",
    label: "Discos",
    tab: "Discos",
    help: "El espacio (qué ocupa y qué se puede liberar) y la salud de cada disco: qué le pasa, repararlo cuando se puede («Reparar disco» de Windows, sectores dañados) y rescatar los archivos de un disco que falla.",
  },
  // Optimizar Windows
  {
    id: "tweaks",
    label: "Optimizar Windows",
    tab: "Optimizar",
    help: "Limpieza, rendimiento, privacidad y servicios en un solo sitio, con buscador. Cada ajuste explica qué hace y se puede deshacer.",
  },
  // Aplicaciones
  {
    id: "apps",
    label: "Aplicaciones",
    tab: "Aplicaciones",
    help: "Todo lo que se hace con los programas del equipo: actualizarlos (winget y Windows Update), instalar en lote, desinstalar limpiando los restos y quitar el bloatware preinstalado.",
  },
  {
    id: "recipes",
    label: "Preparar equipos",
    tab: "Preparar",
    help: "Plantillas: todo lo que hay que hacer en un equipo nuevo (quitar bloatware, instalar programas, aplicar ajustes, crear el usuario, unir al dominio…), de una vez y siempre igual. Perfiles de ajustes: grupos de ajustes que se aplican juntos y se pueden deshacer.",
  },
  // Red
  { id: "router", label: "Red", tab: "Red", help: "Todo lo de la red en un sitio: el router y la Wi-Fi, los dispositivos conectados, el test de velocidad con reparar la red, y las herramientas (ping, traceroute, puertos, DNS, hosts)." },
  // Administración
  {
    id: "stations",
    label: "Equipos de la red",
    tab: "Equipos",
    help: "Los equipos de la oficina: los que hay en la red (conectarse, limpiarlos, reiniciarlos) y tus listas de puestos para comprobar varios a la vez.",
  },
  {
    id: "inventory",
    label: "Inventario",
    tab: "Inventario",
    help: WEB_TICKETS
      ? "Todo el inventario en un sitio: el tuyo, con la ficha y el veredicto de cada equipo, y la web de inventario de la empresa dentro de AdminOps, con los datos de este equipo a mano para rellenarla."
      : "Tu inventario de equipos, con la ficha de cada uno y qué conviene hacer con él.",
  },
  {
    id: "users",
    label: "Usuarios y cuentas",
    tab: "Usuarios",
    help: "Las cuentas de este equipo en un solo sitio: los usuarios locales (crear, contraseñas, administrador), las cuentas de Microsoft y Office con las credenciales guardadas, y el dominio de la empresa.",
  },
  {
    id: "printers",
    label: "Impresoras y carpetas",
    tab: "Impresoras",
    help: "Lo que la oficina comparte: impresoras instaladas con su cola y página de prueba, y las carpetas compartidas en la red con quién tiene acceso.",
  },
  { id: "remote", label: "Acceso remoto", tab: "Acceso remoto", help: "Agenda de conexiones, Escritorio remoto, AnyDesk, RustDesk y TeamViewer." },
  {
    id: "tools",
    label: "Herramientas de Windows",
    tab: "Herramientas",
    help: "Las herramientas de Windows de siempre a un clic, tus accesos directos propios y los atajos de teclado de Windows y de los programas habituales.",
  },
  // Soporte
  { id: "tickets", label: "Tickets", tab: "Tickets", help: "Tu sistema de tickets dentro de AdminOps, sin salir de la app." },
  {
    id: "people",
    label: "Personas y clientes",
    tab: "Personas y clientes",
    help: "A quién atiendes. Personas: la ficha de alguien del dominio (cuenta bloqueada o caducada, desbloquear, contraseña temporal, su equipo y sus claves), con tus propios permisos. Clientes: sus fichas con equipos, visitas, garantías y mantenimientos.",
  },
  {
    id: "agenda",
    label: "Agenda",
    tab: "Agenda",
    help: "Tareas, llamadas, reuniones y visitas, con cliente o sin él: lo de hoy, lo de mañana y la semana, los seguimientos, a qué clientes les toca mantenimiento y aviso de Windows 30 minutos antes.",
  },
  {
    id: "mail",
    label: "Correo",
    tab: "Correo",
    help: "Tu Outlook (del trabajo o personal) dentro de AdminOps, sin configurarlo en cada equipo. La cuenta se guarda cifrada y, en sesión privada, no queda nada en el equipo al salir.",
  },
  {
    id: "teams",
    label: "Teams",
    tab: "Teams",
    help: "Tu Teams (del trabajo o personal) dentro de AdminOps: chats, equipos y reuniones sin instalarlo en el equipo del cliente. La cuenta se guarda cifrada y, en sesión privada, no queda nada en el equipo al salir.",
  },
  { id: "contacts", label: "Contactos", tab: "Contactos", help: "A quién llamar y para qué: extensiones, correos, Teams. Viaja contigo en todos los equipos." },
  {
    id: "knowledge",
    label: "Soluciones",
    tab: "Soluciones",
    help: "Qué hacer ante cada problema: soluciones probadas paso a paso (las que trae AdminOps y las tuyas), plantillas de texto para el cliente y notas de cada equipo y red.",
  },
  // Datos
  {
    id: "data",
    label: "Datos del equipo",
    tab: "Datos",
    help: "Los datos del usuario: llevarlos a otro equipo, guardarlos cifrados, borrarlos sin que se puedan recuperar, recuperar los borrados y el control parental.",
  },
  {
    id: "settings",
    label: "Ajustes",
    tab: "Ajustes",
    help: "Todo lo que se puede personalizar, con buscador: para quién es AdminOps (técnico o usuario), cómo se comporta al abrirse, apariencia, barra lateral y atajos, portales y correo, bloqueo con PIN, tu marca en los informes, y cuánto tarda la app en abrirse.",
  },
];

/**
 * Páginas que se unieron a otras: los enlaces antiguos (avisos, búsqueda, atajos)
 * llevan a la página nueva y a su pestaña.
 */
export const PAGE_ALIAS: Partial<Record<PageId, [PageId, string]>> = {
  repair: ["troubleshoot", "repairs"],
  devices: ["router", "devices"],
  network: ["router", "speed"],
  nettools: ["router", "tools"],
  // Optimizar Windows
  cleanup: ["tweaks", "cleanup"],
  performance: ["tweaks", "performance"],
  privacy: ["tweaks", "privacy"],
  services: ["tweaks", "services"],
  startup: ["tweaks", "startup"],
  profiles: ["recipes", "profiles"],
  // Aplicaciones
  software: ["apps", "update"],
  winupdate: ["apps", "winupdate"],
  install: ["apps", "install"],
  uninstall: ["apps", "uninstall"],
  bloatware: ["apps", "bloatware"],
  // Herramientas de Windows
  shortcuts: ["tools", "shortcuts"],
  // Estado del equipo
  diagnostics: ["machine", "diagnostics"],
  hardware: ["machine", "hardware"],
  connected: ["machine", "connected"],
  security: ["machine", "security"],
  history: ["machine", "history"],
  // Personas y clientes
  clients: ["people", "clients"],
  // Administración
  accounts: ["users", "accounts"],
  domain: ["users", "domain"],
  shares: ["printers", "shares"],
  scanners: ["printers", "scanners"],
  drivers: ["printers", "drivers"],
  // Sesión de servicio
  report: ["session", "report"],
  // Datos del equipo
  migrate: ["data", "migrate"],
  vault: ["data", "vault"],
  wipe: ["data", "wipe"],
  recover: ["data", "recover"],
  family: ["data", "family"],
};

/** Página y foco reales (resuelve las páginas unidas). */
export function resolvePage(page: PageId, focus: string | null = null): [PageId, string | null] {
  const alias = PAGE_ALIAS[page];
  return alias ? [alias[0], focus ?? alias[1]] : [page, focus];
}

/** ¿Se puede navegar a esta página (también las unidas a otra)? */
export const isPageId = (p: string | null | undefined): p is PageId => !!p && (NAV.some((n) => n.id === p) || p in PAGE_ALIAS);

export interface Area {
  id: string;
  label: string;
  icon: LucideIcon;
  /** Nombre del icono (para guardar la estructura personalizada). */
  iconName: string;
  pages: PageId[];
}

/** Iconos disponibles para las secciones (también para las que cree el usuario). */
export const AREA_ICONS: Record<string, LucideIcon> = {
  Gauge,
  Monitor,
  SlidersHorizontal,
  Package,
  Network,
  Headset,
  Lock,
  Wrench,
  Star,
  Folder,
  Briefcase,
  Shield,
  Home,
  Cpu,
  HardDrive,
  Wifi,
  Users,
  Terminal,
  Globe,
  Zap,
  Heart,
  Bookmark,
  Layers,
  Box,
  Database,
  Cloud,
  Printer,
  Bug,
  Rocket,
  Activity,
  Building2,
  Stethoscope,
  MessagesSquare,
  ScreenShare,
};

/**
 * Las áreas de la barra lateral. Cada una enseña sus pantallas; las
 * secciones de cada pantalla van en la cabecera, en la línea del título (1.4).
 * Teams y Correo no están: se abren desde la barra de arriba. Herramientas de
 * Windows y Ajustes van abajo, en la columna de áreas.
 */
const DEFAULT_AREAS: Omit<Area, "icon">[] = [
  // Los id se conservan: las navegaciones personalizadas siguen funcionando.
  // «Este equipo» es para mirar; «Arreglar», para actuar cuando algo va mal. «Remoto» es lo que se hace sobre otros
  // equipos, y «Oficina» (antes «Gestión») lo de la oficina: sus cuentas, lo que comparte y preparar un equipo.
  { id: "panel", label: "Inicio", iconName: "Home", pages: ["dashboard", "session"] },
  { id: "equipo", label: "Este equipo", iconName: "Monitor", pages: ["machine", "processes", "data"] },
  { id: "arreglar", label: "Arreglar", iconName: "Stethoscope", pages: ["troubleshoot", "tweaks", "space"] },
  { id: "red", label: "Red", iconName: "Wifi", pages: ["router"] },
  { id: "programas", label: "Programas", iconName: "Package", pages: ["apps"] },
  { id: "remoto", label: "Remoto", iconName: "ScreenShare", pages: ["stations", "remote"] },
  { id: "admin", label: "Oficina", iconName: "Building2", pages: ["users", "printers", "recipes"] },
  { id: "soporte", label: "Soporte", iconName: "Headset", pages: ["agenda", "tickets", "inventory", "people", "contacts", "knowledge"] },
];

/** Pantallas que no van en ningún área: tienen su sitio fijo (barra de arriba o pie de la columna). */
export const OUTSIDE_AREAS: PageId[] = ["teams", "mail", "tools", "settings"];

const withIcon = (a: Omit<Area, "icon">): Area => ({ ...a, icon: AREA_ICONS[a.iconName] ?? Folder });

/**
 * Lo que se ve en modo usuario: cómo está el equipo, resolver lo típico y dejar
 * entrar al técnico. Fuera queda lo que puede romper algo y todo lo que son
 * datos del técnico (clientes, contactos, tickets, correo, agenda).
 */
export const USER_MODE_PAGES: PageId[] = ["dashboard", "machine", "space", "troubleshoot", "remote", "settings"];

/** Pantallas apagadas de momento (ver lib/features.ts): no se ven ni se puede ir a ellas. */
export const DISABLED_PAGES: PageId[] = WEB_TICKETS ? [] : ["tickets"];
export const allowedInMode = (page: PageId, mode: "admin" | "user") => !DISABLED_PAGES.includes(page) && (mode === "admin" || USER_MODE_PAGES.includes(page));

/** Estructura de fábrica. */
export const AREAS: Area[] = DEFAULT_AREAS.map(withIcon);

const VALID = new Set<string>(NAV.map((n) => n.id));

/** Estructura efectiva: la personalizada, con las páginas nuevas (de versiones futuras) en su sección de fábrica. */
export function effectiveAreas(layout: NavLayout | null): Area[] {
  if (!layout?.areas?.length) return AREAS;
  const seen = new Set<string>();
  const areas: Omit<Area, "icon">[] = layout.areas.map((a) => ({
    id: String(a.id),
    label: String(a.label || "Sección").slice(0, 30),
    iconName: AREA_ICONS[a.icon] ? a.icon : "Folder",
    pages: (a.pages ?? []).filter((p) => VALID.has(p) && p !== "settings" && !seen.has(p) && (seen.add(p), true)),
  }));
  for (const def of DEFAULT_AREAS) {
    const missing = def.pages.filter((p) => !seen.has(p));
    if (!missing.length) continue;
    const target = areas.find((a) => a.id === def.id);
    if (target) target.pages.push(...missing);
    else areas.push({ ...def, pages: missing });
    missing.forEach((p) => seen.add(p));
  }
  return areas.map(withIcon);
}

/**
 * El menú del modo usuario, con nombres llanos: las mismas pantallas, ordenadas para quien no es técnico.
 * «Herramientas» y «Programas» no son áreas: son vistas del propio Panel (ver `Sidebar`, más abajo).
 */
const USER_AREAS: Area[] = [
  { id: "u-inicio", label: "Inicio", iconName: "Home", icon: Home, pages: ["dashboard"] },
  { id: "u-arreglos", label: "Arreglos", iconName: "Stethoscope", icon: Stethoscope, pages: ["troubleshoot"] },
  { id: "u-equipo", label: "Mi equipo", iconName: "Monitor", icon: Monitor, pages: ["machine", "space"] },
  { id: "u-ayuda", label: "Ayuda remota", iconName: "Headset", icon: Headset, pages: ["remote"] },
];

export const getAreas = () => (getPrefs().mode === "user" ? USER_AREAS : effectiveAreas(getPrefs().layout));

export const areaOf = (page: PageId): Area | null => getAreas().find((a) => a.pages.includes(page)) ?? null;

/** Nombre de una página: el propio que le haya puesto el usuario o el de fábrica. */
export const pageLabel = (id: PageId): string => {
  const real = resolvePage(id)[0];
  return getPrefs().pageLabels[real]?.trim() || NAV.find((n) => n.id === real)?.label || real;
};

/** Páginas de la sección actual que se muestran (sin las ocultas, salvo la activa). */
export function visibleAreas(active: PageId): Area[] {
  const p = getPrefs();
  if (p.mode === "user") return USER_AREAS;
  const hidden = new Set<string>(p.layout?.hidden ?? []);
  return effectiveAreas(p.layout)
    .map((a) => ({ ...a, pages: a.pages.filter((x) => allowedInMode(x, p.mode) && (!hidden.has(x) || x === active)) }))
    .filter((a) => a.pages.length > 0);
}

/** Nombre de una línea fijada: la pantalla, o «Sección» de una pantalla. */
export function navLabel(key: string): string {
  const { page, section } = parseNavKey(key);
  return sectionLabel(page, section) ?? pageLabel(page);
}

/** Ancho del árbol (la columna de áreas va aparte). */
const WIDTH_PX = { narrow: 216, normal: 248, wide: 296 } as const;
const RAIL_W = 84;
const ROW = { compact: "h-7", normal: "h-8", comfortable: "h-9" } as const;

/** Hasta dónde se puede estrechar o ensanchar el árbol arrastrando. */
const MIN_W = 180;
const MAX_W = 440;

/**
 * Ajustar el ancho arrastrando el borde. Mientras se arrastra el ancho vive en
 * memoria (mover el ratón no debe escribir en el almacenamiento); al soltar se
 * guarda. Doble clic en el borde vuelve al ancho de los Ajustes.
 */
function useSidebarResize(position: "left" | "right") {
  const [dragW, setDragW] = useState<number | null>(null);
  const latest = useRef<number | null>(null);
  // Solo importa si se está arrastrando, no el ancho: el efecto no debe volver a
  // montarse con cada píxel que se mueve el ratón.
  const dragging = dragW !== null;

  useEffect(() => {
    if (!dragging) return;
    const move = (e: PointerEvent) => {
      const raw = (position === "right" ? window.innerWidth - e.clientX : e.clientX) - RAIL_W;
      const w = Math.round(Math.min(MAX_W, Math.max(MIN_W, raw)));
      latest.current = w;
      setDragW(w);
    };
    const stop = () => {
      if (latest.current !== null) setSidebar({ widthPx: latest.current });
      setDragW(null);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", stop);
    window.addEventListener("pointercancel", stop);
    // Durante el arrastre el cursor no cambia aunque salga de la barra.
    const prev = [document.body.style.cursor, document.body.style.userSelect];
    document.body.style.cursor = "col-resize";
    document.body.style.userSelect = "none";
    return () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", stop);
      window.removeEventListener("pointercancel", stop);
      [document.body.style.cursor, document.body.style.userSelect] = prev;
    };
  }, [dragging, position]);

  return {
    dragging,
    width: dragW,
    start: (from: number) => {
      latest.current = from;
      setDragW(from);
    },
  };
}

const TONE = {
  ok: "bg-ok/12 text-ok",
  warn: "bg-warn/15 text-warn",
  bad: "bg-bad/15 text-bad",
  neutral: "bg-panel-2 text-dim",
} as const;

function BadgeTag({ b }: { b: Badge }) {
  return (
    <span title={b.title} className={`shrink-0 rounded px-1.5 font-mono text-[10.5px] leading-[17px] ${TONE[b.tone]}`}>
      {b.text}
    </span>
  );
}

/**
 * La barra lateral: una columna con las áreas y, a su lado, las pantallas del
 * área. Las secciones de cada pantalla van en la cabecera (1.4); aquí solo se
 * resumen sus avisos y lo nuevo, y se ven las que se hayan fijado.
 */
const DOT_TONE = { ok: "bg-ok", warn: "bg-warn", bad: "bg-bad", mute: "bg-mute" } as const;

/** El estado de la barra de uso rápido: al abrir, al llegar un aviso del programa y cada 30 s. */
function useRocketStatus(): RocketStatus | null {
  const [status, setStatus] = useState<RocketStatus | null>(null);
  useEffect(() => {
    let alive = true;
    const load = () =>
      rocketApi.status().then(
        (s) => alive && setStatus(s),
        () => {},
      );
    void load();
    const timer = window.setInterval(() => void load(), 30_000);
    const offs = [listen(ROCKET_MODE_EVENT, () => void load()), listen(ROCKET_STATUS_EVENT, () => void load())];
    return () => {
      alive = false;
      window.clearInterval(timer);
      offs.forEach((o) => void o.then((f) => f()).catch(() => {}));
    };
  }, []);
  return status;
}

export function Sidebar({
  active,
  onArea,
  onNavigate,
  isAdmin,
  badges,
  sessionActive,
  onLock,
  update,
  onUpdate,
  recent = [],
}: {
  active: PageId;
  onArea: (area: Area) => void;
  onNavigate: (page: PageId, section?: string | null) => void;
  isAdmin: boolean | null;
  badges: Record<string, Badge>;
  sessionActive: boolean;
  /** Abre «Todo AdminOps» (el mapa y el buscador). */
  onLock?: () => void;
  update?: UpdateInfo | null;
  /** Abre la ventana de «Versión nueva» (descargar e instalar sin salir de AdminOps). */
  onUpdate?: () => void;
  recent?: PageId[];
}) {
  const prefs = usePrefs();
  const toast = useToast();
  const sb = prefs.sidebar;
  const resize = useSidebarResize(sb.position);
  const railRef = useRef<HTMLElement>(null);
  const treeRef = useRef<HTMLDivElement>(null);
  const sections = useCurrentSections();
  const userPanel = useUserPanel();
  const userView = useUserView();
  const areas = visibleAreas(active);
  const activeArea = areas.find((a) => a.pages.includes(active)) ?? null;
  // El área que enseña el árbol: la de la pantalla actual; en Ajustes, Teams o
  // Herramientas (que no son de ningún área) se queda la última.
  const activeAreaId = activeArea?.id ?? null;
  const [shownId, setShownId] = useState<string | null>(activeAreaId);
  useEffect(() => {
    if (activeAreaId) setShownId(activeAreaId);
  }, [activeAreaId]);
  const shown = areas.find((a) => a.id === shownId) ?? activeArea ?? areas[0] ?? null;
  // En una ventana estrecha, solo las áreas (las pantallas pasan a pestañas bajo el título).
  const narrow = useNarrow();
  const mini = sb.mode === "mini" || narrow;
  const badgeOf = (k: string) => (sb.showBadges ? badges[k] : undefined);
  /**
   * Lo que hay que mirar en un área, en un número: suma las marcas de sus pantallas («3» en Diagnóstico, «2» puestos
   * que no responden; una marca sin número cuenta uno). Las que dicen que todo va bien no cuentan.
   */
  const areaCount = (a: Area): { n: number; tone: "bad" | "warn" | "neutral"; title: string } | null => {
    let n = 0;
    let tone: "bad" | "warn" | "neutral" = "neutral";
    const titles: string[] = [];
    for (const p of a.pages)
      for (const k of [navKey(p), ...sectionsOf(p).map((s) => navKey(p, s.id))]) {
        const b = badgeOf(k);
        if (!b || b.tone === "ok") continue;
        const count = /^\d+$/.test(b.text) ? Number(b.text) : b.tone === "neutral" ? 0 : 1;
        if (!count) continue;
        n += count;
        if (b.tone === "bad" || (b.tone === "warn" && tone !== "bad")) tone = b.tone;
        titles.push(b.title || b.text);
      }
    return n ? { n, tone, title: titles.join("\n") } : null;
  };

  // La lista de un área al dejar el ratón encima (o con la flecha hacia el contenido): se va directo a la pantalla.
  const [fly, setFly] = useState<{ id: string; top: number; x: number } | null>(null);
  const flyTimer = useRef<number | undefined>(undefined);
  const flyRef = useRef<HTMLDivElement>(null);
  const toRight = sb.position !== "right";
  const openFly = (a: Area, el: HTMLElement) => {
    const r = el.getBoundingClientRect();
    setFly({ id: a.id, top: r.top, x: toRight ? r.right + 6 : window.innerWidth - r.left + 6 });
  };
  const flyLater = (a: Area | null, el?: HTMLElement) => {
    window.clearTimeout(flyTimer.current);
    flyTimer.current = window.setTimeout(() => (a && el ? openFly(a, el) : setFly(null)), a ? 320 : 220);
  };
  useEffect(() => () => window.clearTimeout(flyTimer.current), []);
  useEffect(() => setFly(null), [active]);
  const railPins = sb.railPins.filter((p): p is PageId => isPageId(p) && allowedInMode(p, prefs.mode)).slice(0, 3);
  const pinned = sb.favorites.filter((k) => isPageId(parseNavKey(k).page) && allowedInMode(parseNavKey(k).page, prefs.mode));
  // Los fijados se reordenan arrastrando (o con Alt+↑/↓), con animación al recolocarse.
  const pinRef = useRef<HTMLDivElement>(null);
  const pinReorder = useReorder(pinned, (k) => k, (next) => setSidebar({ favorites: [...next, ...sb.favorites.filter((k) => !next.includes(k))] }));
  useFlip(pinRef, pinned.join());
  const togglePin = (k: string) => setSidebar({ favorites: sb.favorites.includes(k) ? sb.favorites.filter((x) => x !== k) : [...sb.favorites, k] });

  // Marca «Nuevo» tras actualizar: se va al entrar en la pantalla o en la sección.
  const fresh = useNewMarks();
  const shownSection = sections[active] ?? sectionsOf(active)[0]?.id ?? null;
  useEffect(() => {
    markSeen(shownSection ? [navKey(active), navKey(active, shownSection)] : [navKey(active)]);
  }, [active, shownSection]);

  /** La línea está a la vista: la pantalla actual y, si tiene secciones, la sección actual. */
  const isCurrent = (page: PageId, section: string | null) => {
    if (page !== active) return false;
    const list = sectionsOf(page);
    if (!list.length) return section === null;
    return section === (sections[page] ?? list[0].id);
  };

  const line = (k: string, label: string, opts: { sub?: boolean; current: boolean; onClick: () => void; badge?: Badge; title?: string; /** Sin el resaltado que se desliza: lo pinta la propia línea. */ still?: boolean; /** Arrastrar y soltar (fijados). */ drag?: ReturnType<typeof pinReorder.rowProps> }) => {
    const on = sb.favorites.includes(k);
    const target = parseNavKey(k).page;
    return (
      <div key={k} {...opts.drag} data-ctx-page={isPageId(target) ? resolvePage(target)[0] : undefined} className={`group/line relative ${opts.drag && pinReorder.dragging === k ? "opacity-40" : ""} ${opts.drag && pinReorder.over === k ? "border-t border-neon" : ""}`} onMouseEnter={() => isPageId(target) && prefetchPage(target)} onMouseLeave={cancelPrefetch}>
        <button
          onClick={opts.onClick}
          aria-current={opts.current ? "page" : undefined}
          title={opts.title}
          className={`relative flex w-full items-center gap-2 rounded-md pr-8 text-left transition-colors ${ROW[sb.density]} ${
            opts.sub ? "pl-7 text-[12.5px]" : "pl-2.5 text-[13px] font-medium"
          } ${opts.current ? `text-ink ${opts.still ? "bg-neon/10" : ""}` : opts.sub ? "text-dim hover:bg-panel-2 hover:text-ink" : "text-ink hover:bg-panel-2"}`}
        >
          {opts.sub && <span className={`absolute top-0 bottom-0 left-3.5 ${opts.current ? "w-0.5 bg-neon" : "w-px bg-line-2"}`} />}
          <span className="min-w-0 flex-1 truncate">{label}</span>
          {opts.badge ? (
            <BadgeTag b={opts.badge} />
          ) : (
            fresh.includes(k) && <BadgeTag b={{ text: "Nuevo", tone: "ok", title: "Ha cambiado en esta versión. La marca se va al entrar." }} />
          )}
        </button>
        <button
          onClick={() => togglePin(k)}
          className={`absolute top-1/2 right-1 grid size-6 -translate-y-1/2 place-items-center rounded ${on ? "text-neon" : "text-mute opacity-0 group-hover/line:opacity-100 hover:bg-panel-2 hover:text-ink focus-visible:opacity-100"}`}
          title={on ? "Quitar de fijados" : "Fijar arriba"}
          aria-label={on ? `Quitar ${label} de fijados` : `Fijar ${label} arriba`}
        >
          <Pin size={12} fill={on ? "currentColor" : "none"} />
        </button>
      </div>
    );
  };

  /**
   * Una pantalla. Sus secciones van arriba, en la cabecera (1.4, idea 2): aquí
   * solo se resume lo que piden (el peor aviso y en cuántas) y si hay algo nuevo.
   */
  const pageLines = (p: PageId) => {
    const list = sectionsOf(p);
    const own = badgeOf(navKey(p));
    const alerts = list
      .map((s) => ({ s, b: badgeOf(navKey(p, s.id)) }))
      .filter((x): x is { s: (typeof list)[number]; b: Badge } => !!x.b && (x.b.tone === "bad" || x.b.tone === "warn"));
    const worst = alerts.find((x) => x.b.tone === "bad") ?? alerts[0];
    const summary: Badge | undefined =
      own ??
      (worst && {
        text: alerts.length === 1 ? worst.b.text : `${alerts.length} avisos`,
        tone: worst.b.tone,
        title: alerts.map((x) => `${x.s.label}: ${x.b.title || x.b.text}`).join("\n"),
      });
    const freshInside = list.some((s) => fresh.includes(navKey(p, s.id)));
    return line(navKey(p), pageLabel(p), {
      current: p === active,
      onClick: () => onNavigate(p),
      badge: summary ?? (freshInside ? { text: "Nuevo", tone: "ok", title: "Algo de esta pantalla ha cambiado en esta versión. La marca se va al entrar en lo nuevo." } : undefined),
      title: NAV.find((n) => n.id === p)?.help,
    });
  };

  const rocketStatus = useRocketStatus();
  const rocketState = rocketDot(rocketStatus);
  const onRocket = () => {
    // Activa en el escritorio: se saca la barra (como Ctrl+Alt+T). Si no: vuelve al escritorio.
    if (rocketState.active) {
      rocketApi.showBar().catch((e) => toast("error", String(e)));
      return;
    }
    rocketApi.setMode("desktop", "lateral").then(
      () => toast("ok", "La barra de uso rápido vuelve al escritorio"),
      (e) => toast("error", String(e)),
    );
  };

  const fixedButton = (label: string, Icon: LucideIcon, on: boolean, onClick: () => void, title?: string, dot?: "ok" | "warn" | "bad" | "mute") => (
    <button
      onClick={onClick}
      aria-current={on ? "page" : undefined}
      title={title ?? label}
      className={`relative flex w-[76px] flex-col items-center gap-1 rounded-lg px-1 pt-2 pb-1.5 text-[10.5px] leading-tight transition-colors ${
        on ? "text-ink" : "text-mute hover:bg-panel-2 hover:text-ink"
      }`}
    >
      <Icon size={19} strokeWidth={1.6} />
      <span className="max-w-full text-center break-words">{label}</span>
      {dot && <span aria-hidden className={`pointer-events-none absolute top-2 right-5 size-2 rounded-full ${DOT_TONE[dot]}`} />}
    </button>
  );

  const COUNT_TONE = { bad: "bg-bad text-white", warn: "bg-warn text-black", neutral: "bg-neon text-black" } as const;
  const shownFly = fly ? (areas.find((a) => a.id === fly.id) ?? null) : null;
  const flyout =
    fly &&
    shownFly &&
    createPortal(
      <div
        ref={flyRef}
        role="menu"
        aria-label={`Pantallas de ${shownFly.label}`}
        onMouseEnter={() => window.clearTimeout(flyTimer.current)}
        onMouseLeave={() => flyLater(null)}
        onKeyDown={(e) => {
          const items = [...(flyRef.current?.querySelectorAll<HTMLElement>("[role=menuitem]") ?? [])];
          const at = items.indexOf(document.activeElement as HTMLElement);
          if (e.key === "ArrowDown") items[(at + 1) % items.length]?.focus();
          else if (e.key === "ArrowUp") items[(at - 1 + items.length) % items.length]?.focus();
          else if (e.key === "Escape" || e.key === (toRight ? "ArrowLeft" : "ArrowRight")) {
            setFly(null);
            railRef.current?.querySelector<HTMLElement>(`[data-area="${shownFly.id}"] button`)?.focus();
          } else return;
          e.preventDefault();
          e.stopPropagation();
        }}
        style={{ top: Math.max(8, Math.min(fly.top, window.innerHeight - (shownFly.pages.length * 32 + 44))), ...(toRight ? { left: fly.x } : { right: fly.x }) }}
        className="fixed z-[60] min-w-48 rounded-lg border border-line-2 bg-panel p-1 shadow-2xl"
      >
        <div className="px-2.5 pt-1 pb-1 font-mono text-[10.5px] tracking-[0.08em] text-mute uppercase">{shownFly.label}</div>
        {shownFly.pages.map((p) => {
          const b = badgeOf(navKey(p));
          return (
            <button
              key={p}
              role="menuitem"
              data-ctx-page={p}
              onMouseEnter={() => prefetchPage(p)}
              onClick={() => {
                setFly(null);
                setShownId(shownFly.id);
                onNavigate(p);
              }}
              className={`flex h-8 w-full items-center gap-2 rounded-md px-2.5 text-left text-[13px] ${p === active ? "bg-neon/10 text-ink" : "text-dim hover:bg-panel-2 hover:text-ink focus-visible:bg-panel-2 focus-visible:text-ink"}`}
            >
              <span className="min-w-0 flex-1 truncate">{pageLabel(p)}</span>
              {b && <BadgeTag b={b} />}
            </button>
          );
        })}
      </div>,
      document.body,
    );

  // Modo usuario: cinco o seis entradas con nombres llanos, sin árbol de pantallas ni fijados.
  if (prefs.mode === "user") {
    const home = (v: UserView) => () => {
      setUserView(v);
      onNavigate("dashboard");
    };
    const onPanel = active === "dashboard";
    const apps = userPanel.apps.length > 0;
    const view: UserView = userView === "apps" && !apps ? "home" : userView;
    return (
      <aside className={`flex shrink-0 border-line ${sb.position === "right" ? "border-l" : "border-r"}`}>
        <nav ref={railRef} aria-label="Menú" data-tour="sidebar" data-kt-side className="relative isolate flex w-[84px] shrink-0 flex-col items-center gap-0.5 bg-panel py-2">
          <SlideMark within={railRef} kind="rail" />
          {fixedButton("Inicio", Home, onPanel && view === "home", home("home"), "Cómo está tu equipo y lo que puedes hacer")}
          {fixedButton("Herramientas", Wrench, onPanel && view === "tools", home("tools"), "Grabar la pantalla, capturas, velocidad de internet, notas…")}
          {fixedButton("Arreglos", Stethoscope, active === "troubleshoot", () => onNavigate("troubleshoot"), "Los problemas más comunes, con su arreglo paso a paso")}
          {apps && fixedButton("Programas", Package, onPanel && view === "apps", home("apps"), "Los programas que tu técnico dejó para instalar")}
          {fixedButton("Mi equipo", Monitor, active === "machine" || active === "space", () => onNavigate("machine"), "Cómo está el equipo y qué ocupa el disco")}
          {fixedButton("Ayuda remota", Headset, active === "remote", () => onNavigate("remote"), "Para que tu técnico te ayude a distancia")}
          <div className="flex-1" />
          {fixedButton("Barra de uso rápido", Rocket, false, onRocket, rocketState.title, rocketState.tone)}
          {onLock && fixedButton("Bloquear", LockIcon, false, onLock, "Bloquear AdminOps (Ctrl+L)")}
          {fixedButton("Ajustes", SettingsIcon, active === "settings", () => onNavigate("settings"), "Ajustes (Ctrl+,) · Modo usuario")}
        </nav>
      </aside>
    );
  }

  const rail = (
    <nav ref={railRef} aria-label="Áreas" data-tour="sidebar" data-kt-side className={`relative isolate flex w-[84px] shrink-0 flex-col items-center gap-0.5 overflow-y-auto bg-panel py-2 [scrollbar-width:none] ${mini ? "" : sb.position === "right" ? "border-l border-line" : "border-r border-line"}`}>
      <SlideMark within={railRef} kind="rail" />
      {areas.map((a) => {
        const on = !mini ? shown?.id === a.id && (activeArea?.id === a.id || !activeArea) : activeArea?.id === a.id;
        const count = areaCount(a);
        // La lista sale donde ahorra un paso: en las áreas cuyas pantallas no están ya a la vista en el árbol.
        const flies = a.pages.length > 1 && (mini || active === "settings" || shown?.id !== a.id);
        return (
          <div
            key={a.id}
            data-area={a.id}
            className="relative"
            onMouseEnter={(e) => (flies ? flyLater(a, e.currentTarget) : flyLater(null))}
            onMouseLeave={() => flyLater(null)}
            onKeyDown={(e: ReactKeyboardEvent<HTMLDivElement>) => {
              if (!flies || e.key !== (toRight ? "ArrowRight" : "ArrowLeft")) return;
              e.preventDefault();
              window.clearTimeout(flyTimer.current);
              openFly(a, e.currentTarget);
              window.setTimeout(() => flyRef.current?.querySelector<HTMLElement>("[role=menuitem]")?.focus(), 0);
            }}
          >
            {fixedButton(
              a.label,
              a.icon,
              on,
              () => {
                window.clearTimeout(flyTimer.current);
                setFly(null);
                setShownId(a.id);
                onArea(a);
              },
              flies ? `${a.label} · deja el ratón encima para ver sus pantallas` : a.label,
            )}
            {count && (
              <span className={`pointer-events-none absolute top-1 right-3.5 grid h-4 min-w-4 place-items-center rounded-full px-1 font-mono text-[10px] leading-none ${COUNT_TONE[count.tone]}`} title={count.title}>
                {count.n > 99 ? "99+" : count.n}
              </span>
            )}
          </div>
        );
      })}
      {railPins.length > 0 && (
        <>
          <div className="mt-2 mb-0.5 w-12 border-t border-line pt-1.5 text-center font-mono text-[9px] tracking-[0.08em] text-mute uppercase">Fijadas</div>
          {railPins.map((p) => (
            <div key={p} data-ctx-page={p} className="relative">
              {fixedButton(NAV.find((n) => n.id === p)?.tab ?? pageLabel(p), areas.find((a) => a.pages.includes(p))?.icon ?? Pin, false, () => onNavigate(p), `${pageLabel(p)} · clic derecho para quitarla de la columna`)}
              {p === active && <span aria-hidden className="pointer-events-none absolute top-2 right-5 size-1.5 rounded-full bg-neon" />}
            </div>
          ))}
        </>
      )}
      {flyout}
      <div className="flex-1" />
      {fixedButton("Barra de uso rápido", Rocket, false, onRocket, rocketState.title, rocketState.tone)}
      {allowedInMode("tools", prefs.mode) && fixedButton("Herramientas", Wrench, active === "tools", () => onNavigate("tools"), "Herramientas de Windows y atajos de teclado")}
      {onLock && fixedButton("Bloquear", LockIcon, false, onLock, "Bloquear AdminOps (Ctrl+L)")}
      {fixedButton("Ajustes", SettingsIcon, active === "settings", () => onNavigate("settings"), `Ajustes (Ctrl+,) · ${isAdmin ? "Modo técnico" : "Modo usuario"}`)}
      <button
        onClick={() => setSidebar({ mode: mini ? "full" : "mini" })}
        className="mt-1 grid size-8 place-items-center rounded-md text-mute hover:bg-panel-2 hover:text-ink"
        title={mini ? "Mostrar las pantallas de cada área" : "Ocultar las pantallas: solo las áreas"}
        aria-label={mini ? "Mostrar las pantallas de cada área" : "Ocultar las pantallas"}
      >
        {mini === (sb.position === "right") ? <PanelLeftOpen size={16} strokeWidth={1.6} /> : <PanelLeftClose size={16} strokeWidth={1.6} />}
      </button>
    </nav>
  );

  if (mini || active === "settings") return <aside className={`flex shrink-0 border-line ${sb.position === "right" ? "border-l" : "border-r"}`}>{rail}</aside>;

  const recentPages = sb.recents > 0 ? recent.filter((p) => !OUTSIDE_AREAS.includes(p)).slice(0, sb.recents) : [];
  const widthPx = resize.width ?? sb.widthPx ?? WIDTH_PX[sb.width];
  const header = (text: string, right?: ReactNode) => (
    <div className="flex items-baseline justify-between px-2.5 pt-1 pb-1.5 font-mono text-[10.5px] tracking-[0.08em] text-mute uppercase">
      <span>{text}</span>
      {right}
    </div>
  );

  return (
    <aside className={`relative flex shrink-0 border-line ${sb.position === "right" ? "flex-row-reverse border-l" : "border-r"}`}>
      {rail}
      <div style={{ width: `${widthPx}px` }} className="relative flex flex-col bg-panel">
        {/* Borde que se arrastra para cambiar el ancho; doble clic vuelve al de Ajustes. */}
        <div
          onPointerDown={(e) => {
            e.preventDefault();
            resize.start(widthPx);
          }}
          onDoubleClick={() => setSidebar({ widthPx: null })}
          role="separator"
          aria-orientation="vertical"
          aria-label="Ajustar el ancho de la barra lateral"
          title="Arrastra para ajustar el ancho · doble clic para el ancho de siempre"
          className={`absolute inset-y-0 z-20 w-1.5 cursor-col-resize transition-colors hover:bg-neon/40 ${resize.dragging ? "bg-neon/60" : ""} ${
            sb.position === "right" ? "left-0" : "right-0"
          }`}
        />
        <nav aria-label="Pantallas y secciones" data-kt-side className="flex flex-1 flex-col gap-3 overflow-y-auto px-2 pt-3 pb-3">
          {pinned.length > 0 && (
            <div ref={pinRef} className="flex flex-col gap-px">
              {header("Fijados")}
              {pinned.map((k) => {
                const { page, section } = parseNavKey(k);
                return line(k, navLabel(k), {
                  current: section ? isCurrent(page, section) : page === active && !sectionsOf(page).length,
                  onClick: () => onNavigate(page, section),
                  badge: badgeOf(k),
                  still: true,
                  drag: pinReorder.rowProps(k),
                  title: section ? `${pageLabel(page)} › ${navLabel(k)}` : undefined,
                });
              })}
            </div>
          )}
          {recentPages.length > 0 && (
            <div className="flex flex-col gap-px">
              {header("Recientes")}
              {recentPages.map((p) => line(navKey(p), pageLabel(p), { current: p === active, onClick: () => onNavigate(p), still: true }))}
            </div>
          )}
          {shown && (
            <div className="flex flex-col gap-2">
              {header(shown.label, <span>{shown.pages.length}</span>)}
              <div ref={treeRef} className="relative isolate flex flex-col gap-px">
                <SlideMark within={treeRef} />
                {shown.pages.map(pageLines)}
              </div>
            </div>
          )}
        </nav>

        {update && (
          <button
            onClick={() => (update.installable && onUpdate ? onUpdate() : goToPage("settings", "about"))}
            className="mx-2.5 mb-2 flex flex-col gap-0.5 rounded-lg border border-neon/40 bg-neon/5 px-3 py-2.5 text-left transition-colors hover:border-neon"
            title={update.installable ? "Ver novedades e instalar sin salir de AdminOps" : "Ver la versión nueva en Ajustes → Acerca de"}
          >
            <span className="text-xs text-neon">Versión {updateLabel(update)} disponible</span>
            <span className="text-[13px] text-ink">{update.installable ? "Ver novedades y actualizar" : "Ver novedades y descargar"}</span>
          </button>
        )}
        {sessionActive && sb.showSession && (
          <button
            onClick={() => onNavigate("session")}
            className="mx-2.5 mb-2.5 flex flex-col gap-0.5 rounded-lg border border-line px-3 py-2.5 text-left transition-colors hover:border-line-2"
          >
            <span className="flex items-center gap-1.5 text-xs text-mute">
              <span className="size-1.5 rounded-full bg-ok" /> Sesión de servicio
            </span>
            <span className="text-[13px] text-ink">En curso · ver checklist</span>
          </button>
        )}
      </div>
    </aside>
  );
}
