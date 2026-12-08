import { WEB_TICKETS } from "./lib/features";
import { RotateCw } from "lucide-react";
import { SlideMark } from "./components/SlideMark";
import { useNarrow } from "./lib/useNarrow";
import { listen } from "@tauri-apps/api/event";
import { lazy, Suspense, useCallback, useEffect, useMemo, useReducer, useRef, useState } from "react";
import type { PaletteAction } from "./components/CommandPalette";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { ToastProvider } from "./components/feedback";
import { LinkTray, PairPrompt } from "./components/NetLink";
import { SelfCheck } from "./components/SelfCheck";
import { AlertCenter } from "./components/AlertCenter";
import { QuitButton } from "./components/QuitButton";
import { PortableExit } from "./components/PortableExit";
import { MoreMenu } from "./components/MoreMenu";
import { OpenTabs } from "./components/OpenTabs";
import { PageFind } from "./components/PageFind";
import { LockScreen } from "./components/LockScreen";
import { NAV, Sidebar, allowedInMode, areaOf, isPageId, pageLabel, resolvePage, visibleAreas, type Area, type PageId } from "./components/Sidebar";
import { TopBar } from "./components/TopBar";
import { CommOpener } from "./components/CommOpener";
import { useMachineState } from "./lib/machineState";
import { sectionLabel, sectionsOf } from "./lib/sections";
import { setTabsSlot } from "./lib/tabsSlot";
import { PageIdContext, requestSection, useCurrentSections } from "./lib/sectionState";
import { casesApi, knowledgeApi, logQuietly, api, safeStartApi, programsApi, securityApi, updateApi, appApi, appcareApi, lockApi, noteApi, portalsApi, systemApi, troubleshootApi, tweaksApi, workApi, type AppInfo, type LockStatus, type TargetUser, type UpdateInfo, type RocketMode, ROCKET_LAUNCH_EVENT } from "./lib/api";
import { PageActiveContext } from "./lib/pageActive";
import { comboOf, getPrefs, setElevated, usePrefs } from "./lib/prefs";
import { analyze, analyzeQuick } from "./lib/diagRun";
import { lastPortalKey, watchPortals } from "./lib/portalState";
import { isModestMachine, machineSummary } from "./lib/machine";
import { NAVIGATE_EVENT, ONBOARDING_EVENT } from "./lib/navigate";
import { appStarted, appStartMs, codeLoaded, onPerfChange, pageLoads, pageOpened, pagePainted } from "./lib/perf";
import { Dashboard } from "./pages/Dashboard";
import { AuditBanner } from "./components/AuditMode";
import { SafeStartBanner } from "./components/SafeStart";
import { RocketInApp, useRocketMode } from "./components/Rocket";
import { emit } from "@tauri-apps/api/event";
import { UpdateDialog } from "./components/UpdateDialog";
import { PrivacyBanner } from "./components/PrivacyMode";
import { PageHelp } from "./components/PageHelp";
import { TasksIndicator } from "./components/TasksIndicator";
import { CaseBar, NewCaseButton } from "./components/CaseBar";
import { openCase } from "./lib/currentCase";
import { SPLIT_LEFT, SPLIT_RIGHT } from "./lib/split";
import { SYMPTOMS } from "./lib/symptoms";
import { Loading } from "./components/ui";
import { openHelp, useHelp } from "./lib/help";
import { CelebrateLayer } from "./components/Celebrate";
import { ContextMenu } from "./components/ContextMenu";
import { DropLayer } from "./components/DropLayer";
import { UndoLast } from "./components/UndoLast";
import { BootBar } from "./components/BootBar";
import { QuickRead } from "./components/QuickRead";
import { ResumeRibbon, rememberPlace } from "./components/ResumeRibbon";
import { trackBoot } from "./lib/boot";
import { MAX_ALIVE, busyPages, touchAlive, trimAlive } from "./lib/alive";
import { setPrefetcher, setPrefetchRead } from "./lib/prefetch";
import { PALETTE_EVENT } from "./lib/palette";
import { entryFilter, pushHistory, snapshotOf, stepHistory, type HistEntry } from "./lib/history";
import { memRestore } from "./lib/pageMemory";
import { useTypeToFilter } from "./lib/typeFilter";
import { BackButton } from "./components/BackButton";
import { KeyTips } from "./components/KeyTips";
import { ZoomKeys } from "./components/ZoomKeys";
import { PlanResume } from "./components/PlanResume";
import { startTour, tourFor } from "./lib/tour";
import { Tour } from "./components/Tour";
import { DemoBanner } from "./components/DemoMode";

/** Código de cada pantalla, para empezar a cargarlo al pasar el ratón por la barra lateral. */
const PAGE_CODE: Partial<Record<PageId, () => Promise<unknown>>> = {
  processes: () => import("./pages/Processes"),
  tickets: () => import("./pages/Tickets"),
  mail: () => import("./pages/Tickets"),
  teams: () => import("./pages/Tickets"),
  remote: () => import("./pages/Remote"),
  settings: () => import("./pages/SettingsPage"),
  troubleshoot: () => import("./pages/Troubleshoot"),
  contacts: () => import("./pages/Contacts"),
  knowledge: () => import("./pages/Knowledge"),
  agenda: () => import("./pages/Agenda"),
  repair: () => import("./pages/TweaksPage"),
};
/** Código de la pestaña que se abre (para que, tras la página, ya esté también su pestaña). */
const TAB_CODE: Partial<Record<PageId, () => Promise<unknown>>> = {
  apps: () => import("./pages/Software"),
  software: () => import("./pages/Software"),
  winupdate: () => import("./pages/WindowsUpdate"),
  install: () => import("./pages/Install"),
  uninstall: () => import("./pages/Uninstall"),
  bloatware: () => import("./pages/Bloatware"),
  tweaks: () => import("./pages/TweaksPage"),
  startup: () => import("./pages/Startup"),
  profiles: () => import("./pages/Profiles"),
  recipes: () => import("./pages/Recipes"),
  machine: () => import("./pages/Diagnostics"),
  diagnostics: () => import("./pages/Diagnostics"),
  hardware: () => import("./pages/Hardware"),
  security: () => import("./pages/Security"),
  history: () => import("./pages/History"),
  router: () => import("./pages/Router"),
  devices: () => import("./pages/Devices"),
  network: () => import("./pages/Network"),
  nettools: () => import("./pages/NetTools"),
  tools: () => import("./pages/Tools"),
  shortcuts: () => import("./pages/Shortcuts"),
  session: () => import("./pages/Session"),
  report: () => import("./pages/Report"),
  data: () => import("./pages/Migrate"),
  migrate: () => import("./pages/Migrate"),
  vault: () => import("./pages/Vault"),
  wipe: () => import("./pages/Wipe"),
  recover: () => import("./pages/Recover"),
  family: () => import("./pages/Family"),
  space: () => import("./pages/Space"),
  people: () => import("./pages/People"),
  clients: () => import("./pages/Clients"),
  inventory: () => import("./pages/Inventory"),
  stations: () => import("./pages/Stations"),
  printers: () => import("./pages/Printers"),
  shares: () => import("./pages/Shares"),
  users: () => import("./pages/Users"),
  accounts: () => import("./pages/Accounts"),
  domain: () => import("./pages/Domain"),
};
setPrefetcher((p) => {
  const page = resolvePage(p)[0];
  if (page === "dashboard") return;
  void (PAGE_CODE[page] ?? (() => import("./pages/Merged")))().catch(() => {});
  void TAB_CODE[p]?.().catch(() => {});
});
// Pantallas de solo consulta: su primera lectura también se adelanta (queda en la memoria de lecturas).
setPrefetchRead("startup", "startup", systemApi.listStartup);
setPrefetchRead("uninstall", "programs", programsApi.list);
setPrefetchRead("security", "security-audit", securityApi.audit);
setPrefetchRead("winupdate", "winupdate-history", updateApi.history);

// Solo el Panel se carga al abrir la app; el resto de páginas, al visitarlas.
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- cada página tiene sus propias props
const lazyPage = <T extends string>(name: T, load: () => Promise<Record<T, React.ComponentType<any>>>) =>
  lazy(() => {
    const t = performance.now();
    return load().then((m) => {
      codeLoaded(t);
      return { default: m[name] };
    });
  });

