import { listen } from "@tauri-apps/api/event";
import { ArrowRight, CheckCircle2, ListChecks, Loader2, Square, XCircle } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { usePolling } from "../hooks/usePolling";
import { appApi } from "../lib/api";
import { markBusy } from "../lib/alive";
import { useToast } from "./feedback";
import type { PageId } from "./Sidebar";
import { humanDuration, pageOfTask, percentOf, remainingSeconds, type Sample } from "../lib/taskEta";
import { playSound } from "../lib/sounds";
import { tipAt } from "../lib/tips";
import { usePrefs } from "../lib/prefs";

interface Running {
  task: string;
  name: string;
  message: string;
  started: number;
  /** Porcentajes leídos de los mensajes, para calcular lo que falta. */
  samples: Sample[];
  /** Etapas ya terminadas (las últimas), con el mensaje con el que acabaron. */
  steps: string[];
}

/** El mensaje sin cifras ni porcentajes: dos mensajes con el mismo tronco son la misma etapa. */
const stem = (m: string) => m.replace(/\d+([.,]\d+)?\s?(%|[a-zA-Z]{1,3}\/s)?/g, "#").replace(/\s+/g, " ").trim();

interface Done {
  task: string;
  name: string;
  seconds: number;
  cancelled: boolean;
  at: number;
}

const human = humanDuration;

/**
 * Tareas largas en curso desde cualquier página (instalar, desinstalar,
 * actualizar, diagnosticar…): qué hacen, cuánto llevan y cancelarlas.
 */
