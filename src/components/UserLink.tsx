// El enlace visto desde el equipo de la persona (Panel del modo usuario): pedir ayuda al técnico sin llamar, y
// ver qué ha hecho el técnico aquí por la red. Solo sale si este equipo está enlazado con el de un técnico.
import { listen } from "@tauri-apps/api/event";
import { Check, Hand, Loader2 } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { agoText, linkApi, whenText, type DoneEntry, type HelpState } from "../lib/pcLink";
import { useToast } from "./feedback";
import { Button, Card, inputClass } from "./ui";

/** Cuántas cosas del técnico se enseñan sin desplegar. */
const SHOWN = 4;

export function UserLink() {
  const toast = useToast();
  const [state, setState] = useState<HelpState | null>(null);
  const [done, setDone] = useState<DoneEntry[]>([]);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [all, setAll] = useState(false);
  const load = useCallback(() => {
    linkApi.helpState().then(setState, () => {});
    linkApi.doneLog().then(setDone, () => {});
  }, []);
  useEffect(() => {
    load();
    // «Visto» y lo que hace el técnico llegan desde fuera: se vuelve a mirar cada medio minuto.
    const t = window.setInterval(load, 30_000);
    const off = listen("link://changed", load);
    // El técnico acaba de hacer algo aquí: que salga ya en la lista.
    const done = listen("link://done", load);
    return () => {
      window.clearInterval(t);
      void off.then((f) => f(), () => {});
      void done.then((f) => f(), () => {});
    };
  }, [load]);

  if (!state?.linked && !done.length) return null;
  const ask = async () => {
    setBusy(true);
    try {
      setState(await linkApi.helpAsk(text.trim()));
      setText("");
      toast("ok", "Petición enviada: a tu técnico le sale un aviso en su AdminOps.");
    } catch (e) {
      toast("error", String(e));
    } finally {
      setBusy(false);
    }
  };
  const cancel = () => linkApi.helpCancel().then(setState, (e) => toast("error", String(e)));
  const list = all ? done : done.slice(0, SHOWN);

  return (
    <Card className="space-y-4 p-5">
      {state?.linked && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
            <h3 className="flex items-center gap-2 text-[15px] font-semibold tracking-tight">
              <Hand size={17} className="text-[#f59e0b]" /> Pedir ayuda a mi técnico
            </h3>
            <span className="text-xs text-mute">le llega por la red de la oficina, sin llamar</span>
          </div>
          {state.help ? (
            <div className="flex flex-wrap items-center gap-3 rounded-lg border border-line bg-panel px-3 py-2.5">
              <span className={`size-2 shrink-0 rounded-full ${state.seen ? "bg-ok" : "bg-warn"}`} />
              <div className="min-w-0 flex-1">
                <div className="text-sm text-ink">«{state.help.text}»</div>
                <div className={`text-xs ${state.seen ? "text-ok" : "text-mute"}`}>{state.seen ? "Tu técnico ya lo ha visto." : `Enviada ${agoText(state.help.when)}. A tu técnico le sale en un minuto si tiene AdminOps abierto.`}</div>
              </div>
              <Button size="sm" kind="ghost" onClick={() => void cancel()}>
                {state.seen ? "Ya está resuelto" : "Retirar la petición"}
              </Button>
            </div>
          ) : (
            <form
              className="flex flex-wrap items-end gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                if (text.trim() && !busy) void ask();
              }}
            >
              <label className="min-w-56 flex-1 text-xs text-mute">
                ¿Qué te pasa?
                <input value={text} onChange={(e) => setText(e.target.value.slice(0, 200))} placeholder="Por ejemplo: no me abre el correo" className={`${inputClass} mt-1 w-full`} />
              </label>
              <Button disabled={!text.trim() || busy}>
                {busy ? <Loader2 size={14} className="animate-spin" /> : <Hand size={14} />} Pedir ayuda
              </Button>
            </form>
          )}
        </div>
      )}

      {done.length > 0 && (
        <div className={`space-y-2 ${state?.linked ? "border-t border-line/60 pt-4" : ""}`}>
          <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
            <h3 className="text-[15px] font-semibold tracking-tight">Lo que hizo tu técnico</h3>
            <span className="text-xs text-mute">en este equipo, por la red</span>
          </div>
          <div className="space-y-1">
            {list.map((d, i) => (
              <div key={`${d.when}-${i}`} className="flex items-start gap-3 rounded-lg border border-line bg-panel px-3 py-2">
                {d.ok ? <Check size={14} className="mt-0.5 shrink-0 text-ok" /> : <span className="mt-1.5 size-2 shrink-0 rounded-full bg-warn" />}
                <div className="min-w-0 flex-1">
                  <div className="text-sm text-ink">{d.what}</div>
                  {d.detail && <div className="text-xs text-dim">{d.detail}</div>}
                </div>
                <span className="shrink-0 text-xs text-mute">{whenText(d.when)}</span>
              </div>
            ))}
          </div>
          {done.length > SHOWN && (
            <button type="button" className="text-xs text-neon hover:underline" onClick={() => setAll((v) => !v)}>
              {all ? "Ver menos" : `Ver todo (${done.length})`}
            </button>
          )}
        </div>
      )}
    </Card>
  );
}
