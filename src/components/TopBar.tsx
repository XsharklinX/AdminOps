// La barra de arriba (1.2): el equipo en una línea. Cada dato se puede pulsar y
// lleva a donde se mira o se arregla: el dominio a Dominio, el disco a Espacio,
// los avisos al Diagnóstico. Teams y Correo se abren desde aquí, encima de lo
// que estés viendo, en lugar de ocupar sitio en la barra lateral; y al lado, grabar la pantalla.
import { Search } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import logo from "../assets/logo.svg";
import { listen } from "@tauri-apps/api/event";
import { api, type AppInfo, type TargetUser } from "../lib/api";
import { FAULTREC_DONE_EVENT, FAULTREC_TICK_EVENT, faultRecApi } from "../lib/api/faultrec";
import { diskTone, gbText, type MachineState, type Tone } from "../lib/machineState";
import { openComm } from "../lib/comms";
import { usePrefs } from "../lib/prefs";
import { OutlookIcon, TeamsIcon } from "./BrandIcons";
import { RecButton } from "./RecButton";
import { allowedInMode, type PageId } from "./Sidebar";
import { useConfirm, useToast } from "./feedback";

const DOT: Record<Tone, string> = { ok: "bg-ok", warn: "bg-warn", bad: "bg-bad", neutral: "bg-mute" };

function Chip({ tone, children, title, onClick }: { tone: Tone; children: ReactNode; title: string; onClick?: () => void }) {
  const cls = "flex h-7 shrink-0 items-center gap-1.5 rounded-full border border-line-2 bg-panel-2 px-2.5 text-xs whitespace-nowrap text-dim";
  const body = (
    <>
      <span className={`size-[7px] shrink-0 rounded-full ${DOT[tone]}`} />
      {children}
    </>
  );
  return onClick ? (
    <button onClick={onClick} title={title} className={`${cls} transition-colors hover:border-neon/60 hover:text-ink`}>
      {body}
    </button>
  ) : (
    <span title={title} className={cls}>
      {body}
    </span>
  );
}

/**
 * Si se está grabando la pantalla, a mano o con «Vigilar» (que guarda el último minuto sin avisar): mientras tanto,
 * ni el texto al pasar el ratón lleva nombres de cuenta. Vigilar no manda eventos al encenderse: se mira cada 5 s.
 */
function useRecordingNow(): boolean {
  // Hasta saberlo, como si se grabara: sin nombres. `capturing` solo mira (status y watchStatus se llevan los fallos
  // que enseñan las pantallas de grabación).
  const [on, setOn] = useState(true);
  useEffect(() => {
    let alive = true;
    const check = () => faultRecApi.capturing().then((c) => alive && setOn(c), () => {});
    void check();
    const timer = window.setInterval(() => void check(), 5000);
    const offs = [listen(FAULTREC_TICK_EVENT, () => setOn(true)), listen(FAULTREC_DONE_EVENT, () => void check())];
    return () => {
      alive = false;
      window.clearInterval(timer);
      for (const o of offs) void o.then((f) => f(), () => {});
    };
  }, []);
  return on;
}

/**
 * La pastilla del modo técnico nunca lleva nombres de cuenta (salen en capturas y grabaciones que se envían):
 * «Modo técnico» o, si los ajustes de usuario van a otra cuenta, «Modo técnico · otra cuenta». Los nombres
 * solo están en el texto al pasar el ratón, y tampoco ahí mientras se graba la pantalla.
 */
export function techModeText(user: TargetUser | null, recording: boolean): { label: string; title: string } {
  const other = !!user?.redirected;
  const label = other ? "Modo técnico · otra cuenta" : "Modo técnico";
  if (recording || !user)
    return {
      label,
      title: `Modo técnico: AdminOps tiene permisos de administrador${other ? ". Los ajustes de usuario se aplican a la cuenta que tiene la sesión abierta, no a la de AdminOps" : ""} · pulsa para volver a modo usuario`,
    };
  const own = user.ownName ? ` y corre con la cuenta ${user.ownName}` : "";
  const target = other
    ? `. La sesión abierta es de ${user.name}: los ajustes de usuario (los que dependen de quien tiene la sesión) se aplican a esa cuenta, no a la de AdminOps`
    : user.name
      ? ` · los ajustes de usuario se aplican a ${user.name}`
      : "";
  return { label, title: `Modo técnico: AdminOps tiene permisos de administrador${own}${target} · pulsa para volver a modo usuario` };
}