export function TasksIndicator({ onNavigate }: { onNavigate?: (page: PageId, section: string | null) => void }) {
  const toast = useToast();
  const [running, setRunning] = useState<Record<string, Running>>({});
  const [done, setDone] = useState<Done[]>([]);
  const [open, setOpen] = useState(false);
  const [, tick] = useState(0);
  const ref = useRef<HTMLDivElement>(null);
  const tips = usePrefs().tips;
  // Cada vez que se abre, el primer consejo es otro.
  const tipStart = useRef(Math.floor(Math.random() * 100));

  useEffect(() => {
    const offs = [
      listen<{ task: string; name: string }>("task-started", ({ payload }) =>
        setRunning((r) => ({ ...r, [payload.task]: { task: payload.task, name: payload.name, message: r[payload.task]?.message ?? "", started: r[payload.task]?.started ?? Date.now(), samples: r[payload.task]?.samples ?? [], steps: r[payload.task]?.steps ?? [] } })),
      ),
      listen<{ task: string; message: string }>("task-progress", ({ payload }) =>
        setRunning((r) => {
          const cur = r[payload.task];
          if (!cur) return r;
          const pct = percentOf(payload.message);
          const samples = pct === null ? cur.samples : [...cur.samples.filter((x) => x.pct <= pct), { at: Date.now(), pct }].slice(-60);
          // Cuando el mensaje cambia de etapa, la anterior queda hecha.
          const steps = cur.message && stem(cur.message) !== stem(payload.message) ? [...cur.steps, cur.message].slice(-3) : cur.steps;
          return { ...r, [payload.task]: { ...cur, message: payload.message, samples, steps } };
        }),
      ),
      listen<{ task: string; name: string; seconds: number; cancelled: boolean }>("task-finished", ({ payload }) => {
        setRunning((r) => {
          const n = { ...r };
          delete n[payload.task];
          return n;
        });
        // Las muy cortas (buscar en la red, leer algo) no hace falta recordarlas.
        if (payload.seconds >= 3) setDone((d) => [{ ...payload, at: Date.now() }, ...d].slice(0, 6));
        // Un «tic» si estabas en otra ventana (con los sonidos encendidos).
        if (payload.seconds >= 10 && !document.hasFocus()) void playSound(payload.cancelled ? "error" : "done");
      }),
    ];
    return () => offs.forEach((o) => o.then((f) => f()));
  }, []);

  const list = Object.values(running).sort((a, b) => a.started - b.started);

  // Actualiza el registro de páginas ocupadas para que alive.ts no las expulse.
  const previousRunning = useRef<Set<string>>(new Set());
  useEffect(() => {
    const current = new Set(Object.keys(running));
    const prev = previousRunning.current;
    current.forEach((task) => {
      if (!prev.has(task)) {
        const where = pageOfTask(task);
        if (where) markBusy(where[0], true);
      }
    });
    prev.forEach((task) => {
      if (!current.has(task)) {
        const where = pageOfTask(task);
        if (where) markBusy(where[0], false);
      }
    });
    previousRunning.current = current;
  }, [running]);

  // Reloj mientras hay tareas y el panel está abierto.
  usePolling(() => tick((n) => n + 1), 1000, { enabled: open && list.length > 0 });

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);

  if (!list.length && !done.length) return null;

  return (
    <div ref={ref} className="relative">
      <button
        onClick={() => setOpen(!open)}
        className={`flex items-center gap-1.5 rounded-md px-2 py-1 text-xs transition-colors ${list.length ? "bg-neon/10 text-neon" : "text-mute hover:bg-panel-2 hover:text-ink"}`}
        title="Tareas en segundo plano"
      >
        {list.length ? <Loader2 size={13} className="animate-spin" /> : <ListChecks size={13} />}
        {list.length ? `${list.length}` : null}
        {list.length ? <span className="group-data-[narrow=true]/top:hidden">{list.length === 1 ? "tarea" : "tareas"}</span> : <span className="group-data-[narrow=true]/top:hidden">Tareas</span>}
      </button>
      {open && (
        <div className="absolute top-full right-0 z-40 mt-2 w-96 rounded-xl border border-line-2 bg-panel p-3 shadow-elev-3">
          {list.length > 0 && (
            <>
              <p className="mb-1.5 text-[11px] font-medium tracking-wide text-mute uppercase">En curso</p>
              <ul className="mb-3 space-y-2">
                {list.map((t) => {
                  const pct = t.samples.length ? t.samples[t.samples.length - 1].pct : null;
                  const left = remainingSeconds(t.samples);
                  const elapsed = Math.floor((Date.now() - t.started) / 1000);
                  return (
                    <li key={t.task} className="flex items-start gap-2.5">
                      <Loader2 size={14} className="mt-0.5 shrink-0 animate-spin text-neon" />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm text-ink">{t.name}</span>
                        {t.steps.map((s) => (
                          <span key={s} className="flex items-center gap-1.5 truncate text-xs text-mute">
                            <svg width="11" height="11" viewBox="0 0 16 16" aria-hidden className="shrink-0 text-ok">
                              <path className="step-check" d="M3 8.5l3.2 3L13 4.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                            </svg>
                            <span className="truncate">{s}</span>
                          </span>
                        ))}
                        <span className="flex items-center gap-1.5 truncate text-xs text-dim">
                          {t.steps.length > 0 && <span className="step-now size-[7px] shrink-0 rounded-full bg-neon" />}
                          <span className="truncate">{t.message || "Trabajando…"}</span>
                        </span>
                        <span className="mt-1 block h-1 overflow-hidden rounded-full bg-line">
                          {/* Con porcentaje, lo que llevas; sin él, una trama que se mueve: sigue trabajando. */}
                          <span className="bar-stripes block h-full rounded-full bg-neon transition-[width] duration-500" style={{ width: pct !== null ? `${pct}%` : "40%" }} />
                        </span>
                        <span className="mt-0.5 flex justify-between font-mono text-[11px] text-mute">
                          <span>
                            {human(elapsed)}
                            {pct !== null && ` · ${Math.round(pct)} %`}
                          </span>
                          {pct !== null && <span title="Con la velocidad real de los últimos dos minutos">{left !== null ? `quedan ~${human(left)}` : "calculando…"}</span>}
                        </span>
                      </span>
                      <button onClick={() => appApi.cancelTask(t.task).catch((e) => toast("error", String(e)))} className="shrink-0 rounded p-1 text-mute hover:text-bad" title="Parar" aria-label={`Parar ${t.name}`}>
                        <Square size={12} />
                      </button>
                    </li>
                  );
                })}
              </ul>
            </>
          )}
          {done.length > 0 && (
            <>
              <p className="mb-1.5 text-[11px] font-medium tracking-wide text-mute uppercase">Terminadas</p>
              <ul className="space-y-1">
                {done.map((d) => {
                  const where = pageOfTask(d.task);
                  return (
                    <li key={`${d.task}-${d.at}`} className="flex items-center gap-2 text-xs">
                      {d.cancelled ? <XCircle size={12} className="shrink-0 text-warn" /> : <CheckCircle2 size={12} className="shrink-0 text-ok" />}
                      <span className="min-w-0 flex-1 truncate text-dim">{d.name}</span>
                      <span className="shrink-0 font-mono text-[11px] text-mute">{d.cancelled ? "cancelada" : human(d.seconds)}</span>
                      {where && onNavigate && (
                        <button
                          onClick={() => {
                            setOpen(false);
                            onNavigate(where[0], where[1]);
                          }}
                          className="flex shrink-0 items-center gap-0.5 rounded px-1 text-neon hover:bg-neon/10"
                          title="Ir a la pantalla donde se ve el resultado"
                        >
                          Ver <ArrowRight size={11} />
                        </button>
                      )}
                    </li>
                  );
                })}
              </ul>
            </>
          )}
          <p className="mt-2 border-t border-line pt-2 text-[11px] text-mute">
            {tips && list.length > 0 && Date.now() - list[0].started > 5000 ? (
              <span key={tipAt(Math.floor((Date.now() - list[0].started) / 1000), tipStart.current)} className="tip-in block">
                <b className="font-medium text-dim">Sabías que… </b>
                {tipAt(Math.floor((Date.now() - list[0].started) / 1000), tipStart.current)}
              </span>
            ) : (
              "Puedes seguir trabajando en otras páginas mientras terminan."
            )}
          </p>
        </div>
      )}
    </div>
  );
}
