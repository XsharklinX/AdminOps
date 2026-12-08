// Las piezas del Panel del técnico: arreglar desde la fila del aviso, las herramientas con icono, los equipos de la
// oficina, qué cambió desde la última visita, quién causa cada medidor y la actividad reciente con «Deshacer» y «Repetir».
import { listen } from "@tauri-apps/api/event";
import { Check, ChevronRight, Loader2, TriangleAlert, type LucideIcon } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { diagApi, insightApi, logQuietly, toolsApi, tweaksApi, whatChangedApi, type BootEvent, type ChangeView, type Finding, type FindingAction, type JournalEntry, type Risk } from "../lib/api";
import { readCached } from "../lib/cachedRead";
import { ago } from "../lib/format";
import { activityRows, officeRows, visibleTechTools, toggleTechTool, TECH_TOOLS, type Culprit, type TechTool } from "../lib/panelTech";
import { linkApi, type BoardRow, type Tone } from "../lib/pcLink";
import { changesFrom, readVisits, rollVisit, sinceRows, visitAgo, type Visits } from "../lib/sinceVisit";
import { isoDay } from "../lib/whatChanged";
import { solutionForFinding } from "../lib/solutionsCatalog";
import { ViewCommand } from "./ActionCommand";
import { useConfirm, useToast } from "./feedback";
import type { PageId } from "./Sidebar";
import { Button, Card } from "./ui";

type Go = (page: PageId, focus?: string | null) => void;

// ---------- Los avisos del «Estado del equipo», con su arreglo en la fila ----------

type Run = { st: "ok" | "error"; msg: string };

/**
 * Lo más grave del diagnóstico, cada aviso con su prueba y con lo que se puede hacer ahí mismo: el arreglo del
 * catálogo (con confirmación si no es de los seguros), la herramienta de Windows o la pantalla donde se arregla.
 * Lo que no tiene salida directa lleva al diagnóstico.
 */
export function PanelFindings({ worst, more, reviewing, onNavigate, onFixed }: { worst: Finding[]; more: number; reviewing: boolean; onNavigate: Go; onFixed: () => void }) {
  const toast = useToast();
  const { confirm, dialog } = useConfirm();
  const [runs, setRuns] = useState<Record<string, Run>>({});

  const fix = async (f: Finding, a: Extract<FindingAction, { kind: "fix" }>) => {
    const key = f.key || f.title;
    if (!a.safe) {
      const ok = await confirm({ title: `¿${a.label}?`, body: <p>{f.title}. Queda en el Historial, desde donde se puede deshacer si tiene vuelta atrás.</p>, confirmLabel: a.label });
      if (!ok) return;
    }
    try {
      const msg = await tweaksApi.fixFinding(a.id);
      setRuns((r) => ({ ...r, [key]: { st: "ok", msg: msg || "Hecho" } }));
      onFixed();
    } catch (e) {
      setRuns((r) => ({ ...r, [key]: { st: "error", msg: String(e) } }));
      toast("error", `${a.label}: ${e}`);
    }
  };

  const right = (f: Finding): ReactNode => {
    const run = runs[f.key || f.title];
    if (run?.st === "ok")
      return (
        <span className="flex max-w-[45%] shrink-0 items-center gap-1 truncate text-xs text-ok" role="status">
          <Check size={13} className="shrink-0" /> <span className="truncate">{run.msg}</span>
        </span>
      );
    const a = f.actions[0];
    if (a?.kind === "fix")
      return (
        <Button size="sm" kind={a.safe ? "primary" : "secondary"} disabled={reviewing} onClick={() => fix(f, a)} title={a.safe ? "Arreglo seguro del catálogo: se hace ahora y queda en el Historial." : "Pide confirmación antes de hacerlo."}>
          {a.label}
        </Button>
      );
    if (a?.kind === "tool")
      return (
        <Button size="sm" kind="secondary" onClick={() => diagApi.openTool(a.tool)}>
          {a.label}
        </Button>
      );
    if (a?.kind === "page")
      return (
        <Button size="sm" kind="secondary" onClick={() => onNavigate(a.page as PageId, a.focus)}>
          {a.label}
        </Button>
      );
    const sol = solutionForFinding(f);
    return (
      <button type="button" onClick={() => (sol ? onNavigate("knowledge", `solution:${sol}`) : onNavigate("diagnostics"))} className="flex shrink-0 items-center gap-0.5 text-xs text-dim hover:text-ink">
        {sol ? "Cómo se arregla" : "Qué hacer"} <ChevronRight size={13} />
      </button>
    );
  };

  return (
    <ul className="border-t border-line">
      {worst.map((f) => {
        const proof = f.proof?.[0];
        return (
          <li key={f.key || f.title} className="flex items-center gap-3 border-b border-line/60 px-5 py-2 last:border-b-0 hover:bg-panel-2">
            <button type="button" onClick={() => onNavigate("diagnostics")} className="flex min-w-0 flex-1 items-center gap-3 text-left" title="Verlo en el diagnóstico">
              <TriangleAlert size={14} className={`shrink-0 ${f.severity === "bad" ? "text-bad" : "text-warn"}`} aria-label={f.severity === "bad" ? "Problema" : "Aviso"} />
              <span className="w-24 shrink-0 truncate text-xs text-mute">{f.area}</span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm text-ink">{f.title}</span>
                {proof && <span className="block truncate text-xs text-mute">{[proof.what, proof.when].filter(Boolean).join(" · ")}</span>}
              </span>
            </button>
            {right(f)}
          </li>
        );
      })}
      {more > 0 && (
        <li>
          <button type="button" onClick={() => onNavigate("diagnostics")} className="w-full px-5 py-2 text-left text-xs text-dim hover:bg-panel-2 hover:text-ink">
            Y {more} más en el diagnóstico
          </button>
        </li>
      )}
      {dialog}
    </ul>
  );
}

