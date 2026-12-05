// «Las hojas salen cortadas, a doble cara o en color sin querer»: en cada impresora, el papel (Carta, Oficio, A4), una o
// dos caras y color o blanco y negro, fijos para el usuario de la sesión o para todos (modo técnico).
import { ArrowRight, Loader2, RefreshCw, SlidersHorizontal } from "lucide-react";
import { useState } from "react";
import { useToast } from "../feedback";
import { Button, Notice } from "../ui";
import { COLORS, DUPLEXES, PAPERS, prefLabel, printPrefsApi, type PrintPref } from "../../lib/api";

const selectClass = "rounded-md border border-line bg-void/60 px-2 py-1.5 text-xs text-ink outline-none focus:border-neon/50 disabled:opacity-50";

type Choice = { paper: string; duplex: string; color: string };

/** Lo que cambia respecto a lo que tiene («A4 → Carta»), para cada preferencia. */
export function changes(p: PrintPref, c: Choice): { label: string; from: string; to: string }[] {
  const out: { label: string; from: string; to: string }[] = [];
  if (c.paper && c.paper !== p.paper) out.push({ label: "Papel", from: prefLabel(PAPERS, p.paper), to: prefLabel(PAPERS, c.paper) });
  if (c.duplex && c.duplex !== p.duplex) out.push({ label: "Caras", from: prefLabel(DUPLEXES, p.duplex), to: prefLabel(DUPLEXES, c.duplex) });
  if (c.color && c.color !== p.color) out.push({ label: "Color", from: prefLabel(COLORS, p.color), to: prefLabel(COLORS, c.color) });
  return out;
}

