// Navegador secuestrado: extensiones de Chrome, Edge y Brave con su origen y sus permisos, buscador y página de inicio.
// Solo se leen los archivos de preferencias del navegador; lo que se cambia lo cambia el propio navegador (restablecer)
// o es borrar la carpeta de una extensión con el navegador cerrado.
import { ChevronDown, ChevronRight, Globe, Loader2, Puzzle, RotateCcw, ShieldAlert } from "lucide-react";
import { useState } from "react";
import { useConfirm, useToast } from "./feedback";
import { Button, Card, Notice } from "./ui";
import { browserAuditApi, type BrowserAudit, type BrowserExt } from "../lib/api";

function who(browser: string, profile: string) {
  return profile === "Default" ? browser : `${browser} (${profile})`;
}

export function BrowserHijackCard() {
  const [audit, setAudit] = useState<BrowserAudit | null>(null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);
  const toast = useToast();
  const { confirm, dialog } = useConfirm();

  const load = async () => {
    setLoading(true);
    try {
      setAudit(await browserAuditApi.audit());
    } catch (e) {
      toast("error", String(e));
    } finally {
      setLoading(false);
    }
  };

  const remove = async (x: BrowserExt) => {
    const ok = await confirm({
      title: `Quitar «${x.name}»`,
      body: `Se cierra ${x.browser} (guarda antes lo que tengas abierto en él) y se borra la carpeta de esta extensión. No se tocan marcadores, contraseñas ni historial. Queda apuntado en el Historial.`,
      confirmLabel: "Cerrar el navegador y quitarla",
      danger: true,
    });
    if (!ok) return;
    setBusy(x.id);
    try {
      toast("ok", await browserAuditApi.removeExtension(x.browser, x.profile, x.id));
      await load();
    } catch (e) {
      toast("error", String(e));
    } finally {
      setBusy(null);
    }
  };

  const reset = async (browser: string) => {
    setBusy(`reset-${browser}`);
    try {
      toast("info", await browserAuditApi.openReset(browser));
    } catch (e) {
      toast("error", String(e));
    } finally {
      setBusy(null);
    }
  };

  const suspicious = audit?.extensions.filter((x) => x.suspicious) ?? [];
  const normal = audit?.extensions.filter((x) => !x.suspicious) ?? [];
  const oddBrowsers = [...new Set((audit?.searches ?? []).filter((s) => s.searchOdd || s.startOdd).map((s) => s.browser))];

  return (
    <Card
      title="Navegador secuestrado"
      icon={<ShieldAlert size={14} />}
      right={
        <Button kind="ghost" onClick={load} disabled={loading}>
          {loading ? <Loader2 size={13} className="animate-spin" /> : <Puzzle size={13} />} Revisar los navegadores
        </Button>
      }
    >
      {audit === null ? (
        <p className="text-sm text-mute">Para «el navegador abre webs raras»: lista las extensiones de Chrome, Edge y Brave con su origen y sus permisos, y el buscador y la página de inicio. Marca lo sospechoso.</p>
      ) : audit.browsers.length === 0 ? (
        <p className="text-sm text-mute">No hay ningún Chrome, Edge ni Brave con perfil en este usuario.</p>
      ) : (
        <div className="space-y-4">
          <div>
            <div className="mb-1 text-[11px] text-mute">Buscador y página de inicio</div>
            <ul className="space-y-1">
              {audit.searches.map((s) => (
                <li key={`${s.browser}-${s.profile}`} className="flex flex-wrap items-center gap-x-2 text-sm">
                  <Globe size={12} className={s.searchOdd || s.startOdd ? "text-warn" : "text-mute"} />
                  <span className="text-ink">{who(s.browser, s.profile)}:</span>
                  <span className={s.searchOdd ? "text-warn" : "text-dim"}>
                    {s.searchHost ? `busca en ${s.searchHost}${s.searchOdd ? " (no es un buscador conocido)" : ""}` : "busca con el buscador de fábrica"}
                  </span>
                  {s.startHosts.length > 0 && <span className={s.startOdd ? "text-warn" : "text-dim"}>· se abre con {s.startHosts.join(", ")}</span>}
                </li>
              ))}
            </ul>
            {oddBrowsers.length > 0 && (
              <div className="mt-2 flex flex-wrap gap-2">
                {oddBrowsers.map((b) => (
                  <Button key={b} kind="ghost" size="sm" disabled={busy !== null} onClick={() => reset(b)}>
                    <RotateCcw size={12} /> Restablecer buscador e inicio de {b}
                  </Button>
                ))}
              </div>
            )}
          </div>

          <div>
            <div className="mb-1 text-[11px] text-mute">Extensiones sospechosas</div>
            {suspicious.length === 0 ? (
              <p className="text-sm text-ok">Ninguna extensión parece sospechosa ({audit.extensions.length} revisadas).</p>
            ) : (
              <ul className="space-y-2">
                {suspicious.map((x) => (
                  <ExtRow key={`${x.browser}-${x.profile}-${x.id}`} x={x} busy={busy !== null} removing={busy === x.id} onRemove={() => remove(x)} />
                ))}
              </ul>
            )}
            {normal.length > 0 && (
              <div className="mt-3">
                <button type="button" onClick={() => setShowAll((v) => !v)} className="flex items-center gap-1 text-xs text-mute hover:text-ink">
                  {showAll ? <ChevronDown size={12} /> : <ChevronRight size={12} />} Las otras {normal.length} extensiones
                </button>
                {showAll && (
                  <ul className="mt-2 space-y-2">
                    {normal.map((x) => (
                      <ExtRow key={`${x.browser}-${x.profile}-${x.id}`} x={x} busy={busy !== null} removing={busy === x.id} onRemove={() => remove(x)} />
                    ))}
                  </ul>
                )}
              </div>
            )}
          </div>
          {audit.managed && <Notice tone="info">Este equipo lo gestiona una empresa: sus directivas y las extensiones que imponen son normales.</Notice>}
        </div>
      )}
      {dialog}
    </Card>
  );
}

function ExtRow({ x, busy, removing, onRemove }: { x: BrowserExt; busy: boolean; removing: boolean; onRemove: () => void }) {
  return (
    <li className="flex flex-wrap items-start gap-3 rounded-lg border border-line px-3 py-2">
      <div className="min-w-0 flex-1">
        <div className={`flex flex-wrap items-center gap-x-2 text-sm ${x.enabled ? "text-ink" : "text-mute line-through"}`} title={`${x.id} · perfil ${x.profile}`}>
          <Puzzle size={12} className="shrink-0 text-mute" />
          <span className="truncate">{x.name}</span>
          <span className="text-[11px] text-mute">{who(x.browser, x.profile)}</span>
        </div>
        <div className="mt-0.5 text-xs text-dim">{x.install}</div>
        {x.broad.length > 0 && <div className="text-xs text-warn">Permisos amplios: {x.broad.join("; ")}.</div>}
        {x.why.length > 0 && <div className="text-xs text-warn">Sospechosa: {x.why.join("; ")}.</div>}
        {x.byPolicy && <div className="text-xs text-mute">La impone una directiva: desde aquí no se quita.</div>}
      </div>
      {!x.byPolicy && (
        <Button kind="danger" size="sm" disabled={busy} onClick={onRemove}>
          {removing ? <Loader2 size={12} className="animate-spin" /> : null} Quitar la extensión
        </Button>
      )}
    </li>
  );
}
