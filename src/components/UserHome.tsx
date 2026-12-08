// El Panel del modo usuario. En este orden: cómo está el equipo (un sí o un no), las herramientas de la barra de
// uso rápido con su icono y su nombre, los arreglos rápidos con palabras de usuario, los problemas más comunes,
// «Mi equipo» en claro y los datos para dictarlos por teléfono. Nada de piezas de técnico.
// Qué herramientas y arreglos salen lo decide el técnico en Ajustes → Modo usuario (lib/userPanel).
import {
  Brush,
  Camera,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  CircleAlert,
  Copy,
  Gauge,
  Globe,
  HardDrive,
  IdCard,
  Keyboard,
  LifeBuoy,
  Loader2,
  Mail,
  MessageSquareShare,
  Printer,
  RefreshCw,
  Stethoscope,
  StickyNote,
  Video,
  Volume2,
  Wrench,
  XCircle,
  type LucideIcon,
} from "lucide-react";
import { useEffect, useState, useSyncExternalStore, type ReactNode } from "react";
import logo from "../assets/logo.svg";
import { noteApi, sheetApi, tweaksApi, workApi, type MachineSheet, type Settings, type SystemInfo } from "../lib/api";
import { faultRecApi } from "../lib/api/faultrec";
import { barApi } from "../lib/api/rocketbar";
import { speedProgress, speedStore } from "../lib/rocketSpeed";
import { summarize, type Level, type UserInput } from "../lib/userHome";
import { machineDataText, speedLine, useUserPanel, useUserView, visibleFixes, visibleTools, USER_SYMPTOMS, type UserFixId, type UserToolId } from "../lib/userPanel";
import { TeamsIcon } from "./BrandIcons";
import { useToast } from "./feedback";
import type { PageId } from "./Sidebar";
import { Bar, Button, Card } from "./ui";
import { UserApps } from "./UserApps";
import { UserLink } from "./UserLink";

const TONE: Record<Level, { ring: string; text: string; Icon: typeof CheckCircle2 }> = {
  ok: { ring: "border-ok/40 bg-ok/10", text: "text-ok", Icon: CheckCircle2 },
  warn: { ring: "border-warn/40 bg-warn/10", text: "text-warn", Icon: CircleAlert },
  bad: { ring: "border-bad/40 bg-bad/10", text: "text-bad", Icon: XCircle },
};
const BAR: Record<Level, string> = { ok: "var(--color-ok)", warn: "var(--color-warn)", bad: "var(--color-bad)" };

const TOOL_ICON: Record<UserToolId, LucideIcon | null> = { rec: Video, clip: Camera, speed: Gauge, note: StickyNote, help: LifeBuoy, teams: null, mail: Mail };
const FIX_ICON: Record<UserFixId, LucideIcon> = { space: Brush, dns: Globe, explorer: RefreshCw, printer: Printer };
const SYMPTOM_ICON: Record<string, LucideIcon> = { internet: Globe, printer: Printer, audio: Volume2, slow: Gauge, space: HardDrive, keyboard: Keyboard };

/** El cuadro de color con el icono dentro: el mismo aspecto para herramientas y arreglos. */
function Chip({ color, size = 40, children }: { color: string; size?: number; children: ReactNode }) {
  return (
    <span aria-hidden className="grid shrink-0 place-items-center rounded-lg" style={{ width: size, height: size, color, background: `color-mix(in srgb, ${color} 16%, transparent)`, boxShadow: `inset 0 0 0 1px color-mix(in srgb, ${color} 34%, transparent)` }}>
      {children}
    </span>
  );
}

function Block({ title, note, children }: { title: string; note?: ReactNode; children: ReactNode }) {
  return (
    <Card className="space-y-3 p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h3 className="text-[15px] font-semibold tracking-tight">{title}</h3>
        {note && <span className="text-xs text-mute">{note}</span>}
      </div>
      {children}
    </Card>
  );
}

/**
 * Las herramientas de la barra de uso rápido, con su icono y su nombre. Hacen lo mismo que en la barra.
 * `large`: la vista «Herramientas» del menú, con una línea que dice para qué sirve cada una.
 */