// ---------- Las herramientas, con icono y nombre ----------

export interface TechToolDef {
  key: TechTool;
  label: string;
  icon: LucideIcon;
  run: () => void;
  /** La acción del registro, para «Ver el comando». */
  command?: string;
}

/**
 * Las herramientas del Panel en una rejilla de botones, como en el Panel del usuario. «Elegir cuáles» deja marcar
 * las que salen (y ver el comando de cada una); la elección se guarda con las preferencias del técnico.
 */
export function ToolTiles({ tools, busy, saved, onSave, right, children }: { tools: TechToolDef[]; busy: string | null; saved: string[] | null | undefined; onSave: (next: string[] | null) => void; right?: ReactNode; children?: ReactNode }) {
  const [editing, setEditing] = useState(false);
  const byKey = useMemo(() => new Map(tools.map((t) => [t.key, t])), [tools]);
  const shown = visibleTechTools(saved).flatMap((k) => (byKey.has(k) ? [byKey.get(k)!] : []));
  return (
    <Card
      title="Herramientas"
      className="min-w-0"
      right={
        <span className="flex items-center gap-3">
          <button onClick={() => setEditing((e) => !e)} className="shrink-0 text-xs whitespace-nowrap text-neon hover:underline" aria-expanded={editing}>
            {editing ? "Listo" : "Elegir cuáles"}
          </button>
          {right}
        </span>
      }
    >
      {editing ? (
        <div className="flex flex-col py-1">
          {TECH_TOOLS.flatMap((k) => (byKey.has(k) ? [byKey.get(k)!] : [])).map((t) => {
            const on = shown.includes(t);
            return (
              <div key={t.key} className="-mx-2 flex h-9 items-center rounded-lg px-2 hover:bg-panel-2">
                <label className="flex h-9 min-w-0 flex-1 cursor-pointer items-center gap-3 text-[13px] text-ink">
                  <input type="checkbox" checked={on} onChange={() => onSave(toggleTechTool(saved, t.key))} className="size-4 accent-(--color-neon)" />
                  <t.icon size={16} strokeWidth={1.6} className="shrink-0 text-mute" />
                  <span className="truncate">{t.label}</span>
                </label>
                {t.command && <ViewCommand id={t.command} />}
              </div>
            );
          })}
        </div>
      ) : shown.length === 0 ? (
        <p className="py-3 text-sm text-mute">No hay ninguna herramienta elegida. Pulsa «Elegir cuáles».</p>
      ) : (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(6.25rem,1fr))] gap-2 py-1">
          {shown.map((t) => (
            <button
              key={t.key}
              type="button"
              onClick={t.run}
              disabled={busy !== null}
              className="flex min-h-[4.5rem] flex-col items-center justify-center gap-1.5 rounded-lg border border-line bg-panel-2 px-1.5 py-2.5 text-center text-xs leading-tight text-ink transition-colors hover:border-neon/50 disabled:opacity-50"
            >
              {busy === t.key ? <Loader2 size={20} className="animate-spin text-neon" /> : <t.icon size={20} strokeWidth={1.6} className="text-neon" />}
              {t.label}
            </button>
          ))}
        </div>
      )}
      {children}
    </Card>
  );
}