/** Por debajo de este ancho de la barra, el buscador queda solo con la lupa. */
const SEARCH_FULL_W = 1240;
/** Por debajo de este, también el nombre de AdminOps y los textos de «Nuevo caso», «Deshacer» y «Tareas». */
const LABELS_W = 1120;
/** Lo que ocupa el botón «+N» con su separación. */
const MORE_W = 50;

/** Cuántos datos caben enteros; el resto va al botón «+N». Se recalcula al cambiar el ancho o un dato. */
function useFit(count: number) {
  const outer = useRef<HTMLDivElement>(null);
  const inner = useRef<HTMLDivElement>(null);
  const [cut, setCut] = useState(count);
  // Hasta dónde se ven los datos cuando no caben todos: «+N» va justo detrás.
  const [clip, setClip] = useState<number | null>(null);
  useLayoutEffect(() => {
    const o = outer.current;
    const i = inner.current;
    if (!o || !i) return;
    const measure = () => {
      const kids = Array.from(i.children) as HTMLElement[];
      const ends = kids.map((k) => k.offsetLeft + k.offsetWidth);
      const full = o.clientWidth;
      let n = ends.length;
      if (ends.length && ends[ends.length - 1] > full) n = ends.filter((e) => e <= full - MORE_W).length;
      setCut(n);
      setClip(n < ends.length ? (n > 0 ? ends[n - 1] : 0) : null);
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(o);
    ro.observe(i);
    return () => ro.disconnect();
  }, [count]);
  return { outer, inner, cut: Math.min(cut, count), clip };
}

/** «+N»: los datos que no caben en la barra, en una lista. Pulsar uno lleva a su sitio y cierra la lista. */
function MoreChips({ chips }: { chips: { key: string; node: ReactNode }[] }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);
  return (
    <div ref={ref} className="relative shrink-0">
      <button
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-haspopup="true"
        aria-label={`${chips.length} datos más del equipo`}
        className={`flex h-7 w-11 items-center justify-center rounded-full border text-xs font-medium transition-colors ${open ? "border-neon/60 text-ink" : "border-line-2 bg-panel-2 text-dim hover:border-neon/60 hover:text-ink"}`}
        title="Más datos de este equipo: no caben en la barra"
      >
        +{chips.length}
      </button>
      {open && (
        <div className="absolute top-full left-0 z-40 mt-2 flex flex-col items-start gap-1.5 rounded-xl border border-line-2 bg-panel p-2 shadow-elev-3" onClick={() => setOpen(false)}>
          {chips.map((c) => (
            <div key={c.key} className="flex">
              {c.node}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function TopBar({
  state,
  isAdmin,
  targetUser,
  appInfo,
  onAbout,
  onSearch,
  onNavigate,
  right,
}: {
  state: MachineState;
  isAdmin: boolean | null;
  targetUser: TargetUser | null;
  appInfo: AppInfo | null;
  onAbout: () => void;
  onSearch: () => void;
  onNavigate: (page: PageId, section?: string | null) => void;
  /** Lo que ya había a la derecha: caso, tareas, auditoría y avisos. */
  right: ReactNode;
}) {
  const prefs = usePrefs();
  const toast = useToast();
  const { confirm, dialog } = useConfirm();
  const recording = useRecordingNow();
  const tech = techModeText(targetUser, recording);
  // Cambiar de modo reinicia AdminOps: corta lo que esté en marcha (una reparación, una grabación). Se pregunta.
  const switchMode = async (toTech: boolean) => {
    const ok = await confirm(
      toTech
        ? { title: "Pasar a modo técnico", body: "AdminOps se reinicia con permisos de administrador (Windows pide la contraseña de un administrador). Lo que esté en marcha se corta.", confirmLabel: "Pasar a modo técnico" }
        : { title: "Volver a modo usuario", body: "AdminOps se reinicia sin permisos de administrador. Lo que esté en marcha se corta.", confirmLabel: "Volver a modo usuario" },
    );
    if (!ok) return;
    try {
      await (toTech ? api.relaunchAsAdmin() : api.relaunchAsUser());
    } catch (e) {
      toast("error", String(e));
    }
  };
  const { ctx, net, findings } = state;
  const b = (t: string) => <b className="font-medium text-ink">{t}</b>;
  const where = { ask: "", adminops: " (en AdminOps)", browser: " (en el navegador)", app: " (en su aplicación)" };
  const appButton = (page: "teams" | "mail", label: string, Icon: typeof TeamsIcon) =>
    allowedInMode(page, prefs.mode) && (
      <button
        onClick={() => openComm(page)}
        className="grid size-8 place-items-center rounded-md text-mute transition-colors hover:bg-panel-2 hover:text-ink"
        title={`${label}${where[prefs.comms[page]]} · se cambia en Ajustes → Portales y correo`}
        aria-label={label}
      >
        <Icon size={19} />
      </button>
    );

  // Los datos del equipo, en orden de importancia: si no caben todos, los últimos pasan a «+N».
  const chips: { key: string; node: ReactNode }[] = [];
  const add = (key: string, node: ReactNode) => chips.push({ key, node });
  if (ctx)
    add(
      "name",
      <Chip tone="ok" title="Nombre de este equipo · ver sus piezas" onClick={() => onNavigate("machine", "hardware")}>
        {b(ctx.computerName)}
      </Chip>,
    );
  if (findings) {
    const n = findings.bad + findings.warn;
    add(
      "findings",
      n > 0 ? (
        <Chip tone={findings.bad ? "bad" : "warn"} title="Lo que encontró el último diagnóstico · verlo" onClick={() => onNavigate("machine", "diagnostics")}>
          {b(String(n))} {n === 1 ? "aviso" : "avisos"}
        </Chip>
      ) : (
        <Chip tone="ok" title="El último diagnóstico no encontró nada que atender" onClick={() => onNavigate("machine", "diagnostics")}>
          Sin avisos
        </Chip>
      ),
    );
  } else if (ctx)
    add(
      "findings",
      <Chip tone="neutral" title="Este equipo aún no se ha revisado · hacer un diagnóstico" onClick={() => onNavigate("machine", "diagnostics")}>
        Sin revisar
      </Chip>,
    );
  if (net)
    add(
      "net",
      net.online ? (
        <Chip tone="ok" title="Hay Internet · medir la velocidad" onClick={() => onNavigate("router", "speed")}>
          Internet {net.ms !== null && b(`${net.ms} ms`)}
        </Chip>
      ) : (
        <Chip tone="bad" title="No hay conexión a Internet · ver qué pasa" onClick={() => onNavigate("troubleshoot", "internet")}>
          Sin Internet
        </Chip>
      ),
    );
  if (ctx && ctx.totalBytes > 0)
    add(
      "disk",
      <Chip tone={diskTone(ctx.freeBytes, ctx.totalBytes)} title={`Espacio libre en ${ctx.systemDrive} · ver qué ocupa`} onClick={() => onNavigate("space", "space")}>
        {ctx.systemDrive} {b(`${gbText(ctx.freeBytes)} libres`)}
      </Chip>,
    );
  if (isAdmin !== null)
    // AdminOps se abre en «Modo usuario» (sin administrador, para cualquiera); «Modo técnico» la relanza
    // elevada con el aviso de Windows, y desde ahí se puede volver.
    add(
      "mode",
      isAdmin ? (
        <Chip tone="ok" title={tech.title} onClick={() => void switchMode(false)}>
          {tech.label}
        </Chip>
      ) : (
        <Chip tone="neutral" title="Modo usuario: sin administrador · pulsa para pasar a modo técnico (Windows pide la contraseña de un administrador)" onClick={() => void switchMode(true)}>
          Modo usuario
        </Chip>
      ),
    );
  if (ctx?.join === "domain")
    add(
      "join",
      <Chip tone="ok" title={`En el dominio ${ctx.joinName ?? ""} · ver el estado del dominio`} onClick={() => onNavigate("users", "domain")}>
        Dominio {b(ctx.joinName ?? "")}
      </Chip>,
    );
  else if (ctx?.join === "workgroup")
    add(
      "join",
      <Chip tone="neutral" title="Este equipo no está en ningún dominio · unirlo" onClick={() => onNavigate("users", "domain")}>
        Sin dominio {ctx.joinName && <span className="text-mute">({ctx.joinName})</span>}
      </Chip>,
    );
  const fit = useFit(chips.length);

  // Con la barra estrecha, el buscador se queda en la lupa y los botones de la derecha, sin texto.
  const [width, setWidth] = useState(0);
  const bar = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = bar.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setWidth(el.clientWidth));
    ro.observe(el);
    setWidth(el.clientWidth);
    return () => ro.disconnect();
  }, []);
  const narrowSearch = width > 0 && width < SEARCH_FULL_W;
  const narrow = width > 0 && width < LABELS_W;

  return (
    <div ref={bar} data-narrow={narrow} className="group/top flex h-12 shrink-0 items-center gap-3 border-b border-line bg-panel px-3">
      <button onClick={onAbout} className="flex shrink-0 items-center gap-2 rounded-md px-1.5 py-1 hover:bg-panel-2" title={narrow && appInfo?.version ? `Acerca de AdminOps · v${appInfo.version}` : "Acerca de AdminOps"}>
        <img src={logo} alt="" className="size-7" draggable={false} />
        <span className={`text-left leading-tight ${narrow ? "hidden" : ""}`}>
          <span className="block text-[13.5px] font-semibold tracking-tight text-ink">AdminOps</span>
          <span className="flex items-center gap-1 text-[10.5px] text-mute">
            v{appInfo?.version ?? (typeof __APP_VERSION__ === "string" ? __APP_VERSION__ : "")}
            {appInfo?.portable && (
              <span className="rounded border border-line-2 px-1 text-[10px]" title="Modo portable: los datos se guardan junto a AdminOps.exe, no en este equipo">
                portable
              </span>
            )}
          </span>
        </span>
      </button>

      {prefs.sidebar.showSearch && (
        <button
          onClick={onSearch}
          data-tour="search"
          className={`flex h-8 shrink-0 items-center gap-2 rounded-lg border border-line-2 bg-void text-left text-[13px] text-mute transition-colors hover:border-neon/50 hover:text-dim ${narrowSearch ? "w-8 justify-center" : "w-56 px-2.5"}`}
          title="Todo AdminOps: cada función del programa, y el buscador (Ctrl K)"
          aria-label="Buscar o ir a…"
        >
          <Search size={14} strokeWidth={1.8} />
          {!narrowSearch && (
            <>
              <span className="flex-1">Buscar o ir a…</span>
              <kbd className="rounded border border-line-2 px-1 font-mono text-[10.5px]">Ctrl K</kbd>
            </>
          )}
        </button>
      )}

      {/* El equipo en una línea. Lo que no cabe entero no se corta: pasa al botón «+N». */}
      <div ref={fit.outer} className="flex min-w-0 flex-1 items-center gap-1.5" aria-label="Estado de este equipo">
        <div className="min-w-0 overflow-hidden" style={fit.clip !== null ? { width: fit.clip, flex: "none" } : undefined}>
          <div ref={fit.inner} className="relative flex w-max items-center gap-1.5">
            {chips.map((c, i) => (
              <div key={c.key} className={`flex shrink-0 ${i >= fit.cut ? "invisible" : ""}`} aria-hidden={i >= fit.cut || undefined}>
                {c.node}
              </div>
            ))}
          </div>
        </div>
        {fit.cut < chips.length && <MoreChips chips={chips.slice(fit.cut)} />}
      </div>

      <div className="flex shrink-0 items-center gap-1">
        {appButton("teams", "Teams", TeamsIcon)}
        {appButton("mail", "Correo", OutlookIcon)}
        {allowedInMode("machine", prefs.mode) && <RecButton onNavigate={onNavigate} />}
        <span className="mx-1 h-5 w-px bg-line" />
        {right}
      </div>
      {dialog}
    </div>
  );
}