export function PrintPrefs({ isAdmin }: { isAdmin: boolean }) {
  const [list, setList] = useState<PrintPref[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = async () => {
    setBusy(true);
    setError(null);
    try {
      setList(await printPrefsApi.list());
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="mt-4 rounded-2xl border border-line/70 bg-panel shadow-elev-1">
      <div className="flex flex-wrap items-center gap-3 px-4 py-3">
        <SlidersHorizontal size={16} className="text-neon" />
        <div className="min-w-0 flex-1">
          <h2 className="text-sm font-medium text-ink">Preferencias de impresión</h2>
          <p className="text-xs text-mute">
            Para hojas cortadas (A4 en papel Carta), doble cara o color sin querer. Se dejan fijas para este usuario o, en modo técnico, para todos.
          </p>
        </div>
        <Button kind="ghost" onClick={load} disabled={busy}>
          {busy ? <Loader2 size={13} className="animate-spin" /> : <RefreshCw size={13} />} {list ? "Volver a leer" : "Ver las preferencias"}
        </Button>
      </div>
      {error && (
        <div className="px-4 pb-3">
          <Notice tone="error">{error}</Notice>
        </div>
      )}
      {list && list.length === 0 && <p className="px-4 pb-3 text-xs text-mute">No hay impresoras para este usuario.</p>}
      {list && list.length > 0 && (
        <ul className="divide-y divide-line/60 border-t border-line/60">
          {list.map((p) => (
            <PrefRow key={p.name} p={p} isAdmin={isAdmin} onSaved={() => void load()} />
          ))}
        </ul>
      )}
    </section>
  );
}

/** Lo que tiene este usuario y no la impresora (para todos), solo con valores que AdminOps sabe poner; vacío si nada. */
export function userForAll(p: PrintPref): Choice {
  const known = (list: readonly { id: string }[], v: string) => list.some((x) => x.id === v);
  return {
    paper: p.paper !== p.allPaper && known(PAPERS, p.paper) ? p.paper : "",
    duplex: p.duplex !== p.allDuplex && known(DUPLEXES, p.duplex) ? p.duplex : "",
    color: p.color !== p.allColor && known(COLORS, p.color) ? p.color : "",
  };
}

function PrefRow({ p, isAdmin, onSaved }: { p: PrintPref; isAdmin: boolean; onSaved: () => void }) {
  // Lo elegido tal cual (también si es lo que ya tiene el usuario: puede querer ponerlo para todos). Vacío: sin tocar.
  const [c, setC] = useState<Choice>({ paper: "", duplex: "", color: "" });
  const [busy, setBusy] = useState<"user" | "all" | "copy" | null>(null);
  const toast = useToast();
  const diff = changes(p, c);
  const allDiffers = !!(c.paper && c.paper !== p.allPaper) || !!(c.duplex && c.duplex !== p.allDuplex) || !!(c.color && c.color !== p.allColor);
  const canAll = isAdmin && !p.remote;
  const allTitle = p.remote ? "Conectada desde un servidor: para todos se cambia en el servidor" : isAdmin ? undefined : "Pasa a modo técnico para dejarlas fijas para todos";
  const mineForAll = userForAll(p);
  const canCopyToAll = canAll && !!(mineForAll.paper || mineForAll.duplex || mineForAll.color);

  const save = async (all: boolean, choice: Choice = c) => {
    setBusy(choice === c ? (all ? "all" : "user") : "copy");
    try {
      toast("ok", await printPrefsApi.set({ printer: p.name, paper: choice.paper, duplex: choice.duplex, color: choice.color, all }));
      setC({ paper: "", duplex: "", color: "" });
      onSaved();
    } catch (e) {
      toast("error", String(e));
    } finally {
      setBusy(null);
    }
  };

  const select = (key: keyof Choice, label: string, options: readonly { id: string; label: string }[], supported: string[], current: string) => {
    const opts = options.filter((o) => supported.includes(o.id));
    return (
      <label className="flex items-center gap-1.5 text-xs text-dim">
        {label}
        <select value={c[key] || current} onChange={(e) => setC({ ...c, [key]: e.target.value })} disabled={opts.length < 2 || busy !== null} className={selectClass}>
          {!opts.some((o) => o.id === current) && <option value={current}>{prefLabel(options, current)}</option>}
          {opts.map((o) => (
            <option key={o.id} value={o.id}>
              {o.label}
            </option>
          ))}
        </select>
      </label>
    );
  };

  return (
    <li className="px-4 py-3">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <span className="text-sm text-ink">{p.name}</span>
        <span className="text-xs text-mute">{`Ahora: ${prefLabel(PAPERS, p.paper)} · ${prefLabel(DUPLEXES, p.duplex)} · ${prefLabel(COLORS, p.color)}`}</span>
        {(p.paper !== p.allPaper || p.duplex !== p.allDuplex || p.color !== p.allColor) && (
          <span className="text-xs text-mute">{`(para todos: ${prefLabel(PAPERS, p.allPaper)} · ${prefLabel(DUPLEXES, p.allDuplex)} · ${prefLabel(COLORS, p.allColor)})`}</span>
        )}
        {canCopyToAll && (
          <button type="button" onClick={() => void save(true, mineForAll)} disabled={busy !== null} className="flex items-center gap-1 text-xs text-neon hover:underline disabled:opacity-50">
            {busy === "copy" ? <Loader2 size={11} className="animate-spin" /> : null} Poner lo de este usuario para todos
          </button>
        )}
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-3">
        {select("paper", "Papel", PAPERS, p.papers, p.paper)}
        {select("duplex", "Caras", DUPLEXES, p.duplexes, p.duplex)}
        {select("color", "Color", COLORS, p.colors, p.color)}
      </div>
      {(diff.length > 0 || allDiffers) && (
        <div className="mt-2 flex flex-wrap items-center gap-3">
          {diff.map((d) => (
            <span key={d.label} className="flex items-center gap-1 text-xs text-neon">
              {d.label}: {d.from} <ArrowRight size={11} /> {d.to}
            </span>
          ))}
          {diff.length === 0 && <span className="text-xs text-mute">Este usuario ya lo tiene así; para todos, no.</span>}
          <span className="ml-auto flex gap-2">
            <Button size="sm" kind="ghost" onClick={() => save(false)} disabled={busy !== null || diff.length === 0}>
              {busy === "user" ? <Loader2 size={13} className="animate-spin" /> : null} Solo este usuario
            </Button>
            <Button size="sm" onClick={() => save(true)} disabled={!canAll || busy !== null} title={allTitle}>
              {busy === "all" ? <Loader2 size={13} className="animate-spin" /> : null} Dejarlas fijas para todos
            </Button>
          </span>
        </div>
      )}
    </li>
  );
}