// ---------- Quién causa cada medidor ----------

/** Cierra un programa del usuario, avisando antes de que lo que tenga a medias se pierde. */
export function useCloseProgram() {
  const toast = useToast();
  const { confirm, dialog } = useConfirm();
  const [closing, setClosing] = useState<number | null>(null);
  const close = useCallback(
    async (pid: number, name: string) => {
      const ok = await confirm({
        title: `¿Cerrar ${name}?`,
        body: <p>Se cierra a la fuerza, sin preguntar si hay algo sin guardar. Lo que estuviera a medias en ese programa se pierde.</p>,
        confirmLabel: "Cerrar el programa",
        danger: true,
      });
      if (!ok) return;
      setClosing(pid);
      try {
        await toolsApi.killProcess(pid, name, false);
        toast("ok", `${name} cerrado.`);
      } catch (e) {
        toast("error", String(e));
        logQuietly("Panel")(e);
      } finally {
        setClosing(null);
      }
    },
    [confirm, toast],
  );
  return { close, closing, dialog };
}

/** La línea de debajo de un medidor: el responsable y, si lo hay, su botón. */
export function Who({ c, closing, onClose, onNavigate }: { c: Culprit; closing: number | null; onClose: (pid: number, name: string) => void; onNavigate: Go }) {
  const act = "shrink-0 text-xs text-neon hover:underline disabled:opacity-40";
  return (
    <div className="flex items-center justify-between gap-2 border-t border-line/60 pt-2 text-xs">
      <span className={`truncate ${c.close || c.go ? "text-ink" : "text-mute"}`}>{c.text}</span>
      {c.close && (
        <button type="button" className={act} disabled={closing !== null} onClick={() => onClose(c.close!.pid, c.close!.name)}>
          Cerrar
        </button>
      )}
      {c.go && (
        <button type="button" className={act} onClick={() => onNavigate(c.go!.page)}>
          {c.go.label}
        </button>
      )}
    </div>
  );
}

// ---------- Los equipos de la oficina ----------

const TONE_DOT: Record<Tone, string> = { bad: "bg-bad", warn: "bg-warn", ok: "bg-ok", mute: "bg-mute" };

/**
 * Los equipos enlazados que piden atención: quién pidió ayuda, cuál tiene un problema y cuál no responde. Los que
 * van bien solo se cuentan. Sin equipos enlazados, la tarjeta no sale. Es un resumen de Remoto › Enlazados.
 */
