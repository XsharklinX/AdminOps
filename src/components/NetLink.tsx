// Enlace entre AdminOps (`link.rs`, `lib/pcLink.ts`): las ventanas para enlazar un equipo de la red con código,
// administrarlo sin entrar en su pantalla (limpiar a fondo, instalar programas, cambiar ajustes con vuelta atrás,
// avisar a quien lo usa, dejarle un archivo), la petición que ve la persona del otro equipo y la tarjeta de
// Acceso remoto donde el técnico lo permite.
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { BellRing, Brush, Check, CircleAlert, ClipboardCopy, FileUp, Hand, History, Info, Link2, Link2Off, Loader2, PackagePlus, Power, RefreshCw, RotateCcw, Search, ShieldCheck, SlidersHorizontal, Stethoscope, TriangleAlert, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { appsApi, type CatalogApp } from "../lib/api";
import { APP_CATEGORY } from "../lib/appAbout";
import { currentJobs, dismissJob, elapsedText, jobHidden, lastJob, runJob, useLinkJobs } from "../lib/linkJobs";
import { publishBadge } from "../lib/machineState";
import { goToPage } from "../lib/navigate";
import {
  agoText,
  boardOrder,
  CLEAN_PARTS,
  cleanSummary,
  fileProgress,
  freedText,
  hostText,
  linkApi,
  reviewHeadline,
  reviewText,
  rowAlerts,
  statusFacts,
  tweakBlocked,
  whenText,
  type BoardRow,
  type CleanResult,
  type HistoryEntry,
  type LinkStatus,
  type PcLink,
  type PendingPair,
  type RemoteReview,
  type RemoteStatus,
  type RemoteTweak,
  type ServiceState,
  type Tone,
} from "../lib/pcLink";
import { navKey } from "../lib/sections";
import { AppIcon } from "./AppIcon";
import { useToast } from "./feedback";
import { Bar, Button, Card, inputClass, Loading, Modal, Toggle } from "./ui";

/** El código que comparan los dos equipos, grande y legible. */
function Code({ code }: { code: string }) {
  return (
    <div className="rounded-xl border border-neon/40 bg-neon/5 py-4 text-center font-mono text-4xl font-semibold tracking-[0.18em] text-ink select-text" aria-label={`Código ${code}`}>
      {code}
    </div>
  );
}

// ---------- Enlazar (en el equipo del técnico) ----------

export function PairDialog({ title, ip, onClose, onLinked }: { title: string; ip: string; onClose: () => void; onLinked: (link: PcLink) => void }) {
  const toast = useToast();
  const [step, setStep] = useState<"intro" | "waiting">("intro");
  const [seen, setSeen] = useState<{ name: string; code: string } | null>(null);
  const [error, setError] = useState("");

  const ask = async () => {
    setStep("waiting");
    setSeen(null);
    setError("");
    const off = await listen<{ name: string; code: string }>("link://code", ({ payload }) => setSeen(payload)).catch(() => () => {});
    try {
      const link = await linkApi.pair(ip);
      toast("ok", `${title} ya está enlazado: se puede administrar desde aquí.`);
      onLinked(link);
    } catch (e) {
      setError(String(e));
      setStep("intro");
    } finally {
      off();
    }
  };
  const cancel = () => {
    if (step === "waiting") void linkApi.pairCancel();
    onClose();
  };

  return (
    <Modal
      title={`Enlazar con ${title}`}
      onClose={cancel}
      footer={
        step === "intro" ? (
          <>
            <Button kind="ghost" onClick={onClose}>
              Cancelar
            </Button>
            <Button onClick={() => void ask()}>
              <Link2 size={14} /> Pedir el enlace
            </Button>
          </>
        ) : (
          <Button kind="ghost" onClick={cancel}>
            Cancelar
          </Button>
        )
      }
    >
      {step === "intro" ? (
        <div className="space-y-3 text-sm text-dim">
          <p>
            Enlazado, lo administras desde aquí sin entrar en su pantalla: limpiarlo a fondo, instalarle programas, cambiarle ajustes, avisar a quien lo usa y dejarle un archivo en el Escritorio.
          </p>
          <ul className="space-y-1.5">
            {["Que tenga AdminOps abierto (o su barra).", "Que en su Acceso remoto esté activado «Este equipo se puede administrar desde otro AdminOps».", "Alguien delante para aceptar: los dos equipos enseñan un código y tiene que ser el mismo."].map((t) => (
              <li key={t} className="flex items-start gap-2">
                <Check size={14} className="mt-0.5 shrink-0 text-ok" />
                <span>{t}</span>
              </li>
            ))}
          </ul>
          <p className="text-xs text-mute">Se hace una vez por equipo. El enlace se puede quitar cuando quieras, desde cualquiera de los dos.</p>
          {error && (
            <p className="flex items-start gap-2 rounded-lg border border-warn/40 bg-warn/5 px-3 py-2 text-warn">
              <TriangleAlert size={14} className="mt-0.5 shrink-0" /> <span>{error}</span>
            </p>
          )}
        </div>
      ) : seen ? (
        <div className="space-y-3">
          <p className="text-sm text-dim">
            En la pantalla de <span className="text-ink">{seen.name}</span> tiene que salir este mismo código:
          </p>
          <Code code={seen.code} />
          <p className="text-sm text-dim">Si es el mismo, que pulsen «Aceptar» allí. Si no coincide, cancela: no es ese equipo quien está contestando.</p>
          <p className="flex items-center gap-2 text-xs text-mute">
            <Loader2 size={12} className="animate-spin" /> Esperando a que acepten en el otro equipo…
          </p>
        </div>
      ) : (
        <div className="flex items-center gap-2 py-6 text-sm text-mute">
          <Loader2 size={14} className="animate-spin" /> Llamando a ese equipo…
        </div>
      )}
    </Modal>
  );
}

// ---------- La petición (en el equipo administrado) ----------

/** La petición de enlace que le llega a este equipo. Va montada una vez, en la ventana principal. */
export function PairPrompt() {
  const [pending, setPending] = useState<PendingPair | null>(null);
  useEffect(() => {
    let live = true;
    linkApi.status().then((s) => live && s.pending && setPending(s.pending), () => {});
    const a = listen<PendingPair>("link://pair", ({ payload }) => setPending(payload));
    const b = listen<{ token: string }>("link://pair-done", ({ payload }) => setPending((p) => (p?.token === payload.token ? null : p)));
    return () => {
      live = false;
      void a.then((off) => off(), () => {});
      void b.then((off) => off(), () => {});
    };
  }, []);
  if (!pending) return null;
  const reply = (accept: boolean) => {
    void linkApi.pairAnswer(pending.token, accept);
    setPending(null);
  };
  return (
    <Modal
      title="¿Enlazar este equipo con tu técnico?"
      onClose={() => reply(false)}
      footer={
        <>
          <Button kind="ghost" onClick={() => reply(false)}>
            No
          </Button>
          <Button onClick={() => reply(true)}>
            <Check size={14} /> Aceptar
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <p className="text-sm text-dim">
          El equipo <span className="text-ink">{pending.name}</span> pide administrar este por la red: limpiarlo, instalarle programas, cambiarle ajustes, mandarte avisos y dejarte archivos en el Escritorio.
        </p>
        <Code code={pending.code} />
        <p className="text-sm text-dim">Acepta solo si en la pantalla de tu técnico sale este mismo código. Si no lo esperabas o el código es otro, pulsa «No».</p>
      </div>
    </Modal>
  );
}

// ---------- Administrar (en el equipo del técnico) ----------

type Tab = "clean" | "apps" | "tweaks" | "notice" | "file" | "review" | "history";
const TABS: [Tab, string, typeof Brush][] = [
  ["clean", "Limpiar", Brush],
  ["apps", "Programas", PackagePlus],
  ["tweaks", "Configurar", SlidersHorizontal],
  ["notice", "Avisar", BellRing],
  ["file", "Archivo", FileUp],
  ["review", "Revisión", Stethoscope],
  ["history", "Historial", History],
];

const TONE_TEXT: Record<Tone, string> = { bad: "text-bad", warn: "text-warn", ok: "text-ink", mute: "text-mute" };
const TONE_DOT: Record<Tone, string> = { bad: "bg-bad", warn: "bg-warn", ok: "bg-ok", mute: "bg-mute" };

/** Cómo está el otro equipo, en seis datos. Lo cuenta él mismo por el enlace: no hace falta preparar nada más allí. */
export function StatusFacts({ status, cols = 6 }: { status: RemoteStatus; cols?: 3 | 6 }) {
  return (
    <div className={`grid gap-2 text-xs ${cols === 6 ? "grid-cols-3 sm:grid-cols-6" : "grid-cols-3"}`}>
      {statusFacts(status).map((f) => (
        <div key={f.id} className="min-w-0">
          <div className="text-mute">{f.label}</div>
          <div className={`truncate ${f.tone === "bad" ? "font-medium" : ""} ${TONE_TEXT[f.tone]}`} title={f.id === "av" && status.antivirus?.text ? status.antivirus.text : undefined}>
            {f.value}
          </div>
        </div>
      ))}
    </div>
  );
}

type JobPc = { id: string; name: string; ip: string };

export function ManageDialog({ title, ip, link, onClose, onUnlinked }: { title: string; ip: string; link: PcLink; onClose: () => void; onUnlinked: () => void }) {
  const toast = useToast();
  const jobs = useLinkJobs();
  const [tab, setTab] = useState<Tab>("clean");
  /** Las pestañas ya abiertas siguen montadas: lo escrito en una no se pierde al mirar otra. */
  const [opened, setOpened] = useState<Tab[]>(["clean"]);
  const pc = useMemo<JobPc>(() => ({ id: link.id, name: title, ip }), [link.id, title, ip]);
  const close = () => {
    if (jobs.some((j) => j.pc === link.id && j.state === "running")) toast("ok", `Lo que está en marcha sigue en ${title}: lo ves avanzar en la franja de abajo.`);
    onClose();
  };
  const [there, setThere] = useState<RemoteStatus | null>(null);
  const [error, setError] = useState("");
  const [searching, setSearching] = useState(false);
  const call = useCallback(<T,>(action: Parameters<typeof linkApi.call>[2]) => linkApi.call<T>(link.id, ip, action), [link.id, ip]);
  const hello = useCallback(() => {
    setError("");
    call<RemoteStatus>({ do: "status" }).then(setThere, (e) => setError(String(e)));
  }, [call]);
  useEffect(hello, [hello]);
  /** Lo busca por la red (el router le pudo cambiar la dirección) y vuelve a llamar. */
  const find = async () => {
    setSearching(true);
    await linkApi.board(true).catch(() => []);
    setSearching(false);
    hello();
  };

  const unlink = async () => {
    try {
      await linkApi.remove(link.id, "managed", ip);
      toast("ok", `Enlace con ${title} quitado.`);
      onUnlinked();
    } catch (e) {
      toast("error", String(e));
    }
  };

  return (
    <Modal
      title={`Administrar ${title}`}
      onClose={close}
      width="w-[780px]"
      footer={
        <>
          <span className="mr-auto">
            <Button kind="ghost" onClick={() => void unlink()} title="Deja de poder administrarse desde aquí. También se quita en el otro equipo si responde.">
              <Link2Off size={14} /> Quitar el enlace
            </Button>
          </span>
          <Button kind="secondary" onClick={close}>
            Cerrar
          </Button>
        </>
      }
    >
      {error ? (
        <div className="space-y-3 py-2">
          <p className="flex items-start gap-2 rounded-lg border border-warn/40 bg-warn/5 px-3 py-2 text-sm text-warn">
            <TriangleAlert size={14} className="mt-0.5 shrink-0" /> <span>{error}</span>
          </p>
          <div className="flex flex-wrap gap-2">
            <Button kind="secondary" onClick={hello} disabled={searching}>
              Volver a intentarlo
            </Button>
            <Button kind="ghost" onClick={() => void find()} disabled={searching} title="Por si el router le cambió la dirección: pregunta a los equipos de la red cuál es">
              {searching ? <Loader2 size={14} className="animate-spin" /> : <Search size={14} />} {searching ? "Buscándolo en la red…" : "Buscarlo en la red"}
            </Button>
          </div>
          {/* El historial es de este equipo: se puede mirar aunque el otro no conteste. */}
          <div className="border-t border-line pt-3">
            <h4 className="mb-2 text-sm font-semibold">Lo que se le ha hecho</h4>
            <HistoryTab link={link} title={title} />
          </div>
        </div>
      ) : !there ? (
        <Loading text="Hablando con ese equipo…" />
      ) : (
        <div className="space-y-4">
          <div className="space-y-2.5 rounded-lg border border-line bg-panel px-3 py-2.5">
            <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-mute">
              <ShieldCheck size={13} className="text-ok" /> Enlazado y cifrado · {hostText(there)}
              {there.rebootPending && <span className="rounded-full border border-warn/50 px-2 py-px text-[10.5px] text-warn">Windows pide reiniciar</span>}
            </p>
            {there.freeBytes != null && <StatusFacts status={there} />}
          </div>
          <div className="flex gap-1 rounded-lg bg-panel-2 p-1" role="tablist">
            {TABS.map(([id, label, Icon]) => (
              <button
                key={id}
                role="tab"
                aria-selected={tab === id}
                onClick={() => {
                  setTab(id);
                  setOpened((o) => (o.includes(id) ? o : [...o, id]));
                }}
                className={`flex flex-1 items-center justify-center gap-1.5 rounded-md px-1.5 py-1.5 text-[12.5px] whitespace-nowrap transition-colors ${tab === id ? "bg-panel font-medium text-ink shadow-elev-1" : "text-mute hover:text-ink"}`}>
                <Icon size={13} /> {label}
              </button>
            ))}
          </div>
          {opened.map((t) => (
            <div key={t} role="tabpanel" hidden={tab !== t}>
              {t === "clean" && <CleanTab pc={pc} elevated={there.elevated} />}
              {t === "apps" && <AppsTab pc={pc} call={call} />}
              {t === "tweaks" && <TweaksTab call={call} />}
              {t === "notice" && <NoticeTab call={call} title={title} />}
              {t === "file" && <FileTab link={link} ip={ip} title={title} />}
              {t === "review" && <ReviewTab pc={pc} />}
              {t === "history" && <HistoryTab link={link} title={title} shown={tab === "history"} />}
            </div>
          ))}
        </div>
      )}
    </Modal>
  );
}

type Call = <T>(action: Parameters<typeof linkApi.call>[2]) => Promise<T>;

function Problem({ children }: { children: ReactNode }) {
  return (
    <p className="flex items-start gap-2 text-sm text-warn">
      <TriangleAlert size={14} className="mt-0.5 shrink-0" /> <span>{children}</span>
    </p>
  );
}

function CleanTab({ pc, elevated }: { pc: JobPc; elevated: boolean }) {
  const job = lastJob(useLinkJobs(), pc.id, "clean");
  const [picked, setPicked] = useState<string[]>(() => CLEAN_PARTS.filter((p) => p.on).map((p) => p.id));
  const busy = job?.state === "running";
  const result = job?.state === "ok" ? (job.result as CleanResult) : null;
  const sending = picked.filter((id) => elevated || !CLEAN_PARTS.find((p) => p.id === id)?.admin);
  const run = () => void runJob<CleanResult>(pc, "clean", "", "limpieza", { do: "clean", parts: sending }, cleanSummary).catch(() => {});
  return (
    <div className="space-y-3">
      <div className="space-y-1">
        {CLEAN_PARTS.map((p) => {
          const off = !!p.admin && !elevated;
          const done = result?.parts.find((x) => x.id === p.id);
          return (
            <label key={p.id} className={`flex items-start gap-3 rounded-lg border border-line bg-panel px-3 py-2 ${off ? "opacity-60" : "cursor-pointer hover:border-line-2"}`}>
              <input type="checkbox" className="mt-1 accent-(--color-neon)" disabled={off || busy} checked={!off && picked.includes(p.id)} onChange={(e) => setPicked((l) => (e.target.checked ? [...l, p.id] : l.filter((x) => x !== p.id)))} />
              <span className="min-w-0 flex-1">
                <span className="block text-sm text-ink">{p.label}</span>
                <span className="block text-xs text-mute">{off ? "Necesita AdminOps como administrador en ese equipo." : p.hint}</span>
              </span>
              {done && <span className={`shrink-0 text-xs ${done.freed >= 1_048_576 ? "text-ok" : "text-mute"}`}>{done.freed >= 1_048_576 ? `−${freedText(done.freed)}` : "nada que quitar"}</span>}
            </label>
          );
        })}
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <Button onClick={run} disabled={busy || !sending.length}>
          {busy ? <Loader2 size={14} className="animate-spin" /> : <Brush size={14} />} {busy ? "Limpiando…" : "Limpiar ese equipo"}
        </Button>
        {result && <span className="text-sm text-ok">{cleanSummary(result)}</span>}
        {busy && <span className="text-xs text-mute">{job.step || "Empezando"} · no cierra nada de lo que tengan abierto.</span>}
      </div>
      {job?.state === "error" && <Problem>{job.text}</Problem>}
    </div>
  );
}

function AppsTab({ pc, call }: { pc: JobPc; call: Call }) {
  const jobs = useLinkJobs();
  const [catalog, setCatalog] = useState<CatalogApp[] | null>(null);
  const [installed, setInstalled] = useState<string[] | null>(null);
  /** No se pudo leer lo que ya tiene: la lista no sabe decir «instalado». */
  const [unknown, setUnknown] = useState(false);
  const [query, setQuery] = useState("");
  const [error, setError] = useState("");
  useEffect(() => {
    let live = true;
    appsApi.catalog().then((c) => live && setCatalog(c.apps), (e) => live && setError(String(e)));
    call<{ installed: string[] }>({ do: "apps" }).then(
      (r) => live && setInstalled(r.installed),
      () => {
        if (!live) return;
        setInstalled([]);
        setUnknown(true);
      },
    );
    return () => {
      live = false;
    };
  }, [call]);
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (catalog ?? []).filter((a) => !q || `${a.name} ${APP_CATEGORY[a.category] ?? ""}`.toLowerCase().includes(q)).slice(0, 40);
  }, [catalog, query]);
  const doing = jobs.some((j) => j.pc === pc.id && j.kind === "install" && j.state === "running");
  const install = (a: CatalogApp) => void runJob<{ message: string }>(pc, "install", a.id, `instalando ${a.name}`, { do: "install", id: a.id }, (r) => r.message || `${a.name} instalado.`).catch(() => {});
  if (error) return <Problem>{error}</Problem>;
  if (!catalog) return <Loading text="Cargando el catálogo…" />;
  const has = new Set((installed ?? []).map((i) => i.toLowerCase()));
  return (
    <div className="space-y-3">
      <div className="relative">
        <Search size={14} className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-mute" />
        <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Buscar un programa del catálogo…" aria-label="Buscar un programa" className={`${inputClass} w-full pl-8`} />
      </div>
      <p className="text-xs text-mute">
        Se instala en silencio, sin que nadie tenga que pulsar nada allí. Puedes cerrar esta ventana: sigue, y lo ves en la franja de abajo.{installed === null ? " Mirando lo que ya tiene instalado…" : unknown ? " No se pudo leer lo que ya tiene instalado: puede que alguno ya esté." : ""}
      </p>
      <div className="max-h-80 space-y-1 overflow-y-auto pr-1">
        {shown.map((a) => {
          const job = lastJob(jobs, pc.id, "install", a.id);
          const running = job?.state === "running";
          const already = has.has(a.id.toLowerCase()) || job?.state === "ok";
          return (
            <div key={a.id} className="flex items-center gap-3 rounded-lg border border-line bg-panel px-3 py-2">
              <AppIcon name={a.name} id={a.id} size={28} />
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm text-ink">{a.name}</div>
                <div className={`text-xs ${job && !running ? (job.state === "ok" ? "text-ok" : "text-warn") : "text-mute"}`}>{running ? `${job.step || "Empezando"} · ${elapsedText(Date.now() - job.started)}` : job ? job.text : (APP_CATEGORY[a.category] ?? "")}</div>
              </div>
              {already ? (
                <span className="flex shrink-0 items-center gap-1 text-xs text-ok">
                  <Check size={13} /> instalado
                </span>
              ) : (
                <Button size="sm" kind="secondary" disabled={doing} onClick={() => install(a)}>
                  {running ? <Loader2 size={13} className="animate-spin" /> : <PackagePlus size={13} />} {running ? "Instalando…" : "Instalar"}
                </Button>
              )}
            </div>
          );
        })}
        {!shown.length && <p className="py-4 text-center text-sm text-mute">Ningún programa del catálogo coincide con «{query}».</p>}
      </div>
    </div>
  );
}

