// «Los accesos directos ya no abren»: cambió el servidor o la letra de la unidad. Se buscan los rotos del usuario de la
// sesión, agrupados por el sitio que falta, con el sitio nuevo propuesto (el que hace abrir más), la vista previa de
// cada uno y «Arreglar los N». Los de cada grupo se arreglan de una vez; antes se guarda una copia de cada uno y el
// cambio queda en el Historial con su «Deshacer».
import { ArrowRight, CheckCircle2, Link2Off, Loader2, RefreshCw, Search, XCircle } from "lucide-react";
import { useRef, useState } from "react";
import { useConfirm, useToast } from "./feedback";
import { Button, Card, inputClass, Notice } from "./ui";
import { shortcutFixApi, type BrokenShortcutGroup, type BrokenShortcutScan, type ShortcutPreview } from "../lib/api";

const PLACE: Record<string, string> = { desktop: "Escritorio", start: "Menú Inicio", taskbar: "Barra de tareas" };

/** El sitio nuevo como lo admite AdminOps: `\\servidor\carpeta` (o más hondo) o una letra de unidad. */
export function validRoot(to: string): boolean {
  const t = to.trim().replace(/\\+$/, "");
  if (/["*?<>|]/.test(t)) return false;
  if (t.startsWith("\\\\")) {
    const parts = t.slice(2).split("\\");
    return parts.length >= 2 && parts.every((p) => p && !p.includes(":"));
  }
  return /^[a-z]:(\\[^:]*)?$/i.test(t);
}

export function BrokenShortcutsCard({ isAdmin }: { isAdmin: boolean }) {
  const [scan, setScan] = useState<BrokenShortcutScan | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const search = async () => {
    setBusy(true);
    setError(null);
    try {
      setScan(await shortcutFixApi.scan());
    } catch (e) {
      setScan(null);
      setError(String(e));
    } finally {
      setBusy(false);
    }
  };

  const fixable = scan?.groups.filter((g) => g.root) ?? [];
  const gone = scan?.groups.find((g) => !g.root);
  const broken = scan?.groups.reduce((n, g) => n + g.items.length, 0) ?? 0;

  return (
    <Card
      title="Accesos directos que no abren"
      icon={<Link2Off size={14} />}
      className="col-span-12"
      right={
        <Button kind="ghost" onClick={search} disabled={busy}>
          {busy ? <Loader2 size={13} className="animate-spin" /> : scan ? <RefreshCw size={13} /> : <Search size={13} />} {scan ? "Volver a buscar" : "Buscar los rotos"}
        </Button>
      }
    >
      <p className="mb-3 text-xs text-dim">
        Para cuando cambia el servidor o la letra de una unidad y los accesos directos del Escritorio, del menú Inicio o de la barra de tareas dejan de abrir. Se buscan los del
        usuario de la sesión y se propone el sitio nuevo; antes de cambiar nada se ve cuáles abrirán.
      </p>
      {busy && !scan && <p className="text-xs text-mute">Buscando y probando cada acceso directo (los servidores que no responden tardan unos segundos)…</p>}
      {error && <Notice tone="error">{error}</Notice>}
      {scan && broken === 0 && <Notice tone="ok">{`Los ${scan.scanned} accesos directos abren bien.`}</Notice>}
      {scan && broken > 0 && <p className="mb-3 text-xs text-mute">{`${scan.scanned} accesos directos revisados · ${broken} no abren.`}</p>}
      <div className="space-y-3">
        {fixable.map((g) => (
          <GroupFix key={g.root} group={g} isAdmin={isAdmin} onDone={() => void search()} />
        ))}
        {gone && (
          <section className="rounded-xl border border-line/70 bg-panel-2/40 px-4 py-3">
            <h3 className="text-sm text-ink">{`${gone.items.length} apuntan a algo que ya no existe`}</h3>
            <p className="mb-2 text-xs text-mute">El archivo o la carpeta ya no está en este equipo: no hay sitio nuevo que poner. Bórralos o vuelve a crearlos donde esté ahora.</p>
            <ul className="space-y-1">
              {gone.items.map((it) => (
                <li key={it.idx} className="flex min-w-0 items-center gap-2 text-xs">
                  <XCircle size={13} className="shrink-0 text-bad" />
                  <span className="text-ink">{it.name}</span>
                  <span className="text-mute">{PLACE[it.place] ?? it.place}</span>
                  <span className="min-w-0 truncate font-mono text-mute" title={it.target}>
                    {it.target}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </Card>
  );
}

function GroupFix({ group, isAdmin, onDone }: { group: BrokenShortcutGroup; isAdmin: boolean; onDone: () => void }) {
  const [to, setTo] = useState(group.suggestion ?? "");
  const [preview, setPreview] = useState<ShortcutPreview[] | null>(null);
  const [busy, setBusy] = useState<"preview" | "fix" | null>(null);
  // Cada cambio del campo y cada vista previa tienen su número: una respuesta que llega tarde (de otro sitio) se tira.
  const seq = useRef(0);
  const toast = useToast();
  const { confirm, dialog } = useConfirm();
  const n = group.items.length;
  const idx = group.items.map((i) => i.idx);
  const sharedBlocked = !isAdmin && group.items.some((i) => i.shared);
  const ok = validRoot(to);
  const byIdx = new Map((preview ?? []).map((p) => [p.idx, p]));

  const check = async () => {
    const mine = ++seq.current;
    setBusy("preview");
    try {
      const r = await shortcutFixApi.preview(idx, to.trim());
      if (seq.current === mine) setPreview(r);
    } catch (e) {
      if (seq.current === mine) toast("error", String(e));
    } finally {
      setBusy(null);
    }
  };

  const fix = async () => {
    const target = to.trim();
    const wontOpen = preview?.filter((p) => !p.ok).length ?? 0;
    const body = !preview
      ? `Se cambiarán ${n === 1 ? "el acceso directo" : `los ${n} accesos directos`} de ${group.root} a ${target} sin ver antes cuáles abrirán («Ver cómo quedan» lo dice). Se guarda una copia de cada uno y se puede deshacer en el Historial. ¿Cambiarlos?`
      : wontOpen > 0
        ? `${wontOpen} de ellos seguirán sin abrir con ${target}. ¿Cambiarlos igualmente?`
        : null;
    if (body && !(await confirm({ title: n === 1 ? "Arreglarlo" : `Arreglar los ${n}`, body, confirmLabel: "Cambiarlos" }))) return;
    setBusy("fix");
    try {
      const r = await shortcutFixApi.retarget(idx, target);
      const copies = r.copies.length ? ` Copia de los de antes: ${r.copies.join("; ")}. Se puede deshacer en el Historial.` : "";
      toast(r.failed.length ? "info" : "ok", r.failed.length ? `Arreglados ${r.done}; no se pudo con ${r.failed.length}: ${r.failed.join(" · ")}.${copies}` : `Arreglados los ${r.done}.${copies}`);
      onDone();
    } catch (e) {
      toast("error", String(e));
    } finally {
      setBusy(null);
    }
  };

  return (
    <section className="rounded-xl border border-line/70 bg-panel-2/40 px-4 py-3">
      <h3 className="text-sm text-ink">{`${n} ${n === 1 ? "acceso directo roto" : "accesos directos rotos"}`}</h3>
      <p className="mb-3 text-xs text-mute">
        Apuntan a <span className="font-mono">{group.root}</span>
        {group.items.every((i) => i.state === "down") ? ", que no responde." : ", que ya no existe."}
        {group.suggestion ? ` Con ${group.suggestion} abren ${group.suggestionOk} de ${group.sample} en la prueba.` : " No se encontró el sitio nuevo: escríbelo."}
      </p>
      <form
        className="flex flex-wrap items-center gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (ok) void check();
        }}
      >
        <span className="text-xs text-dim">Cambiar</span>
        <span className="rounded-md border border-line bg-void/40 px-2 py-1.5 font-mono text-xs text-mute">{group.root}</span>
        <ArrowRight size={13} className="text-mute" />
        <input
          value={to}
          onChange={(e) => {
            seq.current++;
            setTo(e.target.value);
            setPreview(null);
          }}
          placeholder={group.root.startsWith("\\\\") ? "\\\\servidor-nuevo\\carpeta" : "Z:"}
          spellCheck={false}
          aria-label={`Sitio nuevo en lugar de ${group.root}`}
          className={`${inputClass} max-w-80 min-w-48 flex-1 font-mono`}
        />
        <Button kind="ghost" size="sm" onClick={check} disabled={!ok || busy !== null}>
          {busy === "preview" ? <Loader2 size={13} className="animate-spin" /> : <Search size={13} />} Ver cómo quedan
        </Button>
        <Button size="sm" onClick={fix} disabled={!ok || busy !== null || sharedBlocked} title={sharedBlocked ? "Hay accesos del Escritorio público: pasa a modo técnico" : undefined}>
          {busy === "fix" ? <Loader2 size={13} className="animate-spin" /> : null} {n === 1 ? "Arreglarlo" : `Arreglar los ${n}`}
        </Button>
      </form>
      {to && !ok && <p className="mt-1 text-xs text-warn">Escríbelo como \\servidor\carpeta o como una letra de unidad (Z:).</p>}
      {sharedBlocked && <p className="mt-1 text-xs text-warn">Alguno está en el Escritorio público: cambiarlo pide pasar a modo técnico.</p>}
      <ul className="mt-3 space-y-1">
        {group.items.map((it) => {
          const p = byIdx.get(it.idx);
          return (
            <li key={it.idx} className="flex min-w-0 items-center gap-2 text-xs">
              {p ? p.ok ? <CheckCircle2 size={13} className="shrink-0 text-ok" /> : <XCircle size={13} className="shrink-0 text-bad" /> : <XCircle size={13} className="shrink-0 text-mute" />}
              <span className="shrink-0 text-ink">{it.name}</span>
              <span className="shrink-0 text-mute">{PLACE[it.place] ?? it.place}</span>
              <span className={`shrink-0 ${p ? (p.ok ? "text-ok" : "text-bad") : "text-mute"}`}>{p ? (p.ok ? "Abrirá" : "Seguirá sin abrir") : it.state === "down" ? "No responde" : "No existe"}</span>
              <span className="min-w-0 truncate font-mono text-mute" title={p?.target ?? it.target}>
                {p?.target ?? it.target}
              </span>
            </li>
          );
        })}
      </ul>
      {dialog}
    </section>
  );
}
