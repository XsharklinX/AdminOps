// Páginas que agrupan varias vistas relacionadas en pestañas, para que cada
// cosa esté en un solo sitio (Red, Usuarios y cuentas, Inventario, Optimizar
// Windows…).
import { WEB_TICKETS } from "../lib/features";
import { BookCopy, DatabaseBackup, ClipboardList, Cog, Download, EyeOff, FileText, Gauge, GitCompare, MessageCircleQuestion, Globe, Activity, Building2, Cpu, Usb, Video, FolderKey, HardDrive, History as HistoryIcon, Keyboard, Languages, Layers, Link2, Monitor, Network as NetworkIcon, Printer, ScanLine, UserRound, Lock, Package, PackageMinus, PlayCircle, Power, Radar, Router as RouterIcon, Search, ShieldCheck, Sparkles, Stethoscope, Store, Trash2, Undo2, Wrench, X, Users, FileCheck2 } from "lucide-react";
import { Suspense, useEffect, useState, type ReactNode } from "react";
import { Loading } from "../components/ui";
import { lazyTab } from "../lib/lazyTab";
import { PageTabs, TabPanels, TabPin, type PageTab } from "../components/PageTabs";
import type { PageId } from "../components/Sidebar";
import { tabLetters } from "../lib/keytips";
import { navKey } from "../lib/sections";
import { onSectionRequest, reportSection, usePageId } from "../lib/sectionState";
import { usePageMemory } from "../lib/pageMemory";
const Devices = lazyTab(() => import("./Devices"), "Devices");
const Accounts = lazyTab(() => import("./Accounts"), "Accounts");
const Diagnostics = lazyTab(() => import("./Diagnostics"), "Diagnostics");
const Hardware = lazyTab(() => import("./Hardware"), "Hardware");
const Connected = lazyTab(() => import("./Connected"), "Connected");
const Displays = lazyTab(() => import("./Displays"), "Displays");
const NetUsage = lazyTab(() => import("./NetUsage"), "NetUsage");
const KeyboardPage = lazyTab(() => import("./Keyboard"), "Keyboard");
const History = lazyTab(() => import("./History"), "History");
const Security = lazyTab(() => import("./Security"), "Security");
const Bloatware = lazyTab(() => import("./Bloatware"), "Bloatware");
const DefaultApps = lazyTab(() => import("./DefaultApps"), "DefaultApps");
const Domain = lazyTab(() => import("./Domain"), "Domain");
const Family = lazyTab(() => import("./Family"), "Family");
const Install = lazyTab(() => import("./Install"), "Install");
const Printers = lazyTab(() => import("./Printers"), "Printers");
const Scanners = lazyTab(() => import("./Scanners"), "Scanners");
const Drivers = lazyTab(() => import("./Drivers"), "Drivers");
const Shares = lazyTab(() => import("./Shares"), "Shares");
const Inventory = lazyTab(() => import("./Inventory"), "Inventory");
const Migrate = lazyTab(() => import("./Migrate"), "Migrate");
const Profiles = lazyTab(() => import("./Profiles"), "Profiles");
const Recipes = lazyTab(() => import("./Recipes"), "Recipes");
const Recover = lazyTab(() => import("./Recover"), "Recover");
const Report = lazyTab(() => import("./Report"), "Report");
const Session = lazyTab(() => import("./Session"), "Session");
const People = lazyTab(() => import("./People"), "People");
const Clients = lazyTab(() => import("./Clients"), "Clients");
const Disks = lazyTab(() => import("./Disks"), "Disks");
const Backups = lazyTab(() => import("./Backups"), "Backups");
const PartitionsTab = lazyTab(() => import("../components/DiskPartitions"), "PartitionsTab");
const Space = lazyTab(() => import("./Space"), "Space");
const Shortcuts = lazyTab(() => import("./Shortcuts"), "Shortcuts");
const Startup = lazyTab(() => import("./Startup"), "Startup");
const Tools = lazyTab(() => import("./Tools"), "Tools");
const Uninstall = lazyTab(() => import("./Uninstall"), "Uninstall");
const Vault = lazyTab(() => import("./Vault"), "Vault");
const Wipe = lazyTab(() => import("./Wipe"), "Wipe");
const Router = lazyTab(() => import("./Router"), "Router");
const Network = lazyTab(() => import("./Network"), "Network");
const NetTools = lazyTab(() => import("./NetTools"), "NetTools");
const Software = lazyTab(() => import("./Software"), "Software");
const Stations = lazyTab(() => import("./Stations"), "Stations");
const NetPCs = lazyTab(() => import("./NetPCs"), "NetPCs");
const LinkBoard = lazyTab(() => import("../components/NetLink"), "LinkBoard");
const Tickets = lazyTab(() => import("./Tickets"), "Tickets");
const TweaksPage = lazyTab(() => import("./TweaksPage"), "TweaksPage");
const WindowsUpdate = lazyTab(() => import("./WindowsUpdate"), "WindowsUpdate");
const UsersPage = lazyTab(() => import("./Users"), "Users");
const PerfHistory = lazyTab(() => import("./PerfHistory"), "PerfHistory");
const Boots = lazyTab(() => import("./Boots"), "Boots");
const Peripherals = lazyTab(() => import("./Peripherals"), "Peripherals");
const NetWatch = lazyTab(() => import("./NetWatch"), "NetWatch");
const AskPc = lazyTab(() => import("../components/AskPc"), "AskPc");
const FaultRecorder = lazyTab(() => import("../components/FaultRecorder"), "FaultRecorder");
const WhatChanged = lazyTab(() => import("../components/WhatChanged"), "WhatChanged");