const SEV_ICON = { bad: CircleAlert, warn: TriangleAlert, info: Info } as const;
const SEV_TONE = { bad: "text-bad", warn: "text-warn", info: "text-mute" } as const;

/** La revisión completa del otro equipo (la misma del Panel), con sus pruebas. */
function ReviewTab({ pc }: { pc: JobPc }) {
  const toast = useToast();
  const job = lastJob(useLinkJobs(), pc.id, "review");
  const busy = job?.state === "running";
  const review = job?.state === "ok" ? (job.result as RemoteReview) : null;
  const run = () => void runJob<RemoteReview>(pc, "review", "", "revisión completa", { do: "review" }, (r) => reviewHeadline(r).text).catch(() => {});
  const head = review ? reviewHeadline(review) : null;
  const order = { bad: 0, warn: 1, info: 2 } as const;
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-3">
        <Button onClick={run} disabled={busy}>
          {busy ? <Loader2 size={14} className="animate-spin" /> : <Stethoscope size={14} />} {busy ? "Revisando…" : review ? "Volver a revisar" : "Revisar ese equipo"}
        </Button>
        {busy ? (
          <span className="text-xs text-mute">{job.step || "Empezando"} · {elapsedText(Date.now() - job.started)}. Tarda alrededor de un minuto; puedes cerrar esta ventana.</span>
        ) : (
          !review && <span className="text-xs text-mute">Discos, estabilidad, drivers, seguridad y actualizaciones, con las pruebas de cada cosa. Solo mira: no cambia nada allí.</span>
        )}
        {review && !busy && (
          <Button
            kind="ghost"
            size="sm"
            onClick={() =>
              void navigator.clipboard.writeText(reviewText(pc.name, review)).then(
                () => toast("ok", "Revisión copiada: pégala en el informe."),
                () => toast("error", "No se pudo copiar."),
              )
            }
          >
            <ClipboardCopy size={13} /> Copiar para el informe
          </Button>
        )}
      </div>
      {job?.state === "error" && <Problem>{job.text}</Problem>}
      {review && head && (
        <div className="overflow-hidden rounded-lg border border-line">
          <div className="border-b border-line bg-panel px-3 py-2.5">
            <div className="flex items-center gap-2 text-[15px] font-semibold text-ink">
              <span className={`size-2 rounded-full ${TONE_DOT[head.tone]}`} /> {head.text}
            </div>
            <div className="mt-0.5 text-xs text-mute">
              Revisado {agoText(review.timestamp * 1000)}
              {review.security != null && ` · Seguridad ${review.security}/100`}
              {review.unchecked > 0 && ` · ${review.unchecked} ${review.unchecked === 1 ? "cosa no se pudo" : "cosas no se pudieron"} comprobar${review.admin ? "" : " (allí no hay administrador)"}`}
            </div>
          </div>
          <div className="max-h-72 divide-y divide-line overflow-y-auto">
            {[...review.findings]
              .sort((a, b) => order[a.severity] - order[b.severity])
              .map((f, i) => {
                const Icon = SEV_ICON[f.severity];
                return (
                  <div key={`${f.area}-${f.title}-${i}`} className="flex items-start gap-3 px-3 py-2">
                    <Icon size={15} className={`mt-0.5 shrink-0 ${SEV_TONE[f.severity]}`} />
                    <div className="min-w-0 flex-1">
                      <div className="font-mono text-[10.5px] tracking-[0.06em] text-mute uppercase">{f.area}</div>
                      <div className="text-sm text-ink select-text">{f.title}</div>
                      {(f.detail || f.proof[0]) && <div className="text-xs text-dim select-text">{f.detail || `${f.proof[0].when} · ${f.proof[0].what}`}</div>}
                    </div>
                  </div>
                );
              })}
            {!review.findings.length && <p className="px-3 py-4 text-sm text-mute">No hay nada que atender en ese equipo.</p>}
          </div>
        </div>
      )}
    </div>
  );
}