export function OfficePcs({ onNavigate }: { onNavigate: Go }) {
  const toast = useToast();
  const [rows, setRows] = useState<BoardRow[] | null>(null);
  useEffect(() => {
    let alive = true;
    const load = () => linkApi.board(false).then((r) => alive && setRows(r), () => alive && setRows([]));
    void load();
    const t = window.setInterval(load, 60_000);
    const off = listen("link://changed", load);
    return () => {
      alive = false;
      window.clearInterval(t);
      void off.then((f) => f(), () => {});
    };
  }, []);
  if (!rows?.length) return null;
  const { attention, fine } = officeRows(rows);
  const open = () => onNavigate("stations", "linked");
  return (
    <Card
      title="Equipos de la oficina"
      className="min-w-0"
      right={
        <button onClick={open} className="shrink-0 text-xs whitespace-nowrap text-neon hover:underline">
          Enlazados
        </button>
      }
    >
      {attention.slice(0, 4).map((a) => (
        <div key={a.row.id} className="flex items-center gap-3 border-b border-line py-2 text-[13px] last:border-0">
          <span className={`size-2 shrink-0 rounded-full ${TONE_DOT[a.tone]}`} aria-hidden />
          <span className="w-36 shrink-0 truncate font-medium text-ink">{a.row.name}</span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-ink">{a.help ? `«${a.help}»` : a.text}</span>
            {a.help && <span className="block truncate text-xs text-mute">{a.text}</span>}
          </span>
          {a.wake ? (
            <Button
              size="sm"
              kind="secondary"
              onClick={() => linkApi.wake(a.row.id).then(() => toast("ok", `Señal de encendido enviada a ${a.row.name}. Tarda alrededor de un minuto en responder.`), (e) => toast("error", String(e)))}
            >
              Encender
            </Button>
          ) : (
            <Button size="sm" kind={a.help ? "primary" : "secondary"} onClick={open}>
              {a.help ? "Abrir" : "Ver"}
            </Button>
          )}
        </div>
      ))}
      {attention.length > 4 && (
        <button onClick={open} className="w-full pt-2 text-left text-xs text-dim hover:text-ink">
          Y {attention.length - 4} más en Enlazados
        </button>
      )}
      {fine > 0 && (
        <p className="flex items-center gap-3 pt-2 text-xs text-mute">
          <span className="size-2 shrink-0 rounded-full bg-ok" aria-hidden />
          {attention.length ? `${fine} ${fine === 1 ? "equipo más" : "equipos más"}, sin nada que atender` : fine === 1 ? "El equipo enlazado está bien" : `Los ${fine} equipos enlazados están bien`}
        </p>
      )}
    </Card>
  );
}

// ---------- La actividad reciente ----------

/** Lo último que se hizo en este equipo, con lo que consiguió y con «Deshacer» o «Repetir» en la misma fila. */
export function RecentActivity({ journal, onNavigate, onChanged }: { journal: JournalEntry[]; onNavigate: Go; onChanged: () => void }) {
  const toast = useToast();
  const [catalog, setCatalog] = useState<Record<string, { closes: string | null; reboot: boolean; risk: Risk }>>({});
  useEffect(() => {
    tweaksApi.index().then(
      (list) => setCatalog(Object.fromEntries(list.map((t) => [t.id, { closes: t.closes, reboot: t.reboot, risk: t.risk }]))),
      () => {},
    );
  }, []);
  const rows = useMemo(() => activityRows(journal, catalog), [journal, catalog]);
  const undo = (e: JournalEntry) =>
    tweaksApi.revertEntry(e.id).then(
      (r) => {
        toast("ok", `Deshecho: ${e.title}${r.message ? ` · ${r.message}` : ""}`);
        onChanged();
      },
      (err) => toast("error", `No se pudo deshacer: ${err}`),
    );
  const repeat = (e: JournalEntry) =>
    tweaksApi.run(e.tweakId!).then(
      (r) => {
        toast("ok", `${e.title}: ${r.message || "hecho."}`);
        onChanged();
      },
      (err) => toast("error", `${e.title}: ${err}`),
    );
  return (
    <Card
      title="Actividad reciente"
      className="min-w-0"
      right={
        <button onClick={() => onNavigate("history")} className="shrink-0 text-xs whitespace-nowrap text-neon hover:underline">
          Historial
        </button>
      }
    >
      {rows.length === 0 ? (
        <p className="py-4 text-sm text-mute">Todavía no se ha cambiado nada en este equipo.</p>
      ) : (
        rows.map(({ entry: j, result, canUndo, canRepeat }) => (
          <div key={j.id} className="flex items-center gap-3 border-b border-line py-2 last:border-0">
            <span className={`size-2 shrink-0 rounded-full ${j.ok ? (j.reverted ? "bg-mute" : "bg-ok") : "bg-bad"}`} aria-label={j.ok ? (j.reverted ? "Deshecho" : "Bien") : "Falló"} />
            <div className="min-w-0 flex-1">
              <div className="truncate text-[13px]">{j.title}</div>
              <div className="truncate text-xs text-mute">
                {ago(j.timestamp)}
                {j.reverted ? " · deshecho" : result ? ` · ${result}` : ""}
              </div>
            </div>
            {canUndo && (
              <Button size="sm" kind="secondary" onClick={() => undo(j)}>
                Deshacer
              </Button>
            )}
            {canRepeat && (
              <Button size="sm" kind="secondary" onClick={() => repeat(j)}>
                Repetir
              </Button>
            )}
          </div>
        ))
      )}
    </Card>
  );
}