/** Se pinta junto a la página: cuando aparece, la página ya está en pantalla. */
function PaintMark({ page }: { page: string }) {
  useEffect(() => pagePainted(page), [page]);
  return null;
}
// Ventanas que se abren poco: se cargan al usarlas.
const WorkshopScreen = lazyPage("WorkshopScreen", () => import("./components/WorkshopScreen"));
const About = lazyPage("About", () => import("./components/About"));
const HelpCenter = lazyPage("HelpCenter", () => import("./components/HelpCenter"));
const CommandPalette = lazyPage("CommandPalette", () => import("./components/CommandPalette"));
const Onboarding = lazyPage("Onboarding", () => import("./components/Onboarding"));
const TweaksPage = lazyPage("TweaksPage", () => import("./pages/TweaksPage"));
const Processes = lazyPage("Processes", () => import("./pages/Processes"));
const DiskTools = lazyPage("DiskTools", () => import("./pages/Merged"));
const Tickets = lazyPage("Tickets", () => import("./pages/Tickets"));
const Remote = lazyPage("Remote", () => import("./pages/Remote"));
const SettingsPage = lazyPage("SettingsPage", () => import("./pages/SettingsPage"));
const Troubleshoot = lazyPage("Troubleshoot", () => import("./pages/Troubleshoot"));
const Contacts = lazyPage("Contacts", () => import("./pages/Contacts"));
const Knowledge = lazyPage("Knowledge", () => import("./pages/Knowledge"));
const Apps = lazyPage("Apps", () => import("./pages/Merged"));
const WindowsToolbox = lazyPage("WindowsToolbox", () => import("./pages/Merged"));
const ServiceSession = lazyPage("ServiceSession", () => import("./pages/Merged"));
const DataTools = lazyPage("DataTools", () => import("./pages/Merged"));
const AccountsAndDomain = lazyPage("AccountsAndDomain", () => import("./pages/Merged"));
const MachineState = lazyPage("MachineState", () => import("./pages/Merged"));
const PrintersAndShares = lazyPage("PrintersAndShares", () => import("./pages/Merged"));
const MyNetwork = lazyPage("MyNetwork", () => import("./pages/Merged"));
const Workstations = lazyPage("Workstations", () => import("./pages/Merged"));
const InventoryPage = lazyPage("InventoryPage", () => import("./pages/Merged"));
const Agenda = lazyPage("Agenda", () => import("./pages/Agenda"));
const PeopleAndClients = lazyPage("PeopleAndClients", () => import("./pages/Merged"));
const WindowsTweaks = lazyPage("WindowsTweaks", () => import("./pages/Merged"));
const RecipesAndProfiles = lazyPage("RecipesAndProfiles", () => import("./pages/Merged"));

/** Páginas que son una lista de ajustes del catálogo, por categoría. */
const TWEAK_PAGES: Partial<Record<PageId, string>> = {
  repair: "repair",
};

const LAST_PAGE = "adminops.lastPage";
/** Página que va al lado del portal en la pantalla dividida (se recuerda). */
const SPLIT_KEY = "adminops.split";

/** Página donde vive el portal de cada tipo (para precargar solo el que toca). */
const PORTAL_PAGE = { inventory: "inventory", mail: "mail", teams: "teams" } as const;
/** Páginas que se mantienen vivas a la vez; la menos usada se descarta al pasar de aquí. */
/** «Análisis rápido» pedido desde el icono junto al reloj. */
const TRAY_QUICK_SCAN = "adminops-tray-quick-scan";

/** Acciones de «Todo AdminOps» que se ejecutan al momento: clave, ajuste que las hace, título y otras formas de decirlo. */
const DO_NOW: [string, string, string, string][] = [
  ["print-queue", "repair.print-queue", "Vaciar la cola de impresión", "impresora atascada no imprime cola spooler trabajos"],
  ["audio", "repair.audio", "Reiniciar el sonido", "audio no suena altavoz microfono servicio"],
  ["explorer", "repair.explorer", "Reiniciar el Explorador", "barra de tareas colgada escritorio explorer"],
  ["dns", "cleanup.dns-cache", "Vaciar la caché de DNS", "dns pagina no carga flushdns"],
  ["temp", "cleanup.user-temp", "Limpiar los temporales del usuario", "temp basura liberar espacio"],
  ["time", "repair.time-sync", "Sincronizar la hora", "reloj hora mal fecha"],
  ["icons", "repair.icon-cache", "Reconstruir la caché de iconos", "iconos en blanco mal"],
];

/** Si la interfaz tardó más que esto en empezar, el arranque fue lento y no se precarga nada. */
const SLOW_START_MS = 5000;

/** La última versión con la que se abrió AdminOps (para enseñar sus novedades una vez). */
const SEEN_VERSION_KEY = "adminops-seen-version";
function seenVersion(): string | null {
  try {
    return localStorage.getItem(SEEN_VERSION_KEY);
  } catch {
    return null;
  }
}
function rememberVersion(v: string) {
  try {
    localStorage.setItem(SEEN_VERSION_KEY, v);
  } catch {
    /* sin almacenamiento: se volverán a enseñar, sin más */
  }
}

/** Página de inicio elegida en Ajustes, o la última visitada (Diagnóstico no: se ejecuta solo al abrirlo). */
function initialPage(): PageId {
  const prefs = getPrefs();
  if (prefs.mode === "user") return "dashboard";
  const start = prefs.startPage;
  // Una pantalla apagada (lib/features.ts) que se hubiera elegido o fuera la última no se abre.
  if (start !== "last" && isPageId(start) && allowedInMode(resolvePage(start)[0], prefs.mode)) return resolvePage(start)[0];
  try {
    const p = localStorage.getItem(LAST_PAGE);
    if (p && p !== "diagnostics" && isPageId(p) && allowedInMode(resolvePage(p)[0], prefs.mode)) return resolvePage(p)[0];
  } catch {
    /* sin almacenamiento */
  }
  return "dashboard";
}


/**
 * Pantallas sin «Volver a leer»: no leen nada del equipo (son tuyas o de AdminOps)
 * o ya se actualizan solas. F5 sigue valiendo en todas.
 */
const NO_RELOAD: PageId[] = ["dashboard", "settings", "tools", "contacts", "agenda", "knowledge", "recipes", "session"];

const TECH_WELCOME = "adminops.bienvenida-tecnico";

function techWelcomeSeen(): boolean {
  try {
    return localStorage.getItem(TECH_WELCOME) === "1";
  } catch {
    return true;
  }
}