/** Todo lo que se ha hecho en ese equipo por el enlace: qué, cuándo y cómo acabó. */
function HistoryTab({ link, title, shown = true }: { link: PcLink; title: string; shown?: boolean }) {
  const toast = useToast();
  const finished = useLinkJobs().filter((j) => j.pc === link.id && j.state !== "running").length;
  const [list, setList] = useState<HistoryEntry[] | null>(null);
  useEffect(() => {
    let live = true;
    // También al volver a la pestaña: un aviso, un ajuste o un archivo no pasan por la franja.
    if (shown) linkApi.history(link.id).then((h) => live && setList(h), () => live && setList([]));
    return () => {
      live = false;
    };
  }, [link.id, finished, shown]);
  if (!list) return <Loading text="Leyendo el historial…" />;
  if (!list.length) return <p className="py-3 text-sm text-mute">Todavía no se le ha hecho nada por el enlace. Lo que hagas desde aquí queda apuntado con su fecha y su resultado.</p>;
  const copy = () => {
    const text = [`Hecho en ${title} con AdminOps, por la red`, ...list.map((e) => `- ${new Date(e.when).toLocaleString("es")} · ${e.what}${e.detail ? `: ${e.detail}` : ""}${e.ok ? "" : " (no se pudo)"}`)].join("\n");
    void navigator.clipboard.writeText(text).then(
      () => toast("ok", "Historial copiado: pégalo en el informe."),
      () => toast("error", "No se pudo copiar."),
    );
  };
  return (
    <div className="space-y-2">
      <div className="max-h-80 space-y-1 overflow-y-auto pr-1">
        {list.map((e, i) => (
          <div key={`${e.when}-${i}`} className="flex items-start gap-3 rounded-lg border border-line bg-panel px-3 py-2">
            <span className={`mt-1.5 size-2 shrink-0 rounded-full ${e.ok ? "bg-ok" : "bg-warn"}`} />
            <div className="min-w-0 flex-1">
              <div className="text-sm text-ink">{e.what}</div>
              {e.detail && <div className={`text-xs ${e.ok ? "text-dim" : "text-warn"}`}>{e.detail}</div>}
            </div>
            <span className="shrink-0 text-xs text-mute">{whenText(e.when)}</span>
          </div>
        ))}
      </div>
      <Button kind="ghost" size="sm" onClick={copy}>
        <ClipboardCopy size={13} /> Copiar para el informe
      </Button>
    </div>
  );
}