// ---------- Desde tu última visita ----------

/**
 * Lo que ha cambiado en este equipo desde la última vez que se abrió el Panel aquí: cierres inesperados, espacio
 * perdido, programas, actualizaciones, drivers y lo que arranca solo. La visita se apunta por equipo (en portable el
 * mismo AdminOps pasa por muchos). La primera vez, y cuando no ha cambiado nada, la tarjeta no sale.
 */
export function SinceVisit({ host, free, onNavigate }: { host: string | null; free: number | null; onNavigate: Go }) {
  const [visits, setVisits] = useState<Visits | null>(null);
  const [changes, setChanges] = useState<ChangeView[]>([]);
  const [events, setEvents] = useState<BootEvent[] | null>(null);
  // El espacio libre cambia cada pocos segundos: la visita se apunta una vez, con el que haya en ese momento.
  const freeNow = useRef(free);
  useEffect(() => {
    freeNow.current = free;
  }, [free]);

  useEffect(() => {
    if (!host) return;
    const key = `adminops.visit.${host.toLowerCase()}`;
    let stored: Visits | null = null;
    try {
      stored = readVisits(localStorage.getItem(key));
    } catch {
      // Sin almacenamiento no hay visita anterior que comparar.
    }
    const next = rollVisit(stored, new Date(), freeNow.current);
    try {
      if (next !== stored) localStorage.setItem(key, JSON.stringify(next));
    } catch {
      // Si no se puede guardar, la próxima vez será «la primera».
    }
    setVisits(next);
  }, [host]);

  const prev = visits?.prev ?? null;
  useEffect(() => {
    if (!prev) return;
    let alive = true;
    let timer = 0;
    const read = () => whatChangedApi.since(changesFrom(prev)).then((c) => alive && setChanges(c), logQuietly("Desde tu última visita: cambios"));
    void read();
    // Si hoy aún no se ha hecho la foto del equipo, se hace enseguida (sin estorbar al arranque) y se vuelve a leer.
    whatChangedApi.info().then((i) => {
      if (!alive || i.lastDay === isoDay(new Date())) return;
      timer = window.setTimeout(() => whatChangedApi.snapshot().then(() => alive && read(), logQuietly("Desde tu última visita: foto")), 8000);
    }, logQuietly("Desde tu última visita: foto"));
    readCached("boots", insightApi.bootHistory, (l) => alive && setEvents(l.events)).catch(logQuietly("Desde tu última visita: arranques"));
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [prev]);

  const rows = useMemo(() => (prev ? sinceRows({ prev, changes, events, free }) : []), [prev, changes, events, free]);
  if (!prev || !rows.length) return null;
  return (
    <Card
      title={`Desde tu última visita · ${visitAgo(prev, new Date())}`}
      className="min-w-0"
      right={
        <button onClick={() => onNavigate("machine", "changed")} className="shrink-0 text-xs whitespace-nowrap text-neon hover:underline">
          Qué cambió
        </button>
      }
    >
      {rows.map((r) => (
        <div key={r.id} className="flex items-center gap-3 border-b border-line py-2 text-[13px] last:border-0">
          <span className={`size-2 shrink-0 rounded-full ${r.tone === "warn" ? "bg-warn" : "bg-mute"}`} aria-hidden />
          <span className="w-24 shrink-0 text-mute">{r.area}</span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-ink">{r.text}</span>
            {r.detail && <span className="block truncate text-xs text-mute">{r.detail}</span>}
          </span>
          <Button size="sm" kind="secondary" onClick={() => onNavigate(r.go.page, r.go.focus ?? null)}>
            {r.go.label}
          </Button>
        </div>
      ))}
    </Card>
  );
}