export function UserTools({ onNavigate, large = false }: { onNavigate: (page: PageId, focus?: string | null) => void; large?: boolean }) {
  const cfg = useUserPanel();
  const toast = useToast();
  const [toolBusy, setToolBusy] = useState<UserToolId | null>(null);
  const speed = useSyncExternalStore(speedStore.subscribe, speedStore.get);
  const tools = visibleTools(cfg);

  const runTool = async (id: UserToolId) => {
    if (toolBusy) return;
    if (id === "speed") {
      if (speed.running) speedStore.stop();
      else void speedStore.start();
      return;
    }
    setToolBusy(id);
    try {
      if (id === "rec") {
        // La grabación se queda en «Grabar el fallo»: al parar, AdminOps vuelve ahí con el vídeo listo.
        onNavigate("machine", "recorder");
        await faultRecApi.start(null, { input: false, mic: false, systemAudio: false });
      } else if (id === "clip") {
        // AdminOps se aparta para que se pueda recortar lo que hay detrás.
        try {
          const { getCurrentWindow } = await import("@tauri-apps/api/window");
          await getCurrentWindow().minimize();
          await new Promise((r) => setTimeout(r, 350));
        } catch {
          /* fuera del programa (pruebas en el navegador) no hay ventana que apartar */
        }
        await barApi.screenClip();
      } else if (id === "note") await noteApi.open();
      else if (id === "help") toast("ok", await barApi.quickAssist());
      else await barApi.openComm(id);
    } catch (e) {
      toast("error", String(e));
    } finally {
      setToolBusy(null);
    }
  };

  if (!tools.length) return large ? <p className="text-sm text-mute">Tu técnico no ha dejado herramientas a la vista en este equipo.</p> : null;
  return (
    <Block title="Herramientas" note={large ? "las mismas de la barra de uso rápido" : undefined}>
      <div className={large ? "grid gap-2.5 sm:grid-cols-2 xl:grid-cols-3" : "grid grid-cols-[repeat(auto-fill,minmax(8.25rem,1fr))] gap-2.5"}>
        {tools.map((tool) => {
          const Icon = TOOL_ICON[tool.id];
          const measuring = tool.id === "speed" && speed.running;
          const icon = toolBusy === tool.id || measuring ? <Loader2 size={21} className="animate-spin" /> : Icon ? <Icon size={21} strokeWidth={1.7} /> : <TeamsIcon size={23} />;
          const label = measuring ? "Parar la medición" : tool.name;
          return (
            <button
              key={tool.id}
              type="button"
              onClick={() => void runTool(tool.id)}
              disabled={toolBusy !== null && toolBusy !== tool.id}
              title={large ? undefined : tool.hint}
              className={`rounded-lg border border-line bg-panel transition-colors hover:border-line-2 hover:bg-panel-2 disabled:opacity-60 ${large ? "flex items-center gap-3 p-3.5 text-left" : "flex flex-col items-center gap-2 px-2 py-3.5 text-center"}`}
            >
              <Chip color={tool.color} size={44}>
                {icon}
              </Chip>
              {large ? (
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-semibold text-ink">{label}</span>
                  <span className="block text-xs leading-snug text-mute">{tool.hint}</span>
                </span>
              ) : (
                <span className="text-[13px] leading-tight font-medium text-ink">{label}</span>
              )}
            </button>
          );
        })}
      </div>
      {(speed.running || speed.result || speed.msg) && tools.some((x) => x.id === "speed") && (
        <div className="rounded-lg border border-line bg-panel px-3.5 py-2.5" role="status">
          {speed.running ? (
            <div className="space-y-2">
              <div className="text-sm text-ink">
                Midiendo la velocidad de internet…
                {speed.live && speed.live.mbps > 0 && <span className="ml-2 font-mono text-dim">{Math.round(speed.live.mbps).toLocaleString("es")} Mb</span>}
              </div>
              <Bar value={speedProgress(speed) * 100} color="#22d3ee" />
            </div>
          ) : speed.result ? (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
              <Check size={15} className="text-ok" />
              <span className="font-medium text-ink">{speedLine(speed.result)}</span>
              <span className="text-xs text-mute">Bajada es lo que recibes; subida, lo que envías.</span>
            </div>
          ) : (
            <div className="text-sm text-warn">No se pudo medir: {speed.msg}</div>
          )}
        </div>
      )}
    </Block>
  );
}