function TweaksTab({ call }: { call: Call }) {
  const [data, setData] = useState<{ tweaks: RemoteTweak[]; elevated: boolean } | null>(null);
  const [error, setError] = useState("");
  const [notes, setNotes] = useState<Record<string, { ok: boolean; text: string }>>({});
  const load = useCallback(() => call<{ tweaks: RemoteTweak[]; elevated: boolean }>({ do: "tweaks" }).then(setData, (e) => setError(String(e))), [call]);
  useEffect(() => {
    void load();
  }, [load]);
  const change = async (t: RemoteTweak, on: boolean) => {
    try {
      const r = await call<{ status: string; message: string }>({ do: "tweak", id: t.id, on });
      setNotes((n) => ({ ...n, [t.id]: { ok: true, text: on ? `Activado.${t.reboot ? " Termina de aplicarse al reiniciar." : ""}` : "Quitado: vuelve a como estaba." } }));
      setData((d) => d && { ...d, tweaks: d.tweaks.map((x) => (x.id === t.id ? { ...x, status: r.status } : x)) });
    } catch (e) {
      setNotes((n) => ({ ...n, [t.id]: { ok: false, text: String(e) } }));
      throw e;
    }
  };
  if (error) return <Problem>{error}</Problem>;
  if (!data) return <Loading text="Leyendo cómo está configurado…" />;
  return (
    <div className="space-y-3">
      <p className="text-xs text-mute">Lo que actives aquí queda apuntado en el historial de ese equipo y se quita con el mismo interruptor: vuelve a como estaba.</p>
      <div className="space-y-1">
        {/* Primero lo que se puede cambiar tal como está abierto AdminOps allí. */}
        {[...data.tweaks.filter((t) => !tweakBlocked(t, data.elevated)), ...data.tweaks.filter((t) => tweakBlocked(t, data.elevated))].map((t) => {
          const why = tweakBlocked(t, data.elevated);
          const note = notes[t.id];
          return (
            <div key={t.id} className={`flex items-start gap-3 rounded-lg border border-line bg-panel px-3 py-2 ${why ? "opacity-70" : ""}`}>
              <div className="min-w-0 flex-1">
                <div className="text-sm text-ink">{t.name}</div>
                <div className="text-xs text-mute">{t.description}</div>
                {(why || note) && <div className={`mt-0.5 text-xs ${why || !note?.ok ? "text-warn" : "text-ok"}`}>{why || note?.text}</div>}
              </div>
              <span className="mt-0.5 shrink-0">
                <Toggle checked={t.status === "applied"} disabled={!!why} label={t.name} onChange={(on) => change(t, on)} />
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function NoticeTab({ call, title }: { call: Call; title: string }) {
  const toast = useToast();
  const [text, setText] = useState("");
  const [minutes, setMinutes] = useState(10);
  const [busy, setBusy] = useState("");
  const run = async (what: string, action: Parameters<typeof linkApi.call>[2], ok: string) => {
    setBusy(what);
    try {
      await call(action);
      toast("ok", ok);
      if (what === "notice") setText("");
    } catch (e) {
      toast("error", String(e));
    } finally {
      setBusy("");
    }
  };
  return (
    <div className="space-y-4">
      <div className="space-y-2">
        <h4 className="text-sm font-semibold">Mandarle un aviso</h4>
        <p className="text-xs text-mute">Le sale en pantalla con «Mensaje de tu técnico» de título: una notificación de Windows, o una ventana si allí atiende el propio equipo. Si no hay nadie con la sesión abierta, te lo dice.</p>
        <textarea value={text} onChange={(e) => setText(e.target.value.slice(0, 240))} rows={3} placeholder="Voy a instalarte el programa de facturas: en diez minutos lo tienes." className={`${inputClass} w-full resize-none`} aria-label="Texto del aviso" />
        <Button disabled={!text.trim() || !!busy} onClick={() => void run("notice", { do: "notice", text: text.trim() }, `Aviso enviado a ${title}.`)}>
          {busy === "notice" ? <Loader2 size={14} className="animate-spin" /> : <BellRing size={14} />} Enviar el aviso
        </Button>
      </div>
      <div className="space-y-2 border-t border-line pt-3">
        <h4 className="text-sm font-semibold">Reiniciar con aviso</h4>
        <p className="text-xs text-mute">A la persona le sale el aviso con dos botones: «Aplazar 10 min» (dos veces como mucho; nunca lo adelanta) y «Reiniciar ya». Si allí atiende el propio equipo, el aviso es una ventana sin botones, más el de Windows.</p>
        <div className="flex flex-wrap items-center gap-2">
          <select value={minutes} onChange={(e) => setMinutes(Number(e.target.value))} className={`${inputClass} w-auto`} aria-label="Dentro de cuánto se reinicia">
            {[5, 10, 30, 60].map((m) => (
              <option key={m} value={m}>
                Dentro de {m} minutos
              </option>
            ))}
          </select>
          <Button kind="secondary" disabled={!!busy} onClick={() => void run("restart", { do: "restart", minutes }, `${title} se reinicia en ${minutes} minutos. Quien tenga la sesión abierta ve el aviso.`)}>
            {busy === "restart" ? <Loader2 size={14} className="animate-spin" /> : <RotateCcw size={14} />} Programar el reinicio
          </Button>
          <Button kind="ghost" disabled={!!busy} onClick={() => void run("cancel", { do: "restart-cancel" }, "Reinicio cancelado.")} title="Quita el reinicio que hubiera programado en ese equipo">
            Cancelar el reinicio
          </Button>
        </div>
      </div>
    </div>
  );
}

function FileTab({ link, ip, title }: { link: PcLink; ip: string; title: string }) {
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<{ sent: number; total: number } | null>(null);
  const [done, setDone] = useState("");
  const [error, setError] = useState("");
  const send = async () => {
    setBusy(true);
    setDone("");
    setError("");
    setProgress(null);
    const off = await listen<{ id: string; sent: number; total: number }>("link://file", ({ payload }) => payload.id === link.id && setProgress(payload)).catch(() => () => {});
    try {
      setDone(await linkApi.sendFile(link.id, ip));
    } catch (e) {
      setError(String(e));
    } finally {
      off();
      setBusy(false);
      setProgress(null);
    }
  };
  const p = progress ? fileProgress(progress.sent, progress.total) : null;
  return (
    <div className="space-y-3">
      <p className="text-sm text-dim">
        Eliges un archivo de este equipo y aparece en el Escritorio de {title}: un instalador, un documento, una plantilla. Hasta 200 MB. No se abre ni se ejecuta solo, y no pisa lo que ya haya con ese nombre.
      </p>
      <Button onClick={() => void send()} disabled={busy}>
        {busy ? <Loader2 size={14} className="animate-spin" /> : <FileUp size={14} />} {busy ? "Mandando…" : "Elegir un archivo y mandarlo"}
      </Button>
      {p && (
        <div className="space-y-1">
          <Bar value={p.pct} />
          <div className="text-xs text-mute">{p.text}</div>
        </div>
      )}
      {done && (
        <p className="flex items-center gap-2 text-sm text-ok">
          <Check size={14} /> Ya está en su Escritorio como «{done}».
        </p>
      )}
      {error && <Problem>{error}</Problem>}
    </div>
  );
}

// ---------- Acceso remoto: permitirlo y ver los enlaces ----------

export function LinkCard({ isAdmin }: { isAdmin: boolean }) {
  const toast = useToast();
  const [status, setStatus] = useState<LinkStatus | null>(null);
  const [managing, setManaging] = useState<PcLink | null>(null);
  const load = useCallback(() => linkApi.status().then(setStatus, () => {}), []);
  /** Con la red marcada como «Pública», Windows no deja entrar a nadie: el técnico solo vería «no responde». */
  const [publicNet, setPublicNet] = useState(false);
  const accepting = status?.accept ?? false;
  useEffect(() => {
    if (!accepting) return;
    let live = true;
    linkApi.netCheck().then((p) => live && setPublicNet(p), () => {});
    return () => {
      live = false;
    };
  }, [accepting]);
  /** El enlace del equipo: quién lo atiende cuando nadie tiene AdminOps abierto. */
  const [service, setService] = useState<ServiceState | null>(null);
  useEffect(() => {
    let live = true;
    linkApi.serviceState().then((s) => live && setService(s), () => {});
    return () => {
      live = false;
    };
  }, [accepting]);
  /** El enlace de la empresa: el técnico en quien confía este equipo, y la huella de este equipo como técnico. */
  const [trust, setTrust] = useState<{ name: string; mark: string } | null>(null);
  const [myMark, setMyMark] = useState("");
  const loadTrust = useCallback(() => linkApi.trustState().then(setTrust, () => {}), []);
  useEffect(() => {
    void loadTrust();
    linkApi.techMark().then(setMyMark, () => {});
    const off = listen("link://changed", () => void loadTrust());
    return () => void off.then((f) => f(), () => {});
  }, [loadTrust]);
  const dropTrust = async () => {
    try {
      await linkApi.trustClear();
      setTrust(null);
      toast("ok", "Hecho: para enlazar este equipo vuelve a hacer falta comparar el código.");
    } catch (e) {
      toast("error", String(e));
    }
  };
  const makePrivate = async () => {
    try {
      await linkApi.netPrivate();
      setPublicNet(await linkApi.netCheck());
      toast("ok", "La red de este equipo ya es privada: el enlace puede entrar.");
    } catch (e) {
      toast("error", String(e));
    }
  };
  useEffect(() => {
    void load();
    // Al aceptar o quitarse un enlace desde el otro equipo, la lista cambia sin que aquí se toque nada.
    const off = listen("link://changed", () => void load());
    // Si quien atiende la red es la barra (otro proceso), su aviso no llega aquí: se vuelve a leer al volver a la ventana.
    const onFocus = () => void load();
    window.addEventListener("focus", onFocus);
    return () => {
      window.removeEventListener("focus", onFocus);
      void off.then((f) => f(), () => {});
    };
  }, [load]);
  if (!status) return null;
  const mine = status.links.filter((l) => l.role === "managed");
  const theirs = status.links.filter((l) => l.role === "controller");
  const remove = async (l: PcLink) => {
    try {
      setStatus(await linkApi.remove(l.id, l.role));
      toast("ok", `Enlace con ${l.name} quitado.`);
    } catch (e) {
      toast("error", String(e));
    }
  };
  const list = (title: string, links: PcLink[]) =>
    links.length > 0 && (
      <div className="space-y-1">
        <h4 className="text-xs font-medium text-mute">{title}</h4>
        {links.map((l) => (
          <div key={`${l.role}-${l.id}`} className="flex items-center gap-3 rounded-lg border border-line bg-panel px-3 py-2">
            <Link2 size={14} className="shrink-0 text-neon" />
            <span className="min-w-0 flex-1 truncate text-sm text-ink">{l.name}</span>
            <span className="shrink-0 text-xs text-mute">{l.role === "managed" && l.seen ? `contestó ${agoText(l.seen)}` : `desde el ${new Date(l.since).toLocaleDateString("es")}`}</span>
            {l.role === "managed" && (
              <Button size="sm" kind="secondary" onClick={() => setManaging(l)}>
                Administrar
              </Button>
            )}
            <Button size="sm" kind="ghost" onClick={() => void remove(l)}>
              Quitar
            </Button>
          </div>
        ))}
      </div>
    );
  return (
    <Card title="Administrar con AdminOps desde otro equipo" icon={<Link2 size={14} />}>
      <div className="space-y-3">
        <div className="flex items-start gap-4">
          <div className="min-w-0 flex-1 space-y-1">
            <div className="text-sm text-ink">Este equipo se puede administrar desde otro AdminOps</div>
            <p className="text-xs text-dim">
              Tu técnico lo enlaza desde su equipo (Remoto › Equipos de la red) y alguien lo acepta aquí comparando un código. Después puede limpiarlo, instalarle programas, cambiarle ajustes, mandar avisos y dejar archivos, sin entrar en la pantalla. Solo por la red local{service?.wanted ? "." : ", y solo mientras AdminOps o su barra estén abiertos."}
            </p>
            <p className="text-xs text-mute">
              {!isAdmin ? "Lo cambia el técnico, con AdminOps abierto como administrador." : status.accept ? (status.listening ? `Activado: atiende a la red local por el puerto ${status.port}.` : "Activado: empieza a atender en unos segundos.") : "Apagado: nadie puede enlazarse ni mandar órdenes a este equipo."}
            </p>
          </div>
          <Toggle
            checked={status.accept}
            disabled={!isAdmin}
            label="Este equipo se puede administrar desde otro AdminOps"
            onChange={async (on) => {
              try {
                setStatus(await linkApi.setAccept(on));
              } catch (e) {
                toast("error", String(e));
                throw e;
              }
            }}
          />
        </div>
        {(status.accept || service?.wanted) && service && (
          <div className="flex items-start gap-4 border-t border-line/60 pt-3">
            <div className="min-w-0 flex-1 space-y-1">
              <div className="text-sm text-ink">Que lo atienda el equipo, siempre</div>
              <p className="text-xs text-dim">
                Windows atiende el enlace desde que arranca, aunque nadie haya iniciado sesión o AdminOps esté cerrado, y con permisos completos. El enlace pasa a ser del equipo: vale para cualquier persona que lo use. Como manda con permisos completos, no se enlaza comparando un código: solo con el enlace de la empresa (la configuración de empresa de tu técnico, importada aquí). Los equipos ya enlazados con esta cuenta hay que enlazarlos otra vez.
              </p>
              <p className="text-xs text-mute">
                {service.portable
                  ? "Desde un pendrive no se puede: hace falta AdminOps instalado en este equipo."
                  : !isAdmin
                    ? "Lo cambia el técnico, con AdminOps abierto como administrador."
                    : !service.wanted && !service.trusted
                      ? "Antes importa aquí la configuración de empresa marcando «Enlace de la empresa» (Ajustes → General)."
                      : service.wanted
                      ? service.answering
                        ? "Activado: lo atiende una tarea del sistema de Windows (\\AdminOps\\Enlace en el Programador de tareas)."
                        : "Activado, pero ahora mismo no está atendiendo. Apágalo y vuelve a activarlo; si sigue igual, puede que el antivirus no deje arrancar la tarea."
                      : "Apagado: el enlace solo se atiende con AdminOps o su barra abiertos."}
              </p>
            </div>
            <Toggle
              checked={service.wanted}
              disabled={!service.can || (!service.wanted && !service.trusted)}
              label="Que lo atienda el equipo, siempre"
              onChange={async (on) => {
                try {
                  setService(await linkApi.serviceSet(on));
                  void load();
                } catch (e) {
                  toast("error", String(e));
                  throw e;
                }
              }}
            />
          </div>
        )}
        {status.accept && publicNet && (
          <div className="flex flex-wrap items-center gap-3 rounded-lg border border-warn/40 bg-warn/5 px-3 py-2 text-sm text-warn">
            <TriangleAlert size={14} className="shrink-0" />
            <span className="min-w-0 flex-1">La red de este equipo está marcada como «Pública»: así Windows no deja entrar el enlace, y tu técnico solo verá que no responde.</span>
            <Button size="sm" kind="secondary" disabled={!isAdmin} onClick={() => void makePrivate()} title={isAdmin ? "Marca como privada la red a la que está conectado ahora (la de la oficina o la de casa)" : "Lo cambia el técnico, con AdminOps abierto como administrador"}>
              Marcarla como privada
            </Button>
          </div>
        )}
        {trust && (
          <div className="flex flex-wrap items-center gap-3 border-t border-line/60 pt-3">
            <div className="min-w-0 flex-1 space-y-1">
              <div className="text-sm text-ink">Enlace de la empresa: confía en «{trust.name}»</div>
              <p className="text-xs text-dim">
                Se marcó al importar la configuración de empresa. Ese equipo, y solo ese, enlaza con este sin que nadie compare un código. Huella de su llave: <span className="font-mono text-ink select-text">{trust.mark}</span> (en su AdminOps tiene que salir la misma).
              </p>
            </div>
            <Button size="sm" kind="ghost" disabled={!isAdmin} onClick={() => void dropTrust()} title={isAdmin ? "Vuelve a hacer falta comparar el código para enlazar" : "Lo cambia el técnico, con AdminOps abierto como administrador"}>
              Dejar de confiar
            </Button>
          </div>
        )}
        {list("Quién administra este equipo", theirs)}
        {list("Equipos que administras desde aquí", mine)}
        {isAdmin && myMark && (
          <p className="border-t border-line/60 pt-3 text-xs text-mute">
            Enlace de la empresa: la configuración de empresa que exportas (Ajustes → General) lleva la llave pública de este equipo. En los equipos donde se importe con administrador, marcando «Enlace de la empresa», enlazas desde aquí sin comparar código. Huella de tu llave: <span className="font-mono text-dim select-text">{myMark}</span>.
          </p>
        )}
      </div>
      {managing && (
        <ManageDialog
          title={managing.name}
          ip={managing.lastIp}
          link={managing}
          onClose={() => setManaging(null)}
          onUnlinked={() => {
            setManaging(null);
            void load();
          }}
        />
      )}
    </Card>
  );
}

// ---------- La franja de lo que está en marcha ----------

/** Lo que la franja enseña ahora (leído al momento, no lo de cuando se pintó). */
const lastJobsShown = () => currentJobs().filter((j) => !jobHidden(j.id));

/**
 * Abajo, lo que los equipos enlazados están haciendo ahora y lo que acaba de terminar. Va montada una vez, en la
 * ventana principal: también lleva al icono de «Remoto» el número de enlazados que piden atención.
 */
export function LinkTray() {
  const jobs = useLinkJobs().filter((j) => !jobHidden(j.id));
  const [, tick] = useState(0);
  // Mientras haya algo en marcha o recién terminado, un pulso por segundo: cuenta el tiempo y retira solo, al medio
  // minuto, lo que salió bien. Lo que falló se queda hasta que se lea.
  const live = jobs.some((j) => j.state !== "error");
  useEffect(() => {
    if (!live) return;
    const t = window.setInterval(() => {
      for (const j of lastJobsShown()) if (j.state === "ok" && Date.now() - j.ended > 30_000) dismissJob(j.id);
      tick((n) => n + 1);
    }, 1000);
    return () => window.clearInterval(t);
  }, [live]);
  useEffect(() => {
    const publish = (rows: BoardRow[]) => {
      const n = rows.filter((r) => r.state !== "ok" || rowAlerts(r).length > 0).length;
      const help = rows.filter((r) => r.status?.help).length;
      publishBadge(navKey("stations", "linked"), n ? { tone: "warn", text: String(n), title: help ? `${help} ${help === 1 ? "equipo enlazado pide" : "equipos enlazados piden"} ayuda` : `${n} ${n === 1 ? "equipo enlazado pide" : "equipos enlazados piden"} atención o no ${n === 1 ? "responde" : "responden"}` } : null);
    };
    linkApi.board(false).then(publish, () => {});
    const a = listen<BoardRow[]>("link://board", ({ payload }) => publish(payload));
    // El aviso de Windows de un enlazado (pide ayuda, ha vuelto) lleva a su tablero.
    const b = listen("link://open", () => goToPage("stations", "linked"));
    return () => {
      void a.then((off) => off(), () => {});
      void b.then((off) => off(), () => {});
    };
  }, []);
  if (!jobs.length) return null;
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-0 z-40 flex justify-center px-4 pb-3" role="status" aria-label="En marcha en los equipos enlazados">
      <div className="pointer-events-auto flex max-w-full flex-col divide-y divide-line overflow-hidden rounded-xl border border-line-2 bg-panel shadow-elev-3">
        {jobs.slice(-4).map((j) => (
          <div key={j.id} className="flex items-center gap-3 px-3.5 py-2 text-[13px]">
            {j.state === "running" ? <Loader2 size={14} className="shrink-0 animate-spin text-neon" /> : <span className={`size-2 shrink-0 rounded-full ${j.state === "ok" ? "bg-ok" : "bg-warn"}`} />}
            <span className="shrink-0 font-medium text-ink">{j.pcName}</span>
            <span className="shrink-0 text-dim">{j.label}</span>
            <span className={`min-w-0 flex-1 truncate ${j.state === "error" ? "text-warn" : "text-mute"}`} title={j.state === "running" ? undefined : j.text}>
              {j.state === "running" ? `${j.step || "empezando"} · ${elapsedText(Date.now() - j.started)}` : j.text}
            </span>
            {j.state !== "running" && (
              <button type="button" onClick={() => dismissJob(j.id)} className="grid size-6 shrink-0 place-items-center rounded text-mute hover:bg-panel-2 hover:text-ink" aria-label="Quitar de la franja" title="Quitar">
                <X size={13} />
              </button>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

// ---------- El tablero de enlazados ----------

/** Lee el tablero y se entera cuando cambia. */
export function useBoard(): { rows: BoardRow[] | null; refreshing: boolean; refresh: () => Promise<void>; patch: (id: string, p: Partial<BoardRow>) => void } {
  const [rows, setRows] = useState<BoardRow[] | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  useEffect(() => {
    let live = true;
    linkApi.board(false).then((r) => live && setRows(r), () => live && setRows([]));
    const off = listen<BoardRow[]>("link://board", ({ payload }) => live && setRows(payload));
    return () => {
      live = false;
      void off.then((f) => f(), () => {});
    };
  }, []);
  const refresh = useCallback(async () => {
    setRefreshing(true);
    try {
      setRows(await linkApi.board(true));
    } catch {
      /* se queda lo que había */
    } finally {
      setRefreshing(false);
    }
  }, []);
  const patch = useCallback((id: string, p: Partial<BoardRow>) => setRows((l) => l && l.map((r) => (r.id === id ? { ...r, ...p } : r))), []);
  return { rows, refreshing, refresh, patch };
}

/** Lo que se puede hacer con un enlazado que no responde: encenderlo, o que avise cuando vuelva. */
export function AwayActions({ row, onChanged, wake = true }: { row: BoardRow; onChanged: (watched: boolean) => void; wake?: boolean }) {
  const toast = useToast();
  return (
    <>
      {wake && (row.state === "off" || row.state === "moved") && row.canWake && (
        <Button
          size="sm"
          kind="secondary"
          onClick={() => {
            linkApi.wake(row.id).then(
              () => toast("ok", `Señal de encendido enviada a ${row.name}. Si está preparado para encenderse por la red, arranca en un minuto.`),
              (err) => toast("error", String(err)),
            );
          }}
          title="Manda la señal de encendido por la red (Wake-on-LAN)"
        >
          <Power size={13} /> Encender
        </Button>
      )}
      <Button
        size="sm"
        kind={row.watched ? "secondary" : "ghost"}
        onClick={() => {
          void linkApi.watch(row.id, !row.watched).then(() => {
            toast("ok", row.watched ? `Ya no avisa cuando vuelva ${row.name}.` : `Te aviso en cuanto ${row.name} vuelva a contestar (con AdminOps abierto).`);
            onChanged(!row.watched);
          }, (err) => toast("error", String(err)));
        }}
      >
        <BellRing size={13} /> {row.watched ? "Avisando cuando vuelva" : "Avisarme cuando vuelva"}
      </Button>
    </>
  );
}

/** Remoto › Equipos de la red › Enlazados: todos los equipos que administras, de un vistazo. */
export function LinkBoard() {
  const { rows, refreshing, refresh, patch } = useBoard();
  const [managing, setManaging] = useState<BoardRow | null>(null);
  const [links, setLinks] = useState<PcLink[]>([]);
  const loadLinks = useCallback(() => linkApi.status().then((s) => setLinks(s.links), () => {}), []);
  useEffect(() => {
    void loadLinks();
    const off = listen("link://changed", () => {
      void loadLinks();
      void linkApi.board(true).catch(() => []);
    });
    return () => void off.then((f) => f(), () => {});
  }, [loadLinks]);
  if (!rows) return <Loading text="Preguntando a los equipos enlazados…" />;
  const sorted = boardOrder(rows);
  const answering = rows.filter((r) => r.state === "ok").length;
  const seen = async (r: BoardRow) => {
    if (r.status?.help) await linkApi.call(r.id, r.ip, { do: "help-seen", id: r.status.help.id }).catch(() => {});
    void refresh();
  };
  return (
    <div className="mx-auto flex max-w-(--page-max) flex-col gap-4 px-8 py-6">
      <div className="flex flex-wrap items-center gap-3">
        <p className="min-w-0 flex-1 text-sm text-dim" role="status">
          {rows.length ? `${rows.length === 1 ? "1 equipo enlazado" : `${rows.length} equipos enlazados`} · ${answering} ${answering === 1 ? "contesta" : "contestan"} ahora. Se les pregunta cada minuto mientras AdminOps está abierto.` : ""}
        </p>
        <Button kind="secondary" onClick={() => void refresh()} disabled={refreshing}>
          {refreshing ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />} {refreshing ? "Preguntando…" : "Actualizar"}
        </Button>
      </div>
      {!rows.length ? (
        <Card className="space-y-2 p-6 text-sm text-dim">
          <div className="text-base font-semibold text-ink">Aún no administras ningún equipo por el enlace</div>
          <p>En «En esta red», abre los tres puntos de un equipo que tenga AdminOps y elige «Enlazar con AdminOps…». Alguien lo acepta allí comparando un código, y desde entonces sale aquí con cómo está, lo último que le hiciste y lo que pide atención.</p>
        </Card>
      ) : (
        <Card className="overflow-hidden p-0!">
          <div className="grid grid-cols-[minmax(0,1.7fr)_minmax(0,0.8fr)_minmax(0,0.8fr)_minmax(0,0.8fr)_minmax(0,0.9fr)_minmax(0,1.5fr)] gap-3 border-b border-line px-4 py-2 font-mono text-[10.5px] tracking-[0.08em] text-mute uppercase">
            <span>Equipo</span>
            <span>Sesión</span>
            <span>Espacio</span>
            <span>Sin reiniciar</span>
            <span>Antivirus</span>
            <span>Lo último</span>
          </div>
          <div className="divide-y divide-line">
            {sorted.map((r) => {
              const alerts = rowAlerts(r);
              const ok = r.state === "ok" && r.status;
              const facts = ok ? Object.fromEntries(statusFacts(r.status!).map((f) => [f.id, f])) : null;
              const dot: Tone = !ok ? (r.state === "unlinked" || r.state === "error" ? "warn" : "mute") : alerts.some((a) => a.tone === "bad") ? "bad" : alerts.length ? "warn" : "ok";
              const cell = (id: string) => (facts ? <span className={`truncate ${TONE_TEXT[facts[id].tone]} ${facts[id].tone === "bad" ? "font-medium" : ""}`}>{facts[id].value}</span> : <span className="text-mute">—</span>);
              return (
                <div key={r.id} className={ok ? "" : "bg-panel/40"}>
                  <button type="button" onClick={() => ok && setManaging(r)} disabled={!ok} title={ok ? "Administrar este equipo" : r.why} className="grid w-full grid-cols-[minmax(0,1.7fr)_minmax(0,0.8fr)_minmax(0,0.8fr)_minmax(0,0.8fr)_minmax(0,0.9fr)_minmax(0,1.5fr)] items-center gap-3 px-4 py-2.5 text-left text-[13px] enabled:hover:bg-panel-2">
                    <span className="flex min-w-0 items-center gap-2.5">
                      <span className={`size-2 shrink-0 rounded-full ${TONE_DOT[dot]}`} />
                      <span className="min-w-0">
                        <span className={`block truncate font-medium ${ok ? "text-ink" : "text-dim"}`}>{r.name}</span>
                        <span className="block truncate text-[11px] text-mute">{ok ? [r.ip, r.status!.os].filter(Boolean).join(" · ") : `contestó ${agoText(r.seen)}`}</span>
                      </span>
                    </span>
                    {cell("user")}
                    {cell("free")}
                    {cell("uptime")}
                    {cell("av")}
                    <span className="min-w-0 truncate text-dim" title={r.last ? `${r.last.what}${r.last.detail ? `: ${r.last.detail}` : ""}` : undefined}>
                      {r.last ? `${r.last.what.toLowerCase()} · ${agoText(r.last.when)}` : "—"}
                    </span>
                  </button>
                  {(alerts.length > 0 || !ok) && (
                    <div className="flex flex-wrap items-center gap-2 px-4 pb-2.5 pl-[2.6rem] text-xs">
                      {ok ? (
                        <>
                          {r.status!.help && (
                            <span className="flex min-w-0 items-center gap-1.5 text-warn">
                              <Hand size={13} className="shrink-0" />
                              <span className="truncate">
                                {r.status!.help.user}: «{r.status!.help.text}» · {agoText(r.status!.help.when)}
                              </span>
                            </span>
                          )}
                          {alerts.filter((a) => !a.text.startsWith("pide ayuda")).map((a) => (
                            <span key={a.text} className={`rounded-full border px-2 py-px ${a.tone === "bad" ? "border-bad/50 text-bad" : "border-warn/50 text-warn"}`}>
                              {a.text}
                            </span>
                          ))}
                          {r.status!.help && (
                            <Button size="sm" kind="ghost" onClick={() => void seen(r)} title="La persona verá en su Panel que ya lo has visto">
                              <Check size={13} /> Visto
                            </Button>
                          )}
                        </>
                      ) : (
                        <>
                          <span className="min-w-0 flex-1 text-dim">{r.why}</span>
                          <AwayActions row={r} onChanged={(watched) => patch(r.id, { watched })} />
                        </>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </Card>
      )}
      {managing &&
        (() => {
          const link = links.find((l) => l.id === managing.id && l.role === "managed");
          return (
            link && (
              <ManageDialog
                title={managing.name}
                ip={managing.ip}
                link={link}
                onClose={() => {
                  setManaging(null);
                  void refresh();
                }}
                onUnlinked={() => {
                  setManaging(null);
                  void loadLinks();
                  void refresh();
                }}
              />
            )
          );
        })()}
    </div>
  );
}

// ---------- La ventana de la petición (cuando AdminOps no está a la vista) ----------

/**
 * La petición de enlace en su propia ventana, encima de lo que haya: sale cuando AdminOps está en la bandeja o quien
 * atiende es solo la barra. Un aviso de Windows se pierde en una esquina; un código que hay que comparar, no puede.
 */
export function LinkAsk() {
  const [pending, setPending] = useState<PendingPair | null>(null);
  const close = () => void getCurrentWindow().close().catch(() => {});
  useEffect(() => {
    let live = true;
    linkApi.status().then((s) => live && (s.pending ? setPending(s.pending) : close()), () => {});
    const a = listen<PendingPair>("link://pair", ({ payload }) => setPending(payload));
    const b = listen("link://pair-done", close);
    return () => {
      live = false;
      void a.then((off) => off(), () => {});
      void b.then((off) => off(), () => {});
    };
  }, []);
  const reply = (accept: boolean) => {
    if (pending) void linkApi.pairAnswer(pending.token, accept);
    close();
  };
  return (
    <div className="flex h-screen flex-col gap-3 bg-bg p-5 text-ink">
      <h1 className="flex items-center gap-2 text-base font-semibold">
        <Link2 size={16} className="text-neon" /> ¿Enlazar este equipo con tu técnico?
      </h1>
      {pending ? (
        <>
          <p className="text-sm text-dim">
            El equipo <span className="text-ink">{pending.name}</span> pide administrar este por la red: limpiarlo, instalarle programas, cambiarle ajustes, mandarte avisos y dejarte archivos en el Escritorio.
          </p>
          <Code code={pending.code} />
          <p className="text-sm text-dim">Acepta solo si en la pantalla de tu técnico sale este mismo código. Si no lo esperabas o el código es otro, pulsa «No».</p>
          <div className="mt-auto flex justify-end gap-2">
            <Button kind="ghost" onClick={() => reply(false)}>
              No
            </Button>
            <Button onClick={() => reply(true)}>
              <Check size={14} /> Aceptar
            </Button>
          </div>
        </>
      ) : (
        <div className="flex items-center gap-2 py-6 text-sm text-mute">
          <Loader2 size={14} className="animate-spin" /> Un momento…
        </div>
      )}
    </div>
  );
}