export default function App() {
  const [page, setPage] = useState<PageId>(() => {
    // La primera página se mide desde que se abrió la ventana (arranque completo).
    const p = initialPage();
    appStarted();
    pageOpened(p, 0);
    return p;
  });
  // Páginas ya montadas: abrir una nueva se mide (se marca antes de pintarla).
  const aliveRef = useRef<PageId[]>([]);
  // Sección o ajuste a resaltar al llegar desde un hallazgo del diagnóstico o la búsqueda.
  const [focus, setFocus] = useState<string | null>(null);
  // Historial de pantallas para Alt+← / Alt+→, los botones laterales del ratón y la flecha de la cabecera.
  // Cada entrada guarda la pantalla, su scroll y lo que recuerda (filtros, orden, pestaña).
  const back = useRef<HistEntry<PageId>[]>([]);
  const forward = useRef<HistEntry<PageId>[]>([]);
  const [, bumpHistory] = useReducer((n: number) => n + 1, 0);
  const pageRef = useRef(page);
  pageRef.current = page;
  const navigate = useCallback((to: PageId, focusOn: string | null = null) => {
    // Las páginas que se unieron a otras llevan a la nueva, en su pestaña.
    const [p, f] = resolvePage(to, focusOn);
    // En modo usuario, lo que no está permitido no se abre por ningún camino
    // (Ctrl+K, un aviso, un enlace de una solución…).
    if (!allowedInMode(p, getPrefs().mode)) return;
    if (p !== pageRef.current && !aliveRef.current.includes(p)) pageOpened(p);
    if (p !== pageRef.current) {
      back.current = pushHistory(back.current, snapshotOf(pageRef.current));
      forward.current = [];
      bumpHistory();
    }
    setPage(p);
    setFocus(f);
  }, []);
  /** Ir a una pantalla y, si se dice, a una de sus secciones. */
  const goTo = useCallback(
    (to: PageId, section: string | null = null) => {
      navigate(to, section);
      if (section) requestSection(resolvePage(to)[0], section);
    },
    [navigate],
  );
  /** Va a una entrada del historial: la pantalla vuelve con su filtro, su pestaña y su scroll. */
  const openEntry = useCallback((e: HistEntry<PageId>) => {
    memRestore(e.page, e.mem);
    setPage(e.page);
    setFocus(null);
    // El scroll se pone cuando la pantalla ya está pintada (si hubo que abrirla de nuevo, tarda un poco).
    let tries = 0;
    const put = () => {
      const el = document.querySelector<HTMLElement>(`[data-page="${e.page}"]`);
      if (el && !el.hidden) el.scrollTop = e.scroll;
      if (++tries < 8 && (!el || el.hidden || Math.abs(el.scrollTop - e.scroll) > 2)) window.setTimeout(put, 60);
    };
    window.requestAnimationFrame(() => window.requestAnimationFrame(put));
  }, []);
  /** Atrás o adelante, de uno en uno o saltando `skip` entradas más (el menú de la flecha). */
  const goHistory = useCallback(
    (dir: "back" | "forward", skip = 0) => {
      const from = dir === "back" ? back : forward;
      const to = dir === "back" ? forward : back;
      // Lo que el modo usuario no permite no se abre por ningún camino.
      const step = stepHistory(from.current, to.current, snapshotOf(pageRef.current), skip, (x) => allowedInMode(x.page, getPrefs().mode));
      if (!step) return;
      from.current = step.from;
      to.current = step.to;
      bumpHistory();
      openEntry(step.target);
    },
    [openEntry],
  );
  // Cuando la primera página está lista, el resumen del arranque va al registro
  // técnico: así se comparan versiones con datos (Ajustes → Rendimiento lo detalla).
  useEffect(() => {
    let logged = false;
    const off = onPerfChange(() => {
      const first = pageLoads().find((l) => l.at === 0);
      if (logged || !first) return;
      logged = true;
      void import("./components/PerfPanel").then(({ fetchTiming, startupSummary }) =>
        fetchTiming()
          // Con el equipo delante: los mismos milisegundos no significan lo mismo
          // en un i7 con 32 GB que en un portátil de hace ocho años.
          .then((t) => appApi.logTiming(`${machineSummary()} · ${startupSummary(t, first)}`))
          .catch(logQuietly("App")),
      );
    });
    return off;
  }, []);
  // Abrir a salvo: si AdminOps se cierra de golpe, se sabrá en qué pantalla estaba (ver safestart.rs).
  useEffect(() => {
    const t = window.setTimeout(() => safeStartApi.page(pageLabel(page)).catch(logQuietly("App")), 800);
    return () => window.clearTimeout(t);
  }, [page]);
  // Diálogos compartidos que llevan a otra página (p. ej. enviar el informe con el Correo).
  useEffect(() => {
    const f = (e: Event) => {
      const { page: p, focus: f } = (e as CustomEvent<{ page: string; focus: string | null }>).detail;
      if (isPageId(p)) navigate(p, f);
    };
    window.addEventListener(NAVIGATE_EVENT, f);
    return () => window.removeEventListener(NAVIGATE_EVENT, f);
  }, [navigate]);
  // «Volver a ver la bienvenida» (Ajustes → General).
  useEffect(() => {
    const f = () => setOnboarding(true);
    window.addEventListener(ONBOARDING_EVENT, f);
    return () => window.removeEventListener(ONBOARDING_EVENT, f);
  }, []);
  // Al pulsar un aviso de Windows, Windows trae AdminOps al frente. Como el
  // aviso no dice cuál se pulsó, si acaba de salir uno se abre la campana con lo
  // pendiente, en vez de dejar al técnico buscándolo.
  const [alertSignal, setAlertSignal] = useState(0);
  useEffect(() => {
    let notifiedAt = 0;
    const un = listen("alert-notified", () => (notifiedAt = Date.now()));
    // Lo que se pide desde el icono junto al reloj y hace la interfaz.
    const tray = listen<string>("tray-action", ({ payload }) => {
      if (payload === "alerts") setAlertSignal((n) => n + 1);
      // Al pulsar el aviso de un dispositivo recién conectado que no funciona.
      if (payload === "connected") navigate("machine", "connected");
      // «Ver todas las notas» desde la barra de uso rápido.
      if (payload === "notebook") navigate("knowledge", "notebook");
      if (payload === "quick-scan") window.dispatchEvent(new Event(TRAY_QUICK_SCAN));
      if (payload === "portable-exit") window.dispatchEvent(new Event("adminops:portable-exit"));
    });
    const onFocus = () => {
      if (notifiedAt && Date.now() - notifiedAt < 2 * 60_000) {
        notifiedAt = 0;
        setAlertSignal((n) => n + 1);
      }
    };
    window.addEventListener("focus", onFocus);
    return () => {
      window.removeEventListener("focus", onFocus);
      void un.then((f) => f());
      void tray.then((f) => f());
    };
  }, [navigate]);

  // Portales: el estado de cada vista web se escucha desde el principio y el
  // último portal usado de cada tipo se precarga, para que al entrar ya esté listo.
  useEffect(() => {
    watchPortals();
    // Cada vista precargada es un proceso de navegador entero, y el correo y
    // Teams son de las webs más pesadas que existen. Antes se precargaba el
    // último portal de CADA tipo: hasta cuatro navegadores abiertos por detrás
    // sin que el técnico hubiera pedido ninguno. Ahora solo el último usado, y
    // en un equipo justo de recursos ninguno.
    if (!getPrefs().preloadPortals || isModestMachine()) return;
    const t = setTimeout(() => {
      let id: string | null = null;
      try {
        // Con Tickets e Inventario web apagados (lib/features.ts) solo se precargan Correo y Teams.
        id = WEB_TICKETS ? localStorage.getItem(lastPortalKey("")) : null;
        for (const k of WEB_TICKETS ? (["inventory", "mail", "teams"] as const) : (["mail", "teams"] as const)) {
          const v = localStorage.getItem(lastPortalKey(k));
          if (v && localStorage.getItem(LAST_PAGE) === PORTAL_PAGE[k]) id = v;
        }
      } catch {
        /* sin almacenamiento */
      }
      // Un arranque lento (pendrive, equipo ocupado) no se carga con otro navegador más.
      if (!id || (appStartMs() ?? 0) > SLOW_START_MS) return;
      const [w, h] = [Math.max(800, window.innerWidth - 260), Math.max(500, window.innerHeight - 140)];
      void portalsApi.preload(id, w, h).catch(logQuietly("App"));
      // Bien entrada la sesión: primero que termine de abrirse la aplicación y
      // de leer lo del Panel (a los 8 s coincidía con todo lo demás).
    }, 20_000);
    // Cada vista web es un proceso: las que llevan mucho sin verse se cierran
    // (al volver a entrar se abren de nuevo y la sesión de la web sigue).
    const idle = setInterval(() => void portalsApi.closeIdle().catch(logQuietly("App")), 10 * 60_000);
    return () => {
      clearTimeout(t);
      clearInterval(idle);
    };
  }, []);
  // «Diagnosticar al abrir»: se lanza cuando la ventana ya está pintada, sin
  // competir con la carga de la primera página.
  useEffect(() => {
    if (!getPrefs().diagnoseOnOpen) return;
    const t = setTimeout(() => void analyze().catch(logQuietly("App")), 2500);
    return () => clearTimeout(t);
  }, []);
  // Última pestaña visitada de cada área: la barra lateral vuelve a ella.
  const lastByArea = useRef<Record<string, PageId>>({});
  useEffect(() => {
    const a = areaOf(page);
    if (a) lastByArea.current[a.id] = page;
  }, [page]);
  const openArea = useCallback(
    (a: Area) => navigate(getPrefs().sidebar.areaClick === "first" ? a.pages[0] : (lastByArea.current[a.id] ?? a.pages[0])),
    [navigate],
  );
  // Páginas recientes (para la sección «Recientes» de la barra lateral).
  const [recent, setRecent] = useState<PageId[]>([]);
  useEffect(() => {
    setRecent((r) => [page, ...r.filter((x) => x !== page)].slice(0, 10));
  }, [page]);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [workshop, setWorkshop] = useState(false);
  // Texto con el que se abre Ctrl+K (desde el clic derecho o un error).
  const [paletteQuery, setPaletteQuery] = useState("");
  useEffect(() => {
    const f = (e: Event) => {
      setPaletteQuery((e as CustomEvent<string>).detail ?? "");
      setPaletteOpen(true);
    };
    window.addEventListener(PALETTE_EVENT, f);
    return () => window.removeEventListener(PALETTE_EVENT, f);
  }, []);
  const [onboarding, setOnboarding] = useState(false);
  // El cohete de «Optimizar ya»: dentro de AdminOps solo en modo «app» (el del escritorio es otra ventana).
  const [rocketInit, setRocketInit] = useState<RocketMode | null>(null);
  useEffect(() => {
    workApi
      .settings()
      .then((s) => setRocketInit(s.rocket ?? "desktop"))
      .catch(logQuietly("App.rocket"));
  }, []);
  const rocketMode = useRocketMode(rocketInit);
  const [isAdmin, setIsAdmin] = useState<boolean | null>(null);
  const [targetUser, setTargetUser] = useState<TargetUser | null>(null);
  const [appInfo, setAppInfo] = useState<AppInfo | null>(null);
  const [aboutOpen, setAboutOpen] = useState(false);
  // La ayuda es una ventana encima de todo: los portales (vistas nativas) se ocultan mientras.
  const helpOpen = useHelp() !== null;
  const [alertsOpen, setAlertsOpen] = useState(false);
  // Un diálogo del caso está abierto: tapa los portales como cualquier otro diálogo.
  const [caseDialog, setCaseDialog] = useState(false);
  // Pantalla dividida: el portal a la izquierda y esta página a la derecha.
  const [split, setSplitState] = useState<PageId | null>(() => {
    try {
      const v = localStorage.getItem(SPLIT_KEY);
      return v && SPLIT_RIGHT.includes(v as PageId) ? (v as PageId) : null;
    } catch {
      return null;
    }
  });
  const setSplit = useCallback((p: PageId | null) => {
    setSplitState(p);
    try {
      if (p) localStorage.setItem(SPLIT_KEY, p);
      else localStorage.removeItem(SPLIT_KEY);
    } catch {
      /* sin almacenamiento */
    }
  }, []);
  const [sessionActive, setSessionActive] = useState(false);
  const [update, setUpdate] = useState<UpdateInfo | null>(null);
  // La ventana de «Versión nueva»: sale sola una vez por arranque y se vuelve a abrir desde la barra lateral.
  const [updateOpen, setUpdateOpen] = useState(false);
  // Aviso de versión nueva (Ajustes → General), unos segundos después de abrir.
  useEffect(() => {
    const t = window.setTimeout(() => {
      workApi
        .settings()
        .then((s) => (s.checkUpdates ? appcareApi.checkUpdate() : null))
        .then((u) => {
          if (!u?.newer) return;
          setUpdate(u);
          if (u.installable) setUpdateOpen(true);
        })
        .catch(logQuietly("App"));
      // No corre prisa: que no compita con las primeras lecturas del Panel.
    }, 30_000);
    return () => window.clearTimeout(t);
  }, []);
  const prefs = usePrefs();
  const machine = useMachineState();
  const sections = useCurrentSections();
  // Páginas vivas (las más recientes primero) y cuántas veces se ha recargado cada una.
  const [alive, setAlive] = useState<PageId[]>([page]);
  const [reloads, setReloads] = useState<Partial<Record<PageId, number>>>({});
  aliveRef.current = alive;
  // La pantalla de la derecha de la vista dividida no se descarta aunque sea de las más viejas.
  const splitKeep = useRef<PageId | null>(null);
  useEffect(() => {
    setAlive((a) => (a[0] === page ? a : touchAlive(a, page, MAX_ALIVE, splitKeep.current, busyPages() as PageId[])));
    setOpened((t) => (t.includes(page) ? t : [...t, page]));
  }, [page]);
  // Pestañas: las pantallas vivas, en el orden en que se abrieron.
  const [opened, setOpened] = useState<PageId[]>([page]);
  const openTabs = opened.filter((p) => alive.includes(p));
  const tabsRef = useRef<PageId[]>([]);
  tabsRef.current = openTabs;
  const closeTab = useCallback(
    (p: PageId) => {
      const list = tabsRef.current;
      if (list.length < 2) return;
      // Si es la que se mira, se pasa a la de al lado (la de la derecha, o la de la izquierda si era la última).
      if (p === pageRef.current) {
        const i = list.indexOf(p);
        navigate(list[i + 1] ?? list[i - 1]);
      }
      setOpened((t) => t.filter((x) => x !== p));
      setAlive((a) => a.filter((x) => x !== p));
    },
    [navigate],
  );
  const [findOpen, setFindOpen] = useState(false);
  // La pantalla dividida está puesta si se está en un portal y hay página para el lado.
  const splitOn = split !== null && SPLIT_LEFT.includes(page) && allowedInMode(split, prefs.mode);
  splitKeep.current = splitOn ? split : null;
  // La página de la derecha tiene que estar montada, aunque no sea la actual.
  useEffect(() => {
    if (splitOn && split) setAlive((a) => (a.includes(split) ? a : trimAlive([...a, split], MAX_ALIVE, split, busyPages() as PageId[])));
  }, [splitOn, split]);
  // Bloqueo con PIN o contraseña: null mientras se consulta (no se enseña nada hasta saberlo).
  const [lock, setLock] = useState<LockStatus | null>(null);
  const [locked, setLocked] = useState<boolean | null>(null);
  const lastActivity = useRef(Date.now());
  const loadLock = useCallback(() => {
    lockApi
      .status()
      .then((s) => {
        setLock(s);
        setLocked((l) => (l === null ? s.enabled : l && s.enabled));
      })
      .catch(() => setLocked(false));
  }, []);
  useEffect(() => {
    loadLock();
    window.addEventListener("adminops-lock", loadLock);
    return () => window.removeEventListener("adminops-lock", loadLock);
  }, [loadLock]);
  // Bloqueo por inactividad.
  useEffect(() => {
    if (!lock?.enabled || !lock.idleMinutes) return;
    const touch = () => (lastActivity.current = Date.now());
    const events = ["pointerdown", "pointermove", "keydown", "wheel"] as const;
    events.forEach((ev) => window.addEventListener(ev, touch, { passive: true }));
    const t = window.setInterval(() => {
      if (Date.now() - lastActivity.current > lock.idleMinutes * 60_000) setLocked(true);
    }, 15_000);
    return () => {
      events.forEach((ev) => window.removeEventListener(ev, touch));
      window.clearInterval(t);
    };
  }, [lock]);

  useEffect(() => {
    try {
      localStorage.setItem(LAST_PAGE, page);
    } catch {
      /* sin almacenamiento */
    }
  }, [page]);

  // Si los permisos se supieron tarde (equipo lento) y la pantalla abierta no es de este modo, al Panel.
  useEffect(() => {
    if (!allowedInMode(page, prefs.mode)) setPage("dashboard");
  }, [page, prefs.mode]);

  const lockRef = useRef(false);
  lockRef.current = !!lock?.enabled;
  const lockedRef = useRef(false);
  lockedRef.current = locked !== false;

  // Atajos: Ctrl+K buscar, Ctrl+, ajustes, Ctrl+L bloquear, Alt+←/→ historial.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // Bloqueada: ningún atajo actúa por debajo de la pantalla de bloqueo.
      if (lockedRef.current) return;
      // Alguien ya lo atendió (p. ej. Alt+1…5 de Ctrl+K): no se vuelve a interpretar.
      if (e.defaultPrevented) return;
      // Atajos propios (Ajustes → Navegación). Mientras se asigna uno, no actúan.
      const combo = comboOf(e);
      const target = combo && !document.body.dataset.recordingShortcut ? getPrefs().shortcuts[combo] : undefined;
      if (target && NAV.some((n) => n.id === target)) {
        e.preventDefault();
        navigate(target);
        return;
      }
      if (((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") || (e.key === "F1" && !e.ctrlKey && !e.altKey && !e.shiftKey)) {
        e.preventDefault();
        setPaletteQuery("");
        setPaletteOpen((o) => !o);
      } else if (e.key === "F11" && !e.ctrlKey && !e.altKey && !e.shiftKey) {
        e.preventDefault();
        setWorkshop((w) => !w);
      } else if (e.ctrlKey && e.key.toLowerCase() === "l" && lockRef.current) {
        e.preventDefault();
        setLocked(true);
      } else if (e.key === "F5" && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        const p = pageRef.current;
        if (p !== "dashboard" && p !== "settings") setReloads((r) => ({ ...r, [p]: (r[p] ?? 0) + 1 }));
      } else if (e.ctrlKey && e.key === ",") {
        e.preventDefault();
        navigate("settings");
      } else if (e.altKey && (e.key === "ArrowLeft" || e.key === "ArrowRight")) {
        e.preventDefault();
        goHistory(e.key === "ArrowLeft" ? "back" : "forward");
      } else if (e.ctrlKey && !e.altKey && e.key.toLowerCase() === "f") {
        // Buscar en la pantalla actual (Ctrl+K es para toda la app).
        e.preventDefault();
        setFindOpen(true);
      } else if (e.ctrlKey && e.key === "Tab" && getPrefs().pageTabs) {
        e.preventDefault();
        const list = tabsRef.current;
        const i = list.indexOf(pageRef.current);
        if (list.length > 1) navigate(list[(i + (e.shiftKey ? -1 : 1) + list.length) % list.length]);
      } else if (e.ctrlKey && !e.shiftKey && e.key.toLowerCase() === "w" && getPrefs().pageTabs) {
        e.preventDefault();
        closeTab(pageRef.current);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [navigate, goHistory, closeTab]);

  // Botones laterales del ratón: el 4.º (button 3) vuelve y el 5.º (button 4) avanza.
  useEffect(() => {
    const side = (e: MouseEvent) => {
      if (e.button !== 3 && e.button !== 4) return;
      e.preventDefault();
      if (e.type === "mouseup" && !lockedRef.current) goHistory(e.button === 3 ? "back" : "forward");
    };
    window.addEventListener("mouseup", side);
    window.addEventListener("mousedown", side);
    window.addEventListener("auxclick", side);
    return () => {
      window.removeEventListener("mouseup", side);
      window.removeEventListener("mousedown", side);
      window.removeEventListener("auxclick", side);
    };
  }, [goHistory]);

  // Escribir sin tener el foco en un campo filtra la lista de la pantalla.
  useTypeToFilter(() => locked !== false || paletteOpen || workshop || onboarding || aboutOpen || helpOpen || findOpen || alertsOpen || caseDialog || updateOpen);

  useEffect(() => {
    trackBoot("permisos", api.isAdmin())
      .then((admin) => {
        setIsAdmin(admin);
        if (typeof admin === "boolean") setElevated(admin);
        // «Abrir en modo técnico en este equipo»: una vez por arranque (si se dice que no al aviso, se queda en modo
        // usuario). Viniendo de «Volver a modo usuario» no se pide (lo decide el backend con `--modo-usuario`).
        if (admin) return;
        let tried = false;
        try {
          tried = sessionStorage.getItem("adminops.techTried") === "1";
          sessionStorage.setItem("adminops.techTried", "1");
        } catch {
          /* sin almacenamiento */
        }
        if (!tried) void api.techOnOpen().then((t) => { if (t.relaunch) void api.relaunchAsAdmin().catch(() => {}); }, () => {});
      })
      .catch(() => setIsAdmin(false));
    trackBoot("usuario del equipo", systemApi.targetUser()).then(setTargetUser).catch(logQuietly("App"));
    trackBoot("datos de AdminOps", appApi.info())
      .then((info) => {
        setAppInfo(info);
        // Solo para capturas y mediciones (scripts/bench.ps1 -Page): "tickets,dashboard"
        // abre la primera página y pasa a la siguiente cada 5 s.
        const seq = (info.startPage ?? "").split(",").filter((p) => NAV.some((n) => n.id === p)) as PageId[];
        seq.forEach((p, i) => window.setTimeout(() => setPage(resolvePage(p)[0]), i * 5000));
        // Primer arranque: asistente (no en las capturas automáticas).
        if (!info.startPage)
          trackBoot("ajustes", workApi.settings())
            .then((s) => {
              // AdminOps abre sin administrador, así que la bienvenida de la primera vez es la corta (la del
              // usuario). La del técnico sale la primera vez que se abre en modo técnico, si aún no dijo quién es.
              setOnboarding(!s.onboarded || (getPrefs().mode === "admin" && !s.technician.trim() && !techWelcomeSeen()));
              // La primera vez que se abre una versión nueva, sus novedades (una sola vez).
              // Con recorrido de esta versión, el recorrido (que acaba ofreciendo las novedades); si no, las novedades.
              if (s.onboarded && seenVersion() !== info.version) {
                if (tourFor(info.version)) window.setTimeout(() => startTour(info.version), 1500);
                else openHelp("news");
              }
              rememberVersion(info.version);
            })
            .catch(logQuietly("App"));
      })
      .catch(logQuietly("App"));
    // La visita en curso no hace falta para pintar: después de lo esencial.
    const late = window.setTimeout(() => trackBoot("sesión de servicio", workApi.session()).then((s) => setSessionActive(!!s)).catch(logQuietly("App")), 1500);
    return () => window.clearTimeout(late);
  }, []);

  const actions = useMemo<PaletteAction[]>(
    () => [
      ...(isAdmin === false ? [{ id: "admin", title: "Pasar a modo técnico (administrador)", keywords: "administrador reiniciar elevar uac tecnico", run: () => void api.relaunchAsAdmin() }] : []),
      { id: "support", title: "Crear paquete de soporte", subtitle: "Registro y último diagnóstico en un .zip", run: () => void appApi.supportPackage() },
      {
        id: "escalate",
        title: "Paquete de pruebas para escalar",
        subtitle: "Volcados, eventos, CBS, sistema y lo hecho en el caso, en un zip con resumen",
        keywords: "escalar microsoft fabricante pruebas logs volcados zip soporte compañero",
        run: async () => {
          const c = await casesApi.current().catch(() => null);
          const acts = c ? await casesApi.actions().catch(() => []) : [];
          const summary = c
            ? `CASO${c.ticket ? ` ${c.ticket}` : ""}${c.person ? ` · ${c.person}` : ""}${c.machine ? ` · ${c.machine}` : ""}\n\nSÍNTOMA Y NOTAS\n${c.notes || "(sin notas)"}\n\nLO PROBADO\n${acts.map((a) => `- ${a.ok ? "bien" : "falló"}: ${a.title}`).join("\n") || "(nada apuntado)"}`
            : "Sin caso abierto: describe aquí el síntoma, lo probado y lo que falló antes de enviarlo.";
          const path = await knowledgeApi.escalate(summary);
          return `Paquete creado: ${path}`;
        },
      },
      { id: "workshop", title: "Pantalla de taller", subtitle: "Cifras enormes del equipo y de lo que se está haciendo (F11)", keywords: "monitor grande pantalla completa temperatura progreso clonar estres", run: () => setWorkshop(true) },
      { id: "help-guide", title: "Guía de AdminOps", subtitle: "Qué hace cada pantalla y cómo se usa", keywords: "ayuda manual glosario como usar documentacion", run: () => openHelp("guide") },
      { id: "help-tour", title: "Ver el recorrido de novedades", subtitle: "Lo nuevo de esta versión, señalado en la pantalla", keywords: "recorrido tour novedades guia nuevo que hay", run: () => startTour() },
      { id: "help-news", title: "Novedades de cada versión", subtitle: "Lo que se ha añadido desde la primera", keywords: "cambios version changelog nuevo", run: () => openHelp("news") },
      { id: "help-report", title: "Reportar un problema", subtitle: "Prepara el correo para el autor con el diagnóstico adjunto", keywords: "fallo error bug soporte contacto", run: () => openHelp("report") },
      { id: "help-terms", title: "Términos de uso", keywords: "licencia responsabilidad garantia legal", run: () => openHelp("terms") },
      // Cosas que se hacen al momento, sin salir de donde estás: el resultado sale abajo.
      ...DO_NOW.map(([id, tweak, title, keywords]) => ({
        id: `do:${id}`,
        title,
        subtitle: "Se hace al pulsar Intro",
        keywords,
        run: () => tweaksApi.run(tweak).then((r) => `${title}: ${r.message}`),
      })),
      { id: "do:restore-point", title: "Crear un punto de restauración", subtitle: "Se hace al pulsar Intro", keywords: "restaurar sistema punto copia antes de cambiar", run: () => tweaksApi.createRestorePoint().then(() => "Punto de restauración creado.") },
      {
        id: "do:quick-scan",
        title: "Análisis rápido del equipo",
        subtitle: "Se hace al pulsar Intro: una primera mirada en segundos",
        keywords: "diagnostico rapido revisar mirar estado",
        run: () =>
          analyzeQuick().then((d) => {
            const n = d.findings.filter((f) => f.severity !== "info").length;
            return n ? `Análisis rápido: ${n} ${n === 1 ? "cosa que atender" : "cosas que atender"}. Está en Diagnóstico.` : "Análisis rápido: nada urgente.";
          }),
      },
      { id: "diag", title: "Ejecutar un diagnóstico", run: () => navigate("diagnostics") },
      { id: "report", title: "Generar informe PDF", run: () => navigate("report") },
      { id: "shortcut", title: "Añadir un acceso directo propio", run: () => navigate("tools") },
      { id: "join", title: "Unir el equipo a un dominio", run: () => navigate("domain") },
      { id: "newuser", title: "Crear un usuario local", run: () => navigate("users") },
      { id: "setup", title: "Volver a abrir el asistente de inicio", run: () => setOnboarding(true) },
      { id: "case", title: "Nuevo caso", subtitle: "Lo que hagas queda apuntado y la resolución se redacta sola", keywords: "ticket incidencia caso abrir atender", run: () => openCase() },
      { id: "minimon", title: "Mini monitor siempre encima", subtitle: "Una ventanita con procesador, memoria, temperatura y red", keywords: "monitor flotante widget vigilar temperatura cpu ram encima", run: () => workApi.miniMonitor() },
      { id: "note", title: "Nota nueva", subtitle: "También con Ctrl+Alt+N, aunque AdminOps esté minimizado", keywords: "telefono llamada apuntar nota rapida notas", run: () => noteApi.open() },
      { id: "clip", title: "Recorte de pantalla", subtitle: "Tapa solo rutas, usuario y equipo; queda en el portapapeles para el ticket", keywords: "captura pantallazo imagen recortes ocr privacidad", run: () => noteApi.screenClip() },
      {
        id: "redact",
        title: "Tapar datos personales del portapapeles",
        subtitle: "Para una captura hecha fuera de AdminOps: rutas, usuario y equipo, con el OCR de Windows",
        keywords: "ocr privacidad captura recorte ocultar censurar",
        run: () =>
          void noteApi.redactClipboard().then(
            (r) => window.dispatchEvent(new CustomEvent("adminops:clip", { detail: r })),
            (e) => window.dispatchEvent(new CustomEvent("adminops:clip", { detail: { covered: 0, words: 0, error: String(e) } })),
          ),
      },
      // Síntomas: abren «Solucionar problemas» y lo comprueban.
      ...SYMPTOMS.map((s) => ({ id: `trouble:${s.id}`, title: `Solucionar: ${s.title}`, subtitle: s.hint, keywords: `${s.keywords} problema arreglar no funciona`, run: () => navigate("troubleshoot", s.id) })),
      ...(rocketMode === "desktop" || rocketMode === "app"
        ? [{ id: "rocket", title: "Optimizar ya", subtitle: "El cohete: memoria, temporales y DNS, sin cerrar nada", keywords: "cohete optimizar acelerar limpiar memoria ram temporales rapido lento", run: () => void emit(ROCKET_LAUNCH_EVENT) }]
        : []),
      { id: "lostwin", title: "Traer ventanas perdidas a la pantalla", subtitle: "Solucionar problemas → Pantalla o monitor", keywords: "ventana fuera pantalla monitor desaparecio perdida segundo monitor mover traer", run: () => navigate("troubleshoot", "display") },
      { id: "go:notebook", title: "Notas", subtitle: "Conocimiento → Notas: el cuaderno", keywords: "notas apuntes cuaderno nota rapida libreta", run: () => navigate("knowledge", "notebook") },
      { id: "go:usb",title: "Memorias USB: bloquear o solo lectura", subtitle: "Este equipo → Seguridad", keywords: "usb pendrive memoria bloquear solo lectura copiar datos almacenamiento extraible", run: () => navigate("security") },
      { id: "go:defaults", title: "Programas predeterminados", subtitle: "Programas → Predeterminados", keywords: "pdf adobe navegador chrome edge abrir con asociacion csv excel predeterminado", run: () => navigate("apps", "defaults") },
      { id: "netrepair", title: "Reparar la red", subtitle: "DNS, IP y adaptadores, con antes y después", keywords: "internet conexion winsock tcp ip renovar", run: () => navigate("network") },
      { id: "wifistate", title: "Estado de la Wi-Fi", subtitle: "Reiniciar la tarjeta, ahorro de energía, adaptadores fantasma", keywords: "wifi tarjeta adaptador driver codigo 10", run: () => navigate("network") },
      // Páginas que ahora son pestañas de otra: se siguen encontrando por su nombre.
      ...(WEB_TICKETS
        ? [{ id: "go:webinventory", title: "Inventario web de la empresa", subtitle: "Soporte → Inventario → Inventario web", keywords: "inventario web intranet portal empresa", run: () => navigate("inventory", "webinventory") }]
        : []),
      { id: "go:localaccount", title: "Pasar el equipo a una cuenta local", subtitle: "Cuentas → salir de Entra ID o de la cuenta de Microsoft", keywords: "cuenta profesional azure entra desconectar local microsoft", run: () => navigate("accounts") },
      { id: "go:winupdate", title: "Windows Update", subtitle: "Actualizaciones → Windows Update", keywords: "parches actualizaciones windows", run: () => navigate("winupdate") },
      { id: "go:devices", title: "Dispositivos en la red", subtitle: "Red → Dispositivos", keywords: "escanear red ip mac intrusos", run: () => navigate("devices") },
      { id: "go:inventory", title: "Inventario de equipos", subtitle: "Soporte → Inventario", keywords: "equipos clientes renovar", run: () => navigate("inventory") },
      { id: "go:repair", title: "Reparaciones de Windows", subtitle: "Solucionar problemas → Reparaciones", keywords: "sfc dism reparar winsock", run: () => navigate("repair") },
      { id: "sheet", title: "Ficha del equipo", subtitle: "Modelo, serie, licencia, red… para el inventario", keywords: "inventario serie numero modelo garantia licencia", run: () => navigate("hardware", "sheet") },
      { id: "newsolution", title: "Nueva solución", subtitle: "Apuntar lo que funcionó", keywords: "conocimiento base problema", run: () => navigate("knowledge", "solution:") },
      { id: "notes", title: "Notas de este equipo y de esta red", keywords: "apuntar recordar nota", run: () => navigate("knowledge", "notes") },
      { id: "recipes", title: "Preparar un equipo nuevo", keywords: "plantilla receta preparar instalar bloatware dominio usuario", run: () => navigate("recipes") },
      { id: "stations", title: "Comprobar puestos", subtitle: "Qué equipos responden y cuáles necesitan atención", keywords: "equipos oficina ping disco reinicio", run: () => navigate("stations") },
      { id: "backup", title: "Copia de seguridad cifrada de mis datos", keywords: "backup usb contactos restaurar", run: () => navigate("settings") },
      { id: "timeline", title: "Línea de tiempo del equipo", subtitle: "Qué cambió y qué pasó, por días", keywords: "historial eventos cambios arranques actualizaciones drivers", run: () => navigate("history") },
      { id: "wifion", title: "Encender la Wi-Fi", keywords: "wifi radio activar", run: () => troubleshootApi.fix("wifi.radio.on") },
      { id: "wifioff", title: "Apagar la Wi-Fi", keywords: "wifi radio desactivar", run: () => troubleshootApi.fix("wifi.radio.off") },
      { id: "bton", title: "Encender el Bluetooth", keywords: "bluetooth radio activar", run: () => troubleshootApi.fix("bt.radio.on") },
      { id: "btoff", title: "Apagar el Bluetooth", keywords: "bluetooth radio desactivar", run: () => troubleshootApi.fix("bt.radio.off") },
      { id: "gpureset", title: "Reiniciar el driver de la gráfica", subtitle: "Win+Ctrl+Shift+B: la pantalla parpadea un segundo", keywords: "pantalla negra monitor video grafica", run: () => troubleshootApi.fix("display.reset") },
      { id: "project", title: "Elegir cómo usar las pantallas", subtitle: "Duplicar, extender, solo una (Win+P)", keywords: "monitor proyector duplicar extender", run: () => troubleshootApi.fix("display.project") },
      ...[
        ["sound", "Configuración de sonido", "audio altavoces salida"],
        ["apps-volume", "Mezclador de volumen", "audio volumen aplicaciones"],
        ["display", "Configuración de pantalla", "monitor resolucion escala"],
        ["bluetooth", "Configuración de Bluetooth", "emparejar dispositivos"],
        ["network-wifi", "Redes Wi-Fi de Windows", "wifi conectar"],
        ["printers", "Impresoras y escáneres", "impresora anadir"],
      ].map(([uri, title, kw]) => ({ id: `open:${uri}`, title, subtitle: "Abre Configuración de Windows", keywords: kw, run: () => troubleshootApi.fix(`open:ms-settings:${uri}`) })),
    ],
    [isAdmin, navigate, rocketMode],
  );

  const areaTabsRef = useRef<HTMLDivElement>(null);
  // Al bajar en una pantalla, la cabecera se compacta (con un margen para que no parpadee).
  const [compact, setCompact] = useState(false);
  const onPageScroll = useCallback((e: React.UIEvent<HTMLDivElement>) => {
    const top = e.currentTarget.scrollTop;
    setCompact((c) => (c ? top > 20 : top > 70));
  }, []);
  useEffect(() => {
    const el = document.querySelector<HTMLElement>(`[data-page="${page}"]`);
    setCompact((el?.scrollTop ?? 0) > 70);
  }, [page]);
  const nav = NAV.find((n) => n.id === page)!;
  const area = areaOf(page);
  // Con la barra de solo áreas, las pantallas del área van como pestañas bajo el título.
  const narrow = useNarrow();
  // En modo usuario el menú no enseña pantallas: las de «Mi equipo» van siempre como pestañas.
  const showTabs = prefs.sidebar.mode === "mini" || narrow || prefs.mode === "user";
  const tabs = showTabs ? (visibleAreas(page).find((a) => a.pages.includes(page))?.pages ?? []) : [];
  // La ruta de arriba: área › pantalla › sección.
  const section = sectionLabel(page, sections[page] ?? sectionsOf(page)[0]?.id);
  // Dónde se está, para ofrecer «Seguir donde lo dejaste» la próxima vez.
  const sectionId = sections[page] ?? null;
  useEffect(() => rememberPlace(page, sectionId), [page, sectionId]);
  // El hueco de la cabecera para las pestañas de la pantalla a la vista.
  const tabsSlotRef = useCallback((el: HTMLDivElement | null) => setTabsSlot(page, el), [page]);

  // Cada página se construye una vez y se mantiene viva al cambiar de página (conserva sus datos,
  // su scroll y lo que esté haciendo). Se vuelve a cargar con «Recargar» o al cerrar la app.
  const renderPage = (p: PageId) => {
    const category = TWEAK_PAGES[p];
    if (p === "dashboard") return <Dashboard isAdmin={!!isAdmin} onNavigate={navigate} />;
    if (p === "processes") return <Processes isAdmin={!!isAdmin} />;
    if (p === "troubleshoot") return <Troubleshoot isAdmin={!!isAdmin} focus={p === page ? focus : null} onNavigate={(x: PageId) => navigate(x)} />;
    if (p === "tweaks") return <WindowsTweaks isAdmin={!!isAdmin} focus={p === page ? focus : null} />;
    if (p === "machine") return <MachineState isAdmin={!!isAdmin} focus={p === page ? focus : null} onNavigate={navigate} />;
    if (p === "apps") return <Apps isAdmin={!!isAdmin} focus={p === page ? focus : null} />;
    if (p === "tools") return <WindowsToolbox isAdmin={!!isAdmin} focus={p === page ? focus : null} />;
    if (p === "data") return <DataTools focus={p === page ? focus : null} onNavigate={(x: PageId) => navigate(x)} isAdmin={!!isAdmin} />;
    if (p === "space") return <DiskTools isAdmin={!!isAdmin} focus={p === page ? focus : null} onNavigate={navigate} />;
    if (p === "session") return <ServiceSession onSessionChange={setSessionActive} focus={p === page ? focus : null} />;
    if (p === "agenda") return <Agenda onNavigate={navigate} focus={p === page ? focus : null} />;
    if (p === "people") return <PeopleAndClients focus={p === page ? focus : null} />;
    if (p === "contacts") return <Contacts focus={p === page ? focus : null} onNavigate={navigate} />;
    if (p === "knowledge") return <Knowledge focus={p === page ? focus : null} onNavigate={navigate} />;
    if (p === "recipes") return <RecipesAndProfiles isAdmin={!!isAdmin} focus={p === page ? focus : null} />;
    if (p === "stations") return <Workstations focus={focus} onNavigate={navigate} />;
    if (p === "inventory") return <InventoryPage covered={aboutOpen || helpOpen || paletteOpen || onboarding || alertsOpen || caseDialog || updateOpen || locked !== false || p !== page} focus={p === page ? focus : null} />;
    if (p === "users") return <AccountsAndDomain isAdmin={!!isAdmin} focus={p === page ? focus : null} />;
    if (p === "printers") return <PrintersAndShares isAdmin={!!isAdmin} focus={p === page ? focus : null} />;
    if (p === "tickets") return <Tickets split={split} onSplit={setSplit} covered={aboutOpen || helpOpen || paletteOpen || onboarding || alertsOpen || caseDialog || updateOpen || locked !== false || p !== page} />;
    if (p === "mail") return <Tickets kind="mail" split={split} onSplit={setSplit} covered={aboutOpen || helpOpen || paletteOpen || onboarding || alertsOpen || caseDialog || updateOpen || locked !== false || p !== page} />;
    if (p === "teams") return <Tickets kind="teams" split={split} onSplit={setSplit} covered={aboutOpen || helpOpen || paletteOpen || onboarding || alertsOpen || caseDialog || updateOpen || locked !== false || p !== page} />;
    if (p === "router") return <MyNetwork isAdmin={!!isAdmin} covered={aboutOpen || helpOpen || paletteOpen || onboarding || alertsOpen || caseDialog || updateOpen || locked !== false || p !== page} focus={p === page ? focus : null} />;
    if (p === "remote") return <Remote isAdmin={!!isAdmin} />;
    if (p === "settings") return <SettingsPage appInfo={appInfo} onNavigate={(x: PageId) => navigate(x)} focus={p === page ? focus : null} />;
    if (category) return <TweaksPage category={category} isAdmin={!!isAdmin} focus={p === page ? focus : null} />;
    return null;
  };

  return (
    <ToastProvider>
      {/* La primera vez de una versión nueva: se comprueba a sí misma. */}
      <SelfCheck />
      {locked !== false && (locked === null ? <div className="fixed inset-0 z-[100] bg-void" /> : <LockScreen kind={lock?.kind ?? "password"} onUnlock={() => {
        lastActivity.current = Date.now();
        setLocked(false);
      }} />)}
      <div className="flex h-full flex-col">
      <TopBar
        state={machine}
        isAdmin={isAdmin}
        targetUser={targetUser}
        appInfo={appInfo}
        onAbout={() => setAboutOpen(true)}
        onSearch={() => setPaletteOpen(true)}
        onNavigate={goTo}
        right={
          <>
            <NewCaseButton hidden={false} />
            <UndoLast />
            <TasksIndicator onNavigate={goTo} />
            <MoreMenu onWorkshop={() => setWorkshop(true)} portable={!!appInfo?.portable} />
            <QuitButton portable={appInfo?.portable ?? false} />
            <AlertCenter onNavigate={(p, s) => goTo(p, s ?? null)} onOpenChange={setAlertsOpen} openSignal={alertSignal} />
          </>
        }
      />
      <div className={`flex min-h-0 flex-1 ${prefs.sidebar.position === "right" ? "flex-row-reverse" : ""}`}>
        <Sidebar
          active={page}
          onArea={openArea}
          onNavigate={goTo}
          isAdmin={isAdmin}
          badges={machine.badges}
          sessionActive={sessionActive}
          onLock={lock?.enabled ? () => setLocked(true) : undefined}
          update={update}
          onUpdate={() => setUpdateOpen(true)}
          recent={recent}
        />
        <main className="flex min-w-0 flex-1 flex-col">
          <DemoBanner />
          <SafeStartBanner />
          <AuditBanner />
          <PrivacyBanner />
          <CaseBar onOpenChange={setCaseDialog} />
          {prefs.pageTabs && openTabs.length > 1 && <OpenTabs tabs={openTabs} current={page} onPick={(p) => navigate(p)} onClose={closeTab} />}
          <ResumeRibbon current={page} onGo={goTo} />
          <header data-compact={compact} className="page-head flex flex-wrap items-stretch gap-x-3 border-b border-line px-8">
            {/* Una línea (1.4): atrás, la pantalla, su aviso si lo hay y sus pestañas (las pone la propia pantalla, ver tabsSlot). */}
            <div className="flex min-w-0 shrink-0 items-center gap-2 py-2.5">
              <BackButton
                entries={[...back.current]
                  .reverse()
                  .filter((e) => allowedInMode(e.page, prefs.mode))
                  .slice(0, 10)
                  .map((e) => ({ label: pageLabel(e.page), filter: entryFilter(e) }))}
                onBack={() => goHistory("back")}
                onJump={(i) => goHistory("back", i)}
              />
              <h1 className="flex min-w-0 items-center gap-2 text-[19px] font-semibold tracking-tight">
                <span className="truncate" title={area ? `${area.label} › ${pageLabel(nav.id)}${section ? ` › ${section}` : ""}` : undefined}>
                  {pageLabel(nav.id)}
                </span>
                <PageHelp text={nav.help} />
              </h1>
              <QuickRead page={page} badges={machine.badges} onGo={(sec) => goTo(page, sec)} />
            </div>
            <div key={page} ref={tabsSlotRef} className="flex min-w-0 flex-1 items-stretch" />
            <div className="flex shrink-0 items-center gap-2">
              {page === "dashboard" ? (
                <span className="text-xs text-mute">En vivo · cada {prefs.refreshMs / 1000} s</span>
              ) : (
                !NO_RELOAD.includes(page) && (
                  <button
                    onClick={() => setReloads((r) => ({ ...r, [page]: (r[page] ?? 0) + 1 }))}
                    className="ico-spin grid size-7 place-items-center rounded-md text-mute transition-colors hover:bg-panel-2 hover:text-ink"
                    title="Volver a leer esta pantalla desde cero (F5)"
                    aria-label="Volver a leer esta pantalla"
                  >
                    <RotateCw size={14} />
                  </button>
                )
              )}
            </div>
            {/* Con la barra en «solo áreas», las pantallas del área van debajo, como pestañas. */}
            {showTabs && tabs.length > 1 && (
              <div ref={areaTabsRef} className="no-scrollbar relative isolate flex basis-full gap-1 overflow-x-auto border-t border-line">
                <SlideMark within={areaTabsRef} kind="underline" />
                {tabs.map((t) => (
                  <button
                    key={t}
                    onClick={() => navigate(t)}
                    aria-current={t === page ? "page" : undefined}
                    className={`-mb-px shrink-0 border-b-2 border-transparent px-3 py-1.5 text-[13px] transition-colors ${t === page ? "font-medium text-ink" : "text-dim hover:text-ink"}`}
                  >
                    {pageLabel(t)}
                  </button>
                ))}
              </div>
            )}
          </header>
          <div className="relative min-h-0 flex-1">
            {findOpen && <PageFind page={page} onClose={() => setFindOpen(false)} />}
            {alive.map((p) => {
              const left = splitOn && p === page;
              const right = splitOn && p === split;
              const visible = p === page || right;
              const pos = left ? "inset-y-0 left-0 w-[56%] border-r border-line" : right ? "inset-y-0 right-0 w-[44%]" : "inset-0";
              return (
              <div key={`${p}-${reloads[p] ?? 0}`} data-page={p} hidden={!visible} onScroll={p === page ? onPageScroll : undefined} className={`absolute overflow-y-auto ${pos}`}>
                <PageIdContext.Provider value={p}>
                <PageActiveContext.Provider value={visible}>
                  <ErrorBoundary onHome={() => navigate("dashboard")}>
                    <Suspense fallback={<Loading page />}>
                      {renderPage(p)}
                      <PaintMark page={p} />
                    </Suspense>
                  </ErrorBoundary>
                </PageActiveContext.Provider>
                </PageIdContext.Provider>
              </div>
              );
            })}
          </div>
        </main>
      </div>
      </div>
      <Suspense fallback={null}>
        {aboutOpen && <About open onClose={() => setAboutOpen(false)} appInfo={appInfo} />}
        {helpOpen && <HelpCenter version={appInfo?.version ?? ""} />}
        {paletteOpen && <CommandPalette open onClose={() => setPaletteOpen(false)} onNavigate={navigate} onSection={goTo} badges={machine.badges} actions={actions} initialQuery={paletteQuery} />}
      </Suspense>
      {workshop && (
        <Suspense fallback={null}>
          <WorkshopScreen onClose={() => setWorkshop(false)} host={machine.ctx?.computerName ?? ""} />
        </Suspense>
      )}
      {update && <UpdateDialog info={update} open={updateOpen && locked === false} onClose={() => setUpdateOpen(false)} />}
      <BootBar />
      <PlanResume />
      <KeyTips disabled={locked !== false} />
      <ZoomKeys disabled={locked !== false} />
      <Tour version={appInfo?.version ?? ""} />
      <CelebrateLayer />
      {rocketMode === "app" && locked === false && <RocketInApp />}
      <PortableExit appInfo={appInfo} />
      <ContextMenu />
      <DropLayer onNavigate={goTo} />
      {/* Teams y el Correo: como se haya elegido, o pregunta la primera vez. */}
      <CommOpener onAdminOps={(p) => navigate(p)} />
      {/* Otro AdminOps de la red pide administrar este equipo: lo acepta quien esté delante. */}
      <PairPrompt />
      {/* Lo que los equipos enlazados están haciendo ahora, a la vista aunque se cierre su ventana. */}
      {locked === false && <LinkTray />}
      {onboarding && (
        <Suspense fallback={null}>
          <Onboarding
            onDone={(goTo: "diagnostics" | "dashboard") => {
              setOnboarding(false);
              try {
                if (getPrefs().mode === "admin") localStorage.setItem(TECH_WELCOME, "1");
              } catch {
                /* sin almacenamiento */
              }
              navigate(goTo);
            }}
          />
        </Suspense>
      )}
    </ToastProvider>
  );
}
