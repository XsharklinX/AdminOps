import { CheckCircle2, Clock, Loader2, Undo2, XCircle } from "lucide-react";
import { useMemo, useRef, useState } from "react";
import { tweaksApi, type JournalEntry } from "../lib/api";
import { timeOfDay as time } from "../lib/format";
import { planUndo, sinceTime, todayStart } from "../lib/undoSince";
import { useToast } from "./feedback";
import { Button, Notice } from "./ui";

type RowState = { s: "doing" } | { s: "done"; msg: string } | { s: "error"; msg: string };

/**
 * «Deshacer lo de hoy» (o desde una hora): enseña la lista, la deshace en orden inverso (lo último primero, como una
 * desinstalación) y dice lo que no se puede deshacer. La lista se fija al empezar: lo que se va deshaciendo no la mueve.
 */
export function UndoSince({ entries, onChanged }: { entries: JournalEntry[]; onChanged: () => void }) {
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [from, setFrom] = useState("");
  const [rows, setRows] = useState<Record<number, RowState>>({});
  const [running, setRunning] = useState(false);
  const [fixed, setFixed] = useState<JournalEntry[] | null>(null);
  const stop = useRef(false);

  const since = from ? sinceTime(from) : todayStart();
  // Una hora que aún no ha llegado no se cuenta como «todo el día»: no hay nada que deshacer hasta que se corrija.
  const future = !!from && since === null;
  const plan = useMemo(() => (future ? { undo: [], cannot: [] } : planUndo(entries, since ?? todayStart())), [entries, since, future]);
  const today = useMemo(() => planUndo(entries, todayStart()), [entries]);
  const list = fixed ?? plan.undo;
  const finished = fixed !== null && !running;

  if (!open && today.undo.length === 0) return null;

  const run = async () => {
    const todo = plan.undo;
    setFixed(todo);
    setRows({});
    setRunning(true);
    stop.current = false;
    let ok = 0;
    let bad = 0;
    for (const e of todo) {
      if (stop.current) break;
      setRows((r) => ({ ...r, [e.id]: { s: "doing" } }));
      try {
        const r = await tweaksApi.revertEntry(e.id);
        ok++;
        setRows((x) => ({ ...x, [e.id]: { s: "done", msg: r.message } }));
      } catch (err) {
        bad++;
        setRows((x) => ({ ...x, [e.id]: { s: "error", msg: String(err) } }));
      }
    }
    setRunning(false);
    onChanged();
    const left = todo.length - ok - bad;
    toast(bad ? "error" : "ok", `${ok === 1 ? "1 cambio deshecho" : `${ok} cambios deshechos`}${bad ? `, ${bad} con error` : ""}${left ? `; ${left} sin tocar (parado)` : ""}.`);
  };

  const close = () => {
    setOpen(false);
    setFixed(null);
    setRows({});
    setFrom("");
  };

  if (!open) {
    return (
      <div className="mb-3 flex flex-wrap items-center gap-2 rounded-lg border border-line bg-void/40 px-3 py-2 text-xs text-dim">
        <Undo2 size={13} className="shrink-0 text-mute" />
        <span className="min-w-0 flex-1">Hoy: {today.undo.length === 1 ? "1 cambio se puede deshacer" : `${today.undo.length} cambios se pueden deshacer`}.</span>
        <Button size="sm" kind="secondary" onClick={() => setOpen(true)}>
          Deshacer lo de hoy
        </Button>
      </div>
    );
  }

  return (
    <section className="mb-3 rounded-lg border border-neon/40 bg-panel-2/40 p-3" aria-label="Deshacer lo de hoy">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="flex-1 text-sm font-medium text-ink">
          {from ? `Deshacer desde las ${from}` : "Deshacer lo de hoy"}
          <span className="ml-2 text-xs font-normal text-mute">
            {list.length === 1 ? "1 cambio" : `${list.length} cambios`}, en orden inverso
          </span>
        </h3>
        {!fixed && (
          <label className="flex items-center gap-1.5 text-xs text-dim">
            <Clock size={12} /> Desde
            <input
              type="time"
              value={from}
              onChange={(e) => setFrom(e.target.value)}
              className="h-7 rounded-md border border-line bg-void/60 px-1.5 text-xs text-ink outline-none focus:border-neon/50"
              aria-label="Deshacer desde esta hora de hoy"
            />
            {from && (
              <button type="button" onClick={() => setFrom("")} className="text-mute hover:text-ink">
                Todo el día
              </button>
            )}
          </label>
        )}
      </div>
      {future && <p className="mt-1 text-xs text-warn">Esa hora aún no ha llegado: elige una hora anterior o «Todo el día».</p>}

      {list.length === 0 ? (
        !future && <p className="mt-2 text-xs text-dim">No hay nada que deshacer en ese tiempo.</p>
      ) : (
        <ol className="mt-2 space-y-0.5">
          {list.map((e) => {
            const r = rows[e.id];
            return (
              <li key={e.id} className="flex items-center gap-2 rounded-md px-2 py-1 text-xs hover:bg-panel-2">
                <span className="w-10 shrink-0 font-mono text-[11px] text-mute">{time(e.timestamp)}</span>
                <span className="min-w-0 flex-1 truncate text-ink" title={e.title}>
                  {e.title}
                </span>
                {r?.s === "doing" && (
                  <span className="flex shrink-0 items-center gap-1 text-dim">
                    <Loader2 size={12} className="animate-spin" /> Deshaciendo…
                  </span>
                )}
                {r?.s === "done" && (
                  <span className="flex shrink-0 items-center gap-1 text-ok" title={r.msg}>
                    <CheckCircle2 size={12} /> Deshecho
                  </span>
                )}
                {r?.s === "error" && (
                  <span className="flex min-w-0 shrink items-center gap-1 text-bad" title={r.msg}>
                    <XCircle size={12} className="shrink-0" /> <span className="truncate">{r.msg}</span>
                  </span>
                )}
                {!r && fixed && <span className="shrink-0 text-mute">{running ? "En espera" : "Sin tocar"}</span>}
              </li>
            );
          })}
        </ol>
      )}

      {(fixed ? [] : plan.cannot).length > 0 && (
        <Notice tone="warn" className="mt-2">
          No se puede deshacer: {plan.cannot.map((e) => `${e.title} (${time(e.timestamp)})`).join(", ")}.
        </Notice>
      )}

      <div className="mt-3 flex flex-wrap items-center gap-2">
        {!fixed && (
          <Button size="sm" onClick={() => void run()} disabled={list.length === 0 || future}>
            <Undo2 size={13} /> {list.length === 1 ? "Deshacer 1 cambio" : `Deshacer ${list.length} cambios`}
          </Button>
        )}
        {running && (
          <Button size="sm" kind="secondary" onClick={() => (stop.current = true)}>
            Parar después de este
          </Button>
        )}
        {!running && (
          <Button size="sm" kind="ghost" onClick={close}>
            {finished ? "Cerrar" : "Cancelar"}
          </Button>
        )}
        {!fixed && <span className="text-[11px] text-mute">Lo último se deshace primero. Si uno falla, se sigue con los demás.</span>}
      </div>
    </section>
  );
}