type FixState = { kind: "busy" } | { kind: "done"; text: string } | { kind: "error"; text: string };

export function UserHome({
  input,
  info,
  busy,
  onFix,
  onTellTechnician,
  onReview,
  onNavigate,
  onChanged,
}: {
  input: UserInput;
  info: SystemInfo | null;
  busy: "fix" | "review" | null;
  onFix: () => void;
  onTellTechnician: () => void;
  onReview: () => void;
  onNavigate: (page: PageId, focus?: string | null) => void;
  /** Un arreglo terminó: el Panel vuelve a leer lo que haya cambiado. */
  onChanged: () => void;
}) {
  const s = summarize(input);
  const cfg = useUserPanel();
  const view = useUserView();
  const toast = useToast();
  const [open, setOpen] = useState<string | null>(null);
  const [fix, setFix] = useState<Partial<Record<UserFixId, FixState>>>({});
  const t = TONE[s.level];
  // «Tu técnico»: su logo, su nombre y su frase, para que la persona sepa a quién llamar.
  const [brand, setBrand] = useState<Settings | null>(null);
  const [sheet, setSheet] = useState<MachineSheet | null>(null);
  useEffect(() => {
    let alive = true;
    workApi.settings().then((b) => alive && setBrand(b), () => {});
    // Los datos del equipo: lo último guardado al instante y, detrás, la lectura de ahora.
    sheetApi.cached().then((c) => alive && c && setSheet((cur) => cur ?? c.sheet), () => {});
    sheetApi.get().then((m) => alive && setSheet(m), () => {});
    return () => {
      alive = false;
    };
  }, []);
  const name = brand?.company?.trim() || "";
  const fixes = visibleFixes(cfg);

  /** «La impresora no imprime»: quita de la cola de la impresora predeterminada los documentos de esta persona. */
  const clearMyPrintJobs = async (): Promise<string> => {
    const printer = (await barApi.ticketExtras()).printer.trim();
    if (!printer) throw new Error("Este equipo no tiene una impresora predeterminada.");
    const { jobs } = await barApi.printJobs(printer);
    if (!jobs.length) return `No hay documentos atascados en «${printer}».`;
    let gone = 0;
    for (const j of jobs) {
      try {
        await barApi.cancelPrintJob(printer, j.id);
        gone++;
      } catch {
        /* de otra persona: sin administrador no se puede quitar */
      }
    }
    if (!gone) throw new Error("Los documentos atascados son de otra persona: avisa a tu técnico.");
    return gone === 1 ? `Se quitó 1 documento atascado de «${printer}».` : `Se quitaron ${gone} documentos atascados de «${printer}».`;
  };

  const runFix = async (id: UserFixId, action?: string) => {
    if (fix[id]?.kind === "busy") return;
    setFix((f) => ({ ...f, [id]: { kind: "busy" } }));
    try {
      const text = action ? (await tweaksApi.run(action)).message : await clearMyPrintJobs();
      setFix((f) => ({ ...f, [id]: { kind: "done", text: text || "Hecho." } }));
      onChanged();
    } catch (e) {
      setFix((f) => ({ ...f, [id]: { kind: "error", text: String(e).replace(/^Error: /, "") } }));
    }
  };

  const data: [string, string][] = [
    ["Nombre", sheet?.host || info?.hostName || ""],
    ["Dirección en la red", sheet?.ip ?? ""],
    ["Windows", (sheet?.os || [info?.osName, info?.osVersion].filter(Boolean).join(" ")).replace(/^Microsoft /, "")],
    // Solo la cuenta: el equipo ya va en «Nombre».
    ["Sesión", (sheet?.user ?? "").split(/[\\/]/).pop() ?? ""],
  ];
  const copyData = () =>
    void navigator.clipboard.writeText(machineDataText(data)).then(
      () => toast("ok", "Datos copiados: pégalos en un mensaje a tu técnico."),
      () => toast("error", "No se pudo copiar."),
    );

  if (view === "tools")
    return (
      <>
        <UserTools onNavigate={onNavigate} large />
        <p className="px-1 text-xs leading-relaxed text-mute">
          La captura queda copiada: pégala con Ctrl+V en un correo o en un chat. Las grabaciones se guardan en{" "}
          <button type="button" className="text-neon hover:underline" onClick={() => onNavigate("machine", "recorder")}>
            Grabar el fallo
          </button>
          , listas para enviárselas a tu técnico.
        </p>
      </>
    );
  if (view === "apps" && cfg.apps.length > 0) return <UserApps ids={cfg.apps} host={sheet?.host || info?.hostName || ""} />;

  return (
    <>
      {/* Cómo está el equipo */}
      <Card className={`space-y-3 p-5 ${t.ring}`}>
        {name && (
          <div className="flex items-center gap-3 border-b border-line/60 pb-3">
            <img src={brand?.logo ?? logo} alt="" className="size-8 object-contain" draggable={false} />
            <div className="min-w-0">
              <div className="truncate text-sm font-semibold text-ink">{name}</div>
              {(brand?.tagline?.trim() || brand?.phone?.trim()) && <div className="truncate text-xs text-mute">{[brand?.tagline?.trim(), brand?.phone?.trim()].filter(Boolean).join(" · ")}</div>}
            </div>
          </div>
        )}
        <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
          <t.Icon size={40} strokeWidth={1.4} className={`shrink-0 ${t.text}`} />
          <div className="min-w-56 flex-1">
            <h2 className="text-[22px] leading-tight font-semibold tracking-tight">{s.headline}</h2>
            <p className="text-sm text-dim">{s.sub}</p>
          </div>
          <div className="flex flex-wrap gap-2">
            {s.fixable && (
              <Button onClick={onFix} disabled={busy !== null} title="Borra archivos temporales y no toca nada tuyo.">
                {busy === "fix" ? <Loader2 size={14} className="animate-spin" /> : <Wrench size={14} />} Arreglar lo que se pueda
              </Button>
            )}
            <Button kind="secondary" onClick={onReview} disabled={busy !== null}>
              {busy === "review" ? <Loader2 size={14} className="animate-spin" /> : <Stethoscope size={14} />} {busy === "review" ? "Revisando…" : "Revisar"}
            </Button>
            <Button kind="secondary" onClick={onTellTechnician}>
              <MessageSquareShare size={14} /> Avisar a mi técnico
            </Button>
          </div>
        </div>
      </Card>

      {/* Herramientas: las de la barra de uso rápido, con su icono y su nombre */}
      <UserTools onNavigate={onNavigate} />

      {/* El enlace con el técnico: pedirle ayuda y ver lo que ha hecho aquí */}
      <UserLink />

      {/* Arreglos rápidos: lo que le pasa a la persona, no el nombre técnico */}
      {fixes.length > 0 && (
        <Block title="Arreglos rápidos" note="un toque · no borran nada tuyo">
          <div className="grid gap-2.5 sm:grid-cols-2">
            {fixes.map((f) => {
              const Icon = FIX_ICON[f.id];
              const st = fix[f.id];
              return (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => void runFix(f.id, f.action)}
                  disabled={st?.kind === "busy"}
                  className="flex items-start gap-3 rounded-lg border border-line bg-panel p-3 text-left transition-colors hover:border-line-2 hover:bg-panel-2"
                >
                  <Chip color={f.color}>{st?.kind === "busy" ? <Loader2 size={19} className="animate-spin" /> : <Icon size={19} strokeWidth={1.7} />}</Chip>
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm leading-snug font-semibold text-ink">{f.title}</span>
                    <span className={`block text-xs leading-snug ${st?.kind === "error" ? "text-warn" : st?.kind === "done" ? "text-ok" : "text-mute"}`}>{st?.kind === "done" || st?.kind === "error" ? st.text : st?.kind === "busy" ? "Un momento…" : f.hint}</span>
                  </span>
                  {st?.kind === "done" && <span className="shrink-0 rounded-full border border-ok/40 px-2 py-0.5 text-[11px] font-medium text-ok">Hecho</span>}
                </button>
              );
            })}
          </div>
        </Block>
      )}

      {/* Los problemas más comunes: abren el arreglo guiado de «Solucionar problemas» */}
      {!cfg.hideSymptoms && (
        <Block
          title="¿Qué le pasa al equipo?"
          note={
            <button type="button" className="text-neon hover:underline" onClick={() => onNavigate("troubleshoot")}>
              Ver todos
            </button>
          }
        >
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {USER_SYMPTOMS.map((y) => {
              const Icon = SYMPTOM_ICON[y.id] ?? Stethoscope;
              return (
                <button
                  key={y.id}
                  type="button"
                  onClick={() => (y.id === "space" ? onNavigate("space") : onNavigate("troubleshoot", y.id))}
                  className="flex items-center gap-2.5 rounded-lg border border-line bg-panel px-3 py-2.5 text-left text-sm font-medium text-ink transition-colors hover:border-line-2 hover:bg-panel-2"
                >
                  <Icon size={17} strokeWidth={1.7} className="shrink-0 text-dim" />
                  <span className="min-w-0 flex-1 truncate">{y.title}</span>
                  <ChevronRight size={14} className="shrink-0 text-mute" />
                </button>
              );
            })}
          </div>
        </Block>
      )}

      {/* Mi equipo, en claro */}
      <Block title="Mi equipo" note="toca una tarjeta para ver por qué">
        <div className="grid gap-2.5 sm:grid-cols-3">
          {s.cards.map((c) => {
            const tone = TONE[c.level];
            const isOpen = open === c.id;
            return (
              <div key={c.id} className="rounded-lg border border-line bg-panel p-3">
                <button type="button" className="flex w-full items-center justify-between gap-2 text-left" onClick={() => setOpen(isOpen ? null : c.id)} aria-expanded={isOpen}>
                  <span className="text-xs text-dim">{c.title}</span>
                  {isOpen ? <ChevronDown size={14} className="text-mute" /> : <ChevronRight size={14} className="text-mute" />}
                </button>
                <div className={`mt-1 text-lg font-semibold ${tone.text}`}>{c.label}</div>
                <div className="mt-2">
                  <Bar value={c.value} color={BAR[c.level]} />
                </div>
                {isOpen && (
                  <ul className="mt-3 space-y-1.5 text-xs leading-relaxed text-dim">
                    {c.why.map((w) => (
                      <li key={w}>{w}</li>
                    ))}
                  </ul>
                )}
              </div>
            );
          })}
        </div>
      </Block>

      {/* Los datos del equipo, para dictarlos por teléfono */}
      {!cfg.hideData && (
        <Card className="space-y-3 p-5">
          <div className="flex items-center justify-between gap-3">
            <h3 className="flex items-center gap-2 text-[15px] font-semibold tracking-tight">
              <IdCard size={17} className="text-[#60a5fa]" /> Datos de este equipo
            </h3>
            <Button kind="secondary" size="sm" onClick={copyData}>
              <Copy size={13} /> Copiar todo
            </Button>
          </div>
          <dl className="grid gap-x-6 gap-y-2 sm:grid-cols-2 lg:grid-cols-4">
            {data.map(([k, v]) => (
              <div key={k} className="min-w-0">
                <dt className="text-xs text-mute">{k}</dt>
                <dd className="truncate font-mono text-sm text-ink select-text" title={v}>
                  {v || "…"}
                </dd>
              </div>
            ))}
          </dl>
          <p className="text-[11px] text-mute">Si llamas a tu técnico, con esto sabe qué equipo es.</p>
        </Card>
      )}
    </>
  );
}