/** Pestaña elegida (o la que pide un enlace) y las ya visitadas, que se mantienen montadas. */
function useTabs<T extends string>(
  tabs: PageTab<T>[],
  focus: string | null | undefined,
) {
  const first = tabs[0].id;
  // La pestaña se recuerda por pantalla: al volver (o con «atrás») sale la misma.
  const [tab, setTab] = usePageMemory<T>(`tab:${first}`, () =>
    tabs.some((t) => t.id === focus) ? (focus as T) : first,
  );
  const [seen, setSeen] = useState<T[]>([tab]);
  // Las ya visitadas siguen montadas; una que llega por «atrás» cuenta también.
  const visited = seen.includes(tab) ? seen : [...seen, tab];
  const choose = (t: T) => {
    setTab(t);
    setSeen(visited.includes(t) ? visited : [...visited, t]);
  };
  useEffect(() => {
    if (focus && tabs.some((t) => t.id === focus)) choose(focus as T);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- solo cuando llega un foco nuevo; `choose` y `tabs` cambian en cada render
  }, [focus]);
  // La barra lateral marca la sección a la vista, y puede pedir otra.
  const page = usePageId();
  useEffect(() => {
    if (page) reportSection(page, tab);
  }, [page, tab]);
  useEffect(() => {
    if (!page) return;
    return onSectionRequest(page, (s) => {
      if (tabs.some((t) => t.id === s)) choose(s as T);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `choose` y `tabs` cambian en cada render; basta con la página
  }, [page]);
  return { tab, visited, choose };
}

/** Grupo de pestañas: arriba sale el grupo y, dentro, una fila corta de píldoras. */
export interface TabGroup<T extends string> {
  id: string;
  label: string;
  help?: string;
  tabs: T[];
}

/** Grupos y la fila de píldoras del grupo a la vista (Estado del equipo, 1.4). */
function GroupTabs<T extends string>({
  groups,
  tabs,
  tab,
  choose,
}: {
  groups: TabGroup<T>[];
  tabs: PageTab<T>[];
  tab: T;
  choose: (t: T) => void;
}) {
  const page = usePageId();
  const current = groups.find((g) => g.tabs.includes(tab)) ?? groups[0];
  // Al volver a un grupo sale la píldora que se dejó abierta en él.
  const [last, setLast] = usePageMemory<Record<string, T>>("tab-groups", () => ({}));
  useEffect(() => {
    if (last[current.id] !== tab) setLast({ ...last, [current.id]: tab });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- solo al cambiar de pestaña
  }, [tab]);
  const pills = current.tabs.map((id) => tabs.find((t) => t.id === id)!).filter(Boolean);
  const letters = tabLetters(pills.map((p) => p.short ?? p.label));
  return (
    <>
      <PageTabs
        tabs={groups.map((g) => ({ id: g.id, label: g.label, help: g.help }))}
        value={current.id}
        onChange={(id) => {
          const g = groups.find((x) => x.id === id)!;
          choose(last[g.id] && g.tabs.includes(last[g.id]) ? last[g.id] : g.tabs[0]);
        }}
        pinnable={false}
      />
      {pills.length > 1 && (
        <div role="tablist" aria-label={current.label} className="mx-auto flex w-full max-w-(--page-max) shrink-0 flex-wrap gap-1.5 px-6 pt-4">
          {pills.map((p, i) => (
            <button
              key={p.id}
              role="tab"
              data-kt={letters[i]}
              aria-selected={p.id === tab}
              onClick={() => choose(p.id)}
              title={p.help}
              className={`group/tab relative flex items-center gap-1.5 rounded-full border px-3 py-1 text-[12.5px] transition-colors ${
                p.id === tab ? "border-neon/50 bg-neon/10 font-medium text-ink" : "border-line text-dim hover:border-line-2 hover:text-ink"
              }`}
            >
              {p.short ?? p.label}
              {page && <TabPin k={navKey(page, p.id)} label={p.label} />}
            </button>
          ))}
        </div>
      )}
    </>
  );
}

function Tabbed<T extends string>({
  tabs,
  focus,
  render,
  groups,
}: {
  tabs: PageTab<T>[];
  focus?: string | null;
  render: (t: T, visible: boolean) => ReactNode;
  groups?: TabGroup<T>[];
}) {
  const { tab, visited, choose } = useTabs(tabs, focus);
  return (
    <div className="flex h-full flex-col">
      {groups ? <GroupTabs groups={groups} tabs={tabs} tab={tab} choose={choose} /> : <PageTabs tabs={tabs} value={tab} onChange={choose} />}
      <TabPanels
        value={tab}
        visited={visited}
        render={(t) => <Suspense fallback={<Loading page />}>{render(t, t === tab)}</Suspense>}
      />
    </div>
  );
}

type AppsTab = "update" | "winupdate" | "install" | "uninstall" | "bloatware" | "defaults";
const APPS: PageTab<AppsTab>[] = [
  {
    id: "update",
    label: "Actualizar",
    icon: <Package size={14} />,
    help: "Programas con versión nueva según winget. Puedes actualizarlos en lote o ignorar los que no quieras tocar.",
  },
  {
    id: "winupdate",
    label: "Windows Update",
    icon: <ShieldCheck size={14} />,
    help: "Actualizaciones de Windows: cuáles faltan, instalarlas, pausarlas y ocultar la que dé problemas.",
  },
  {
    id: "install",
    label: "Instalar",
    icon: <Download size={14} />,
    help: "Instala programas en lote desde un catálogo comprobado (147 programas) o buscando en winget. La vista «Empresa» deja fuera juegos y programas de uso personal, y con «Personalizar» eliges qué se muestra. Tus listas se guardan para reutilizarlas.",
  },
  {
    id: "uninstall",
    label: "Desinstalar",
    icon: <PackageMinus size={14} />,
    help: "Desinstala uno o varios programas, en silencio cuando se puede, y limpia lo que dejan atrás: carpetas, accesos directos y entradas del registro.",
  },
  {
    id: "bloatware",
    label: "Bloatware",
    icon: <Store size={14} />,
    help: "Apps preinstaladas de Microsoft Store que se pueden quitar, con una recomendación para cada una.",
  },
  {
    id: "defaults",
    label: "Predeterminados",
    icon: <FileCheck2 size={14} />,
    help: "Qué programa abre los PDF, la web, los CSV, Word, Excel, las imágenes y el correo, y ponerlo como en la oficina.",
  },
];

/** Todo lo que se hace con los programas del equipo, en un solo sitio. */
export function Apps({
  isAdmin,
  focus,
}: {
  isAdmin: boolean;
  focus?: string | null;
}) {
  return (
    <Tabbed
      tabs={APPS}
      focus={focus}
      render={(t) =>
        t === "update" ? (
          <Software isAdmin={isAdmin} />
        ) : t === "winupdate" ? (
          <WindowsUpdate isAdmin={isAdmin} />
        ) : t === "install" ? (
          <Install isAdmin={isAdmin} />
        ) : t === "uninstall" ? (
          <Uninstall isAdmin={isAdmin} />
        ) : t === "defaults" ? (
          <DefaultApps isAdmin={isAdmin} />
        ) : (
          <Bloatware isAdmin={isAdmin} />
        )
      }
    />
  );
}

type NetTab = "router" | "devices" | "speed" | "usage" | "watch" | "tools";
const NET: PageTab<NetTab>[] = [
  {
    id: "router",
    label: "Red y router",
    icon: <RouterIcon size={14} />,
    help: "El router de esta red: su panel, la Wi-Fi y su contraseña.",
  },
  {
    id: "devices",
    label: "Dispositivos",
    icon: <Radar size={14} />,
    help: "Todo lo que está conectado a la red, con su función y su responsable; puedes vigilar los que importan.",
  },
  {
    id: "speed",
    label: "Velocidad y diagnóstico",
    icon: <Gauge size={14} />,
    help: "Test de velocidad, estado de la conexión, reparar la red, la hora del equipo, la carpeta compartida que no abre y controlar la Wi-Fi.",
  },
  {
    id: "usage",
    label: "Uso de la red",
    icon: <NetworkIcon size={14} />,
    help: "Qué programa sube y baja cuánto, en vivo y por programa, a dónde se conecta y cuánto movió hoy. Dice cuándo uno satura la línea y deja pausar OneDrive 2 horas.",
  },
  {
    id: "watch",
    label: "Vigilante de la conexión",
    icon: <Radar size={14} />,
    help: "Se deja en marcha y apunta cada corte: cuándo, cuánto duró y si fallaba el router o Internet. El resumen se copia para el proveedor.",
  },
  {
    id: "tools",
    label: "Herramientas de red",
    icon: <Wrench size={14} />,
    help: "Ping, traceroute, puertos abiertos, DNS, archivo hosts y calculadora de red.",
  },
];

/** Todo lo de la red: router y Wi-Fi, lo que hay conectado, velocidad y herramientas. */
export function MyNetwork({
  covered,
  isAdmin,
  focus,
}: {
  covered: boolean;
  isAdmin: boolean;
  focus?: string | null;
}) {
  // Enlaces antiguos a una parte de Herramientas («dns») llevan a su pestaña.
  const tab = focus === "dns" ? "tools" : focus;
  // El portal del router es una ventana nativa: se oculta si su pestaña no está a la vista.
  return (
    <Tabbed
      tabs={NET}
      focus={tab}
      render={(t, visible) =>
        t === "router" ? (
          <Router covered={covered || !visible} />
        ) : t === "devices" ? (
          <Devices />
        ) : t === "speed" ? (
          <Network isAdmin={isAdmin} />
        ) : t === "usage" ? (
          <NetUsage />
        ) : t === "watch" ? (
          <NetWatch />
        ) : (
          <NetTools isAdmin={isAdmin} />
        )
      }
    />
  );
}

/** Los puestos de la oficina: cuáles responden y cuáles necesitan atención. */
type StationTab = "netpcs" | "linked" | "stations";
const STATIONS: PageTab<StationTab>[] = [
  {
    id: "netpcs",
    label: "En esta red",
    icon: <Monitor size={14} />,
    help: "Los equipos de esta red, reconocidos uno a uno: conectarse, limpiarlos, reiniciarlos o encenderlos desde aquí.",
  },
  {
    id: "linked",
    label: "Enlazados",
    icon: <Link2 size={14} />,
    help: "Los equipos que administras por el enlace de AdminOps, de un vistazo: cómo está cada uno, cuál pide atención y cuál no responde.",
  },
  {
    id: "stations",
    label: "Listas de puestos",
    icon: <ClipboardList size={14} />,
    help: "Listas de equipos escritas a mano (una oficina, una planta) para comprobarlos y actuar sobre varios a la vez.",
  },
];

/** Los equipos de la oficina: los que hay en la red y las listas de puestos para actuar sobre varios. */
export function Workstations({
  focus,
  onNavigate,
}: {
  focus?: string | null;
  onNavigate: (p: PageId, f?: string | null) => void;
}) {
  return (
    <Tabbed
      tabs={STATIONS}
      focus={focus}
      render={(t) =>
        t === "netpcs" ? <NetPCs onNavigate={onNavigate} /> : t === "linked" ? <LinkBoard /> : <Stations />
      }
    />
  );
}

type InventoryTab = "inventory" | "webinventory";
const INVENTORY_ALL: PageTab<InventoryTab>[] = [
  {
    id: "inventory",
    label: "Mi inventario",
    icon: <ClipboardList size={14} />,
    help: "Tu inventario de equipos, con la ficha de cada uno y qué conviene hacer con él.",
  },
  {
    id: "webinventory",
    label: "Inventario web",
    icon: <Globe size={14} />,
    help: "La web de inventario de tu empresa, dentro de AdminOps, con los datos de este equipo a mano para rellenar el formulario.",
  },
];

const INVENTORY = INVENTORY_ALL.filter((t) => WEB_TICKETS || t.id !== "webinventory");

/** Todo el inventario: el propio y la web de inventario de la empresa. */
export function InventoryPage({
  covered,
  focus,
}: {
  covered: boolean;
  focus?: string | null;
}) {
  return (
    <Tabbed
      tabs={INVENTORY}
      focus={focus}
      render={(t, visible) =>
        t === "inventory" ? (
          <Inventory />
        ) : (
          // La web es una vista nativa: se oculta si su pestaña no está a la vista.
          <Tickets kind="inventory" covered={covered || !visible} />
        )
      }
    />
  );
}

type TweakTab = "cleanup" | "performance" | "privacy" | "services" | "startup";
const TWEAK_TABS: PageTab<TweakTab>[] = [
  {
    id: "cleanup",
    label: "Limpieza",
    icon: <Sparkles size={14} />,
    help: "Borrar lo que sobra: temporales, cachés y restos de Windows Update. Se puede revisar antes y deshacer después.",
  },
  {
    id: "performance",
    label: "Rendimiento",
    icon: <Gauge size={14} />,
    help: "Ajustes que aligeran Windows: efectos, apps en segundo plano, inicio rápido y plan de energía.",
  },
  {
    id: "privacy",
    label: "Privacidad",
    icon: <EyeOff size={14} />,
    help: "Telemetría, publicidad, historial de actividad y las novedades que envían datos a Microsoft.",
  },
  {
    id: "services",
    label: "Servicios",
    icon: <Cog size={14} />,
    help: "Servicios de Windows que se pueden desactivar sin romper nada. AdminOps guarda cómo estaban.",
  },
  {
    id: "startup",
    label: "Inicio de Windows",
    icon: <Power size={14} />,
    help: "Programas que arrancan con Windows. Desactivar los que sobran es lo que más acelera el arranque.",
  },
];
/** Las del catálogo de ajustes (Inicio de Windows es una página aparte). */
const TWEAK_CATS: TweakTab[] = [
  "cleanup",
  "performance",
  "privacy",
  "services",
];

/**
 * Limpieza, rendimiento, privacidad y servicios en una sola página. El buscador
 * mira en las cuatro a la vez, así no hace falta saber en cuál está un ajuste.
 */
export function WindowsTweaks({
  isAdmin,
  focus,
}: {
  isAdmin: boolean;
  focus?: string | null;
}) {
  const [query, setQuery] = useState("");
  // El foco puede ser una pestaña («privacy») o un ajuste concreto («privacy.telemetry»).
  const tabFocus = focus ? (focus.split(".")[0] as TweakTab) : null;
  const tab =
    tabFocus && TWEAK_TABS.some((t) => t.id === tabFocus) ? tabFocus : null;
  const tweakFocus = focus?.includes(".") ? focus : null;
  // Si llega un enlace a un ajuste, se limpia la búsqueda para que se vea.
  useEffect(() => {
    if (focus) setQuery("");
  }, [focus]);

  return (
    <div className="flex h-full flex-col">
      <div className="mx-auto w-full max-w-(--page-max) shrink-0 px-6 pt-4">
        <label className="flex items-center gap-2 rounded-lg border border-line bg-panel px-3 py-2 focus-within:border-neon/50">
          <Search size={14} className="text-mute" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Buscar un ajuste: telemetría, temporales, Cortana, indexación…"
            className="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-mute"
          />
          {query && (
            <button
              onClick={() => setQuery("")}
              title="Borrar búsqueda"
              className="text-mute hover:text-ink"
            >
              <X size={14} />
            </button>
          )}
        </label>
      </div>
      {query.trim() ? (
        <div className="min-h-0 flex-1 overflow-y-auto">
          <Suspense fallback={<Loading page />}>
            <TweaksPage category={TWEAK_CATS} isAdmin={isAdmin} query={query} />
          </Suspense>
        </div>
      ) : (
        <Tabbed
          tabs={TWEAK_TABS}
          focus={tab}
          render={(t) =>
            t === "startup" ? (
              <Startup isAdmin={isAdmin} />
            ) : (
              <TweaksPage
                category={t}
                isAdmin={isAdmin}
                focus={t === tab ? tweakFocus : null}
              />
            )
          }
        />
      )}
    </div>
  );
}

type PrepTab = "recipes" | "profiles";
const PREP: PageTab<PrepTab>[] = [
  {
    id: "recipes",
    label: "Plantillas",
    icon: <BookCopy size={14} />,
    help: "Plantillas con todo lo que haces en un equipo nuevo, para dejarlo listo de una vez y siempre igual.",
  },
  {
    id: "profiles",
    label: "Perfiles de ajustes",
    icon: <Layers size={14} />,
    help: "Grupos de ajustes que se aplican juntos (oficina, equipo antiguo, privacidad) y se pueden deshacer.",
  },
];

/** Preparar equipos: las plantillas de preparación y los perfiles de ajustes que usan, juntos. */
export function RecipesAndProfiles({
  isAdmin,
  focus,
}: {
  isAdmin: boolean;
  focus?: string | null;
}) {
  return (
    <Tabbed
      tabs={PREP}
      focus={focus}
      render={(t) =>
        t === "recipes" ? (
          <Recipes isAdmin={isAdmin} />
        ) : (
          <Profiles isAdmin={isAdmin} />
        )
      }
    />
  );
}

type ToolboxTab = "tools" | "shortcuts";
const TOOLBOX: PageTab<ToolboxTab>[] = [
  {
    id: "tools",
    label: "Herramientas",
    icon: <Wrench size={14} />,
    help: "Las utilidades de Windows de siempre a un clic, y tus accesos directos propios.",
  },
  {
    id: "shortcuts",
    label: "Atajos de teclado",
    icon: <Keyboard size={14} />,
    help: "Atajos de teclado de Windows y de los programas habituales, con prueba en vivo.",
  },
];

/** Las utilidades de Windows y los atajos de teclado, juntos. */
export function WindowsToolbox({
  isAdmin,
  focus,
}: {
  isAdmin: boolean;
  focus?: string | null;
}) {
  return (
    <Tabbed
      tabs={TOOLBOX}
      focus={focus}
      render={(t) =>
        t === "tools" ? <Tools isAdmin={isAdmin} /> : <Shortcuts />
      }
    />
  );
}

type SessionTab = "session" | "report";
const SESSION: PageTab<SessionTab>[] = [
  {
    id: "session",
    label: "Sesión",
    icon: <PlayCircle size={14} />,
    help: "La visita en curso: diagnóstico antes y después, checklist, presupuesto y firma.",
  },
  {
    id: "report",
    label: "Informe",
    icon: <FileText size={14} />,
    help: "El informe PDF con tu marca y la comparación antes/después, listo para entregar o enviar.",
  },
];

/** La visita de principio a fin y el informe que se entrega al cliente. */
export function ServiceSession({
  onSessionChange,
  focus,
}: {
  onSessionChange: (active: boolean) => void;
  focus?: string | null;
}) {
  // El foco puede ser una pestaña o el id de un cliente (viene de la Agenda: «Empezar»).
  const tab = SESSION.some((t) => t.id === focus) ? focus : null;
  return (
    <Tabbed
      tabs={SESSION}
      focus={tab}
      render={(t) =>
        t === "session" ? (
          <Session
            onSessionChange={onSessionChange}
            focus={tab ? null : focus}
          />
        ) : (
          <Report />
        )
      }
    />
  );
}

type DataTab = "migrate" | "backups" | "vault" | "wipe" | "recover" | "family";
const DATA: PageTab<DataTab>[] = [
  {
    id: "migrate",
    label: "Copia de datos",
    icon: <Undo2 size={14} />,
    help: "Copia los datos de un usuario (escritorio, documentos, navegadores, Wi-Fi) y los restaura en otro equipo.",
  },
  {
    id: "backups",
    label: "Copias de seguridad",
    icon: <DatabaseBackup size={14} />,
    help: "Comprueba que las copias de seguridad sirven: que son recientes, están en otro disco, cubren lo importante y un archivo de prueba se puede leer.",
  },
  {
    id: "vault",
    label: "Caja fuerte",
    icon: <Lock size={14} />,
    help: "Unidades cifradas con BitLocker y carpetas en .zip con contraseña.",
  },
  {
    id: "wipe",
    label: "Borrado seguro",
    icon: <Trash2 size={14} />,
    help: "Borra archivos o el espacio libre para que no se puedan recuperar.",
  },
  {
    id: "recover",
    label: "Recuperar archivos",
    icon: <Undo2 size={14} />,
    help: "Recupera archivos borrados con Windows File Recovery.",
  },
  {
    id: "family",
    label: "Control parental",
    icon: <ShieldCheck size={14} />,
    help: "Filtro de webs para adultos, sitios bloqueados y horario de uso.",
  },
];

/** Los datos del equipo: llevarlos a otro, cifrarlos, borrarlos o recuperarlos. */
export function DataTools({
  focus,
  onNavigate,
  isAdmin,
}: {
  focus?: string | null;
  onNavigate: (p: PageId) => void;
  isAdmin: boolean;
}) {
  return (
    <Tabbed
      tabs={DATA}
      focus={focus}
      render={(t) =>
        t === "migrate" ? (
          <Migrate />
        ) : t === "backups" ? (
          <Backups />
        ) : t === "vault" ? (
          <Vault />
        ) : t === "wipe" ? (
          <Wipe onNavigate={onNavigate} />
        ) : t === "recover" ? (
          <Recover isAdmin={isAdmin} />
        ) : (
          <Family />
        )
      }
    />
  );
}

type IdentityTab = "users" | "accounts" | "domain";
const IDENTITY: PageTab<IdentityTab>[] = [
  {
    id: "users",
    label: "Usuarios de este equipo",
    icon: <Users size={14} />,
    help: "Las cuentas locales: crear, cambiar la contraseña, hacer administrador, desactivar y eliminar, con aviso de lo que conviene revisar en cada una.",
  },
  {
    id: "accounts",
    label: "Cuentas",
    icon: <UserRound size={14} />,
    help: "Con qué cuenta entra este equipo: Microsoft, profesional (Entra ID), Office y credenciales guardadas. Incluye pasar el equipo a una cuenta local.",
  },
  {
    id: "domain",
    label: "Dominio",
    icon: <NetworkIcon size={14} />,
    help: "Unir el equipo al dominio, sacarlo, reparar la relación de confianza o cambiarle el nombre.",
  },
];

/** Las cuentas de este equipo: usuarios locales, cuentas conectadas y el dominio de la empresa. */
export function AccountsAndDomain({
  isAdmin,
  focus,
}: {
  isAdmin: boolean;
  focus?: string | null;
}) {
  return (
    <Tabbed
      tabs={IDENTITY}
      focus={focus}
      render={(t) =>
        t === "users" ? (
          <UsersPage isAdmin={isAdmin} />
        ) : t === "accounts" ? (
          <Accounts isAdmin={isAdmin} />
        ) : (
          <Domain isAdmin={isAdmin} />
        )
      }
    />
  );
}

type DiskTab = "space" | "health" | "partitions";
const DISK_TABS: PageTab<DiskTab>[] = [
  {
    id: "space",
    label: "Espacio",
    icon: <HardDrive size={14} />,
    help: "Dónde se ha ido el espacio y qué se puede recuperar: temporales, papelera, Windows.old e hibernación, el disco carpeta por carpeta y los archivos grandes que nadie abre.",
  },
  {
    id: "health",
    label: "Salud y reparación",
    icon: <Stethoscope size={14} />,
    help: "Qué le pasa a cada disco (superficie, conexión o sistema de archivos), repararlo cuando se puede y rescatar los archivos de un disco que falla.",
  },
  {
    id: "partitions",
    label: "Particiones y arranque",
    icon: <Layers size={14} />,
    help: "La tabla de particiones de cada disco, si está rota, buscar particiones perdidas y devolverlas, y reparar el arranque de Windows.",
  },
];

/** Discos: el espacio y su salud (con reparación y rescate de archivos). */
export function DiskTools({
  isAdmin,
  focus,
  onNavigate,
}: {
  isAdmin: boolean;
  focus?: string | null;
  onNavigate?: (p: PageId, focus?: string | null) => void;
}) {
  return <Tabbed tabs={DISK_TABS} focus={focus} render={(t) => (t === "space" ? <Space onNavigate={onNavigate} isAdmin={isAdmin} /> : t === "health" ? <Disks isAdmin={isAdmin} /> : <PartitionsTab isAdmin={isAdmin} />)} />;
}

type WhoTab = "people" | "clients";
const WHO: PageTab<WhoTab>[] = [
  {
    id: "people",
    label: "Personas",
    icon: <UserRound size={14} />,
    help: "La gente del dominio de la empresa: su cuenta, sus equipos, desbloquear, contraseña temporal y las claves de su equipo.",
  },
  {
    id: "clients",
    label: "Clientes",
    icon: <Building2 size={14} />,
    help: "Fichas de clientes con sus equipos, visitas, garantías, mantenimientos y contactos.",
  },
];

/** A quién se atiende: la gente del dominio y los clientes. */
export function PeopleAndClients({ focus }: { focus?: string | null }) {
  // El foco puede ser la pestaña («clients») o lo que buscar en Personas («ana», «pc:EQUIPO»).
  const isTab = focus === "clients" || focus === "people";
  return <Tabbed tabs={WHO} focus={isTab ? focus : focus ? "people" : null} render={(t, visible) => (t === "people" ? <People focus={!isTab && visible ? (focus ?? null) : null} /> : <Clients />)} />;
}

type SharedTab = "printers" | "scanners" | "drivers" | "shares";
const SHARED: PageTab<SharedTab>[] = [
  {
    id: "printers",
    label: "Impresoras",
    icon: <Printer size={14} />,
    help: "Impresoras instaladas, cola de impresión, página de prueba y cuál es la predeterminada.",
  },
  {
    id: "scanners",
    label: "Escáneres",
    icon: <ScanLine size={14} />,
    help: "Escáneres RICOH, PFU (fi y ScanSnap) y EPSON: su driver, si está el programa de escanear, instalarlo desde tu biblioteca y probar que escanean.",
  },
  {
    id: "drivers",
    label: "Drivers",
    icon: <Download size={14} />,
    help: "Tu biblioteca de drivers de impresoras y escáneres RICOH y EPSON (una carpeta o un pendrive), añadir paquetes y bajarlos de la página oficial de la marca.",
  },
  {
    id: "shares",
    label: "Carpetas compartidas",
    icon: <FolderKey size={14} />,
    help: "Las carpetas que este equipo comparte: quién entra y con qué permiso, por qué alguien no puede entrar, cuánto ocupan y su copia diaria. Y el otro lado: las unidades de red de este equipo y lo que comparten otros.",
  },
];

/** Lo que la oficina comparte: impresoras y carpetas de red. */
export function PrintersAndShares({
  isAdmin,
  focus,
}: {
  isAdmin: boolean;
  focus?: string | null;
}) {
  return (
    <Tabbed
      tabs={SHARED}
      focus={focus}
      render={(t) =>
        t === "printers" ? (
          <Printers isAdmin={isAdmin} />
        ) : t === "scanners" ? (
          <Scanners isAdmin={isAdmin} />
        ) : t === "drivers" ? (
          <Drivers isAdmin={isAdmin} />
        ) : (
          <Shares isAdmin={isAdmin} />
        )
      }
    />
  );
}

type MachineTab = "diagnostics" | "hardware" | "connected" | "performance" | "recorder" | "security" | "boots" | "peripherals" | "displays" | "keyboard" | "history" | "changed" | "ask";
const MACHINE: PageTab<MachineTab>[] = [
  {
    id: "diagnostics",
    label: "Diagnóstico",
    icon: <Activity size={14} />,
    help: "Analiza discos, estabilidad, drivers, batería, seguridad y actualizaciones, y dice qué hacer con cada problema. Lo que está bien se pliega para no estorbar.",
  },
  {
    id: "hardware",
    label: "Hardware",
    icon: <Cpu size={14} />,
    help: "Qué piezas lleva el equipo (para el inventario), temperaturas en vivo, salud de los discos (SMART) y prueba de memoria.",
  },
  {
    id: "connected",
    label: "Conectados",
    icon: <Usb size={14} />,
    help: "Lo que Windows tiene conectado a este equipo y si funciona: sin driver, con error o bien. Lo que enchufas o quitas sale arriba al momento, con su acción.",
  },
  {
    id: "performance",
    label: "Rendimiento",
    icon: <Gauge size={14} />,
    help: "Procesador, memoria y disco de los últimos 7 días, minuto a minuto, y qué programa había detrás de cada pico. Se mide mientras AdminOps está abierta.",
  },
  {
    id: "recorder",
    label: "Grabar el fallo",
    icon: <Video size={14} />,
    help: "Para el fallo que no sale cuando el técnico mira: graba la pantalla hasta 2 minutos, solo en este equipo, y apunta a la vez los errores de Windows, los programas que se cuelgan y los picos de procesador y disco. Cada marca salta a su segundo del vídeo y todo se borra al cerrar el caso.",
  },
  {
    id: "security",
    label: "Seguridad",
    icon: <ShieldCheck size={14} />,
    help: "Nota de seguridad, antivirus, BitLocker, cuentas, lo que arranca solo, las extensiones del navegador y el navegador secuestrado.",
  },
  {
    id: "boots",
    label: "Arranques y cuelgues",
    short: "Arranques",
    icon: <Power size={14} />,
    help: "Cuándo arrancó y se apagó mal el equipo, los pantallazos azules explicados y cuánto tarda en arrancar (60 días).",
  },
  {
    id: "peripherals",
    label: "Probar periféricos",
    short: "Periféricos",
    icon: <Keyboard size={14} />,
    help: "Pantalla (píxeles muertos), teclado, altavoces izquierdo y derecho, micrófono y cámara.",
  },
  {
    id: "displays",
    label: "Pantallas",
    icon: <Monitor size={14} />,
    help: "Cada monitor con su resolución, su cable y sus Hz, y si va borroso o estirado porque no usa la suya. Con arreglos que se deshacen solos si no se ve bien.",
  },
  {
    id: "keyboard",
    label: "Teclado e idioma",
    icon: <Languages size={14} />,
    help: "Los idiomas de teclado instalados, el atajo que cambia de idioma sin avisar y una prueba de «ñ @ ´» para saber por qué el teclado escribe raro.",
  },
  {
    id: "history",
    label: "Historial del equipo",
    short: "Historial",
    icon: <HistoryIcon size={14} />,
    help: "Todo lo que ha pasado en este equipo: cambios, avisos, actualizaciones, drivers y apagados, con «Deshacer» y los puntos de restauración.",
  },
  {
    id: "changed",
    label: "¿Qué cambió?",
    icon: <GitCompare size={14} />,
    help: "«Desde el martes va mal»: qué programas, drivers, actualizaciones, servicios, inicio y ajustes de energía son distintos desde la fecha que elijas, con su arreglo.",
  },
  {
    id: "ask",
    label: "Pregúntale al equipo",
    short: "Pregúntale",
    icon: <MessageCircleQuestion size={14} />,
    help: "Preguntas fijas (¿por qué se reinició anoche?, ¿por qué va lento?, ¿quién instaló esto?, ¿por qué no imprime?) con la respuesta en una frase y las pruebas debajo.",
  },
];

/** Las 13 secciones en 4 grupos: arriba no caben 13 pestañas (1.4, idea 1). */
const MACHINE_GROUPS: TabGroup<MachineTab>[] = [
  { id: "health", label: "Salud", help: "Diagnóstico, seguridad, rendimiento de los últimos días y arranques.", tabs: ["diagnostics", "security", "performance", "boots"] },
  { id: "parts", label: "Piezas", help: "Hardware, lo conectado, pantallas, teclado e idioma, y probar periféricos.", tabs: ["hardware", "connected", "displays", "keyboard", "peripherals"] },
  { id: "past", label: "Qué pasó", help: "El historial del equipo, qué cambió desde una fecha y preguntas con respuesta.", tabs: ["history", "changed", "ask"] },
  { id: "record", label: "Grabar", help: "Grabar el fallo que no sale cuando miras.", tabs: ["recorder"] },
];

/**
 * Qué es este equipo y cómo está: el análisis, sus piezas, su seguridad y lo
 * que ha pasado en él. Cada pestaña se pausa cuando no se ve (ver TabPanels).
 */
export function MachineState({
  isAdmin,
  focus,
  onNavigate,
}: {
  isAdmin: boolean;
  focus?: string | null;
  onNavigate: (p: PageId, f?: string | null) => void;
}) {
  // El foco puede ser una pestaña o una sección de dentro (p. ej. «disks»).
  const tab = MACHINE.some((t) => t.id === focus)
    ? (focus as MachineTab)
    : null;
  const inner = tab ? null : (focus ?? null);
  return (
    <Tabbed
      tabs={MACHINE}
      groups={MACHINE_GROUPS}
      focus={tab ?? sectionTab(inner)}
      render={(t) => {
        const f = t === (tab ?? sectionTab(inner)) ? inner : null;
        if (t === "diagnostics")
          return <Diagnostics focus={f} onNavigate={onNavigate} />;
        if (t === "hardware")
          return (
            <Hardware isAdmin={isAdmin} focus={f} onNavigate={onNavigate} />
          );
        if (t === "connected") return <Connected isAdmin={isAdmin} />;
        if (t === "security")
          return (
            <Security isAdmin={isAdmin} focus={f} onNavigate={onNavigate} />
          );
        if (t === "performance") return <PerfHistory />;
        if (t === "recorder") return <FaultRecorder />;
        if (t === "boots") return <Boots isAdmin={isAdmin} />;
        if (t === "peripherals") return <Peripherals />;
        if (t === "displays") return <Displays />;
        if (t === "keyboard") return <KeyboardPage />;
        if (t === "changed") return <WhatChanged />;
        if (t === "ask") return <AskPc />;
        return <History isAdmin={isAdmin} onNavigate={onNavigate} />;
      }}
    />
  );
}

/** Secciones que viven dentro de una pestaña concreta (enlaces de los hallazgos). */
const SECTION_TAB: Record<string, MachineTab> = {
  disks: "diagnostics",
  stability: "diagnostics",
  drivers: "diagnostics",
  battery: "diagnostics",
  sensors: "hardware",
  smart: "hardware",
  memory: "hardware",
  sheet: "hardware",
};

const sectionTab = (focus: string | null): MachineTab | null =>
  focus ? (SECTION_TAB[focus] ?? "security") : null;
