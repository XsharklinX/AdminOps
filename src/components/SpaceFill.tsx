// «¿Qué está llenando el disco?»: un mapa rápido de las carpetas grandes del usuario y del sistema, y lo que se
// puede borrar de ellas (Descargas viejas, instaladores, Windows.old, caché de Teams, papelera). Lo medido viene
// del Rust (sin entrar en enlaces y con tope de tiempo); aquí solo se enseña y se marca.
import { Check, ChevronDown, ChevronRight, Loader2, PieChart, RefreshCw, Sparkles } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { useConfirm, useToast } from "./feedback";
import { Button, Card, Notice } from "./ui";
import { toolsApi, tweaksApi, type FillCandidate, type FillGroup, type FillMap, type FillReviewItem } from "../lib/api";
import { ago, bytes } from "../lib/format";
import { percent as sharePercent } from "../lib/spaceView";
import { orderCleanups, pickedSize } from "../lib/spaceFill";

/** El último mapa medido (se repite al volver a la página sin medir otra vez durante un rato). */
let cached: { at: number; map: FillMap } | null = null;
const CACHE_MS = 10 * 60_000;

/** Lo que va de cada lista para revisar: sus elementos y cuáles están marcados. */
type Review = { items: FillReviewItem[]; picked: Set<string> };

function Bar({ title, group }: { title: string; group: FillGroup }) {
  if (group.total === 0) return null;
  return (
    <div className="min-w-0">
      <div className="mb-1 flex items-baseline justify-between gap-2 text-xs">
        <span className="font-medium text-ink">{title}</span>
        <span className="font-mono text-mute">{bytes(group.total)}</span>
      </div>
      <div className="flex h-5 overflow-hidden rounded-md border border-line" role="img" aria-label={`${title}: de qué está lleno, ${bytes(group.total)}`}>
        {group.items.map((i, n) => (
          <div
            key={i.name}
            title={`${i.name} · ${i.partial ? "al menos " : ""}${bytes(i.size)} (${sharePercent(i.size, group.total)})`}
            className="h-full border-r border-void last:border-r-0"
            style={{
              width: `${(i.size / group.total) * 100}%`,
              minWidth: 2,
              background: i.other
                ? "repeating-linear-gradient(45deg, var(--color-panel-2), var(--color-panel-2) 6px, var(--color-line) 6px, var(--color-line) 12px)"
                : `color-mix(in srgb, var(--color-neon) ${Math.max(20, 75 - n * 7)}%, var(--color-panel-2))`,
            }}
          />
        ))}
      </div>
      <ul className="mt-1.5 grid gap-x-4 gap-y-0.5 sm:grid-cols-2">
        {group.items.map((i) => (
          <li key={i.name} className="flex min-w-0 items-baseline gap-2 text-[11px]">
            <span className="min-w-0 flex-1 truncate text-dim" title={i.name}>
              {i.name}
            </span>
            <span className="w-9 shrink-0 text-right text-mute">{sharePercent(i.size, group.total)}</span>
            <span className="w-20 shrink-0 text-right font-mono tabular text-ink" title={i.partial ? "No dio tiempo a medirla entera: es al menos esto." : undefined}>
              {i.partial ? "≥ " : ""}
              {bytes(i.size)}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function SpaceFill({ onFreed }: { onFreed?: () => void }) {
  const [map, setMap] = useState<FillMap | null>(cached && Date.now() - cached.at < CACHE_MS ? cached.map : null);
  const hadMap = useRef(map !== null);
  const [mapError, setMapError] = useState<string | null>(null);
  const [cands, setCands] = useState<FillCandidate[] | null>(null);
  const [checked, setChecked] = useState<Set<string>>(new Set());
  const [reviews, setReviews] = useState<Record<string, Review | "loading">>({});
  const [open, setOpen] = useState<string | null>(null);
  const [working, setWorking] = useState<string | null>(null);
  const toast = useToast();
  const { confirm, dialog } = useConfirm();

  const loadMap = useCallback(() => {
    setMap(null);
    setMapError(null);
    toolsApi
      .spaceFillMap()
      .then((m) => {
        cached = { at: Date.now(), map: m };
        setMap(m);
      })
      .catch((e) => setMapError(String(e)));
  }, []);
  const loadCands = useCallback(() => {
    setCands(null);
    setReviews({});
    setOpen(null);
    toolsApi
      .spaceFillCandidates()
      .then((c) => {
        setCands(c);
        // Solo la caché de Teams viene marcada de entrada; lo demás lo marca el técnico.
        setChecked(new Set(c.filter((x) => x.key === "teams-cache").map((x) => x.key)));
      })
      .catch(() => setCands([]));
  }, []);
  useEffect(() => {
    if (!hadMap.current) loadMap();
    loadCands();
  }, [loadMap, loadCands]);

  const review = async (c: FillCandidate) => {
    if (open === c.key) {
      setOpen(null);
      return;
    }
    setOpen(c.key);
    if (reviews[c.key]) return;
    setReviews((r) => ({ ...r, [c.key]: "loading" }));
    try {
      const items = await toolsApi.spaceFillReview(c.key);
      setReviews((r) => ({ ...r, [c.key]: { items, picked: new Set(items.map((i) => i.path)) } }));
    } catch (e) {
      setReviews((r) => {
        const n = { ...r };
        delete n[c.key];
        return n;
      });
      setOpen(null);
      toast("error", String(e));
    }
  };
  const togglePath = (key: string, path: string) =>
    setReviews((r) => {
      const cur = r[key];
      if (!cur || cur === "loading") return r;
      const picked = new Set(cur.picked);
      if (picked.has(path)) picked.delete(path);
      else picked.add(path);
      return { ...r, [key]: { ...cur, picked } };
    });
  const toggleAll = (key: string) =>
    setReviews((r) => {
      const cur = r[key];
      if (!cur || cur === "loading") return r;
      const all = cur.picked.size === cur.items.length;
      return { ...r, [key]: { ...cur, picked: new Set(all ? [] : cur.items.map((i) => i.path)) } };
    });
  const toggleCand = (key: string) =>
    setChecked((s) => {
      const n = new Set(s);
      if (n.has(key)) n.delete(key);
      else n.add(key);
      return n;
    });

  const list = cands ?? [];
  const reviewOf = (key: string) => {
    const r = reviews[key];
    return r && r !== "loading" ? r : null;
  };
  /** Lo que libera cada fila con lo marcado ahora. */
  const sizeOf = (c: FillCandidate) => {
    if (c.tweak) return checked.has(c.key) ? c.size : 0;
    const r = reviewOf(c.key);
    return r ? pickedSize(r.items, r.picked) : 0;
  };
  const total = list.reduce((n, c) => n + sizeOf(c), 0);

  const free = async () => {
    const tweaks = orderCleanups(list.filter((c) => c.tweak && checked.has(c.key)));
    const downloads = list.filter((c) => !c.tweak && sizeOf(c) > 0);
    const paths = downloads.flatMap((c) => [...(reviewOf(c.key)?.picked ?? [])]);
    if (!tweaks.length && !paths.length) return;
    const ok = await confirm({
      title: `¿Liberar ${bytes(total)}?`,
      body: (
        <div className="space-y-2">
          <p>Solo se aplica lo marcado:</p>
          <ul className="list-inside list-disc text-[13px] text-dim">
            {tweaks.map((c) => (
              <li key={c.key}>
                {c.name} · <span className="font-mono">{bytes(c.size)}</span>
              </li>
            ))}
            {downloads.map((c) => (
              <li key={c.key}>
                {c.name} · {reviewOf(c.key)?.picked.size ?? 0} de {reviewOf(c.key)?.items.length ?? 0} elementos ·{" "}
                <span className="font-mono">{bytes(sizeOf(c))}</span>
              </li>
            ))}
          </ul>
          {downloads.length > 0 && <p className="text-[12px] text-mute">Lo de Descargas va a la papelera: el espacio vuelve cuando se vacía.</p>}
          {tweaks.some((c) => c.key === "recycle-bin") && <Notice tone="warn">Vaciar la papelera no se puede deshacer.</Notice>}
          {tweaks.some((c) => c.key === "windows-old") && (
            <Notice tone="warn">Al quitar Windows.old ya no se puede volver a la versión anterior de Windows. Tarda unos minutos y pide administrador.</Notice>
          )}
          <p className="text-[12px] text-mute">Todo queda apuntado en el Historial.</p>
        </div>
      ),
      confirmLabel: "Liberar",
      danger: tweaks.some((c) => c.key === "recycle-bin" || c.key === "windows-old"),
    });
    if (!ok) return;
    const said: string[] = [];
    const failed: string[] = [];
    // Primero las limpiezas (la papelera se vacía antes de mandarle lo de Descargas, para no vaciar lo recién enviado).
    for (const c of tweaks) {
      setWorking(c.name);
      try {
        const r = await tweaksApi.run(c.tweak as string);
        said.push(`${c.name}: ${r.message}`);
      } catch (e) {
        failed.push(`${c.name}: ${e}`);
      }
    }
    if (paths.length) {
      setWorking("Descargas");
      try {
        const r = await toolsApi.spaceFillDelete(paths);
        if (r.sent > 0) said.push(`Descargas: ${r.sent} elemento(s) a la papelera (${bytes(r.freed)})`);
        // Si el envío falló a medias, lo que ya se fue se cuenta igual y se enseña el error.
        if (r.error) failed.push(`Descargas: ${r.error}`);
        // Lo que no cabe en la papelera se borraría para siempre: no se manda y se dice cuál es.
        if (r.tooBig.length > 0) failed.push(`No cabe en la papelera: bórralo a mano si estás seguro (${r.tooBig.join(", ")})`);
      } catch (e) {
        failed.push(`Descargas: ${e}`);
      }
    }
    setWorking(null);
    if (failed.length) toast("error", `No se pudo todo. ${failed.join(" · ")}`);
    else toast("ok", said.join(" · ") || "Hecho.");
    cached = null;
    loadCands();
    loadMap();
    onFreed?.();
  };

  return (
    <Card
      title="¿Qué está llenando el disco?"
      icon={<PieChart size={14} />}
      className="col-span-12"
      right={
        <button onClick={loadMap} disabled={!map && !mapError} className="flex items-center gap-1 text-[11px] text-mute hover:text-ink disabled:opacity-40">
          <RefreshCw size={11} /> Medir otra vez
        </button>
      }
    >
      {mapError ? (
        <Notice tone="error" where="Espacio">
          {mapError}
        </Notice>
      ) : !map ? (
        <p className="flex items-center gap-2 text-sm text-mute">
          <Loader2 size={13} className="animate-spin" /> Midiendo las carpetas grandes… tarda como mucho unos 40 segundos y puedes seguir usando AdminOps.
        </p>
      ) : (
        <>
          <div className="grid gap-5 lg:grid-cols-2">
            <Bar title="Usuario de esta sesión" group={map.user} />
            <Bar title="Sistema" group={map.system} />
          </div>
          {map.user.total === 0 && map.system.total === 0 && <p className="text-sm text-mute">No se pudo medir ninguna carpeta.</p>}
          <p className="mt-2 text-[11px] text-mute">
            Medido en {map.seconds.toFixed(1)} s, sin entrar en enlaces ni contar lo que solo está en la nube.
            {map.partial && " No dio tiempo a medirlo todo: lo marcado con «≥» es al menos esa cantidad."}
          </p>
        </>
      )}

      <div className="mt-4 border-t border-line pt-3">
        <h3 className="mb-2 flex items-center gap-1.5 text-xs font-medium text-ink">
          <Sparkles size={12} className="text-neon" /> Se puede borrar
        </h3>
        {cands === null ? (
          <p className="flex items-center gap-2 text-sm text-mute">
            <Loader2 size={13} className="animate-spin" /> Buscando lo que se puede quitar…
          </p>
        ) : list.length === 0 ? (
          <p className="text-sm text-mute">No hay nada claro que quitar: ni Descargas viejas, ni Windows.old, ni caché de Teams, ni papelera con cosas.</p>
        ) : (
          <ul className="space-y-2">
            {list.map((c) => {
              const r = reviews[c.key];
              const rev = reviewOf(c.key);
              const isOpen = open === c.key;
              // Solo una explicación (Descargas es un enlace): ni se marca ni se revisa.
              const info = c.key === "downloads-link";
              return (
                <li key={c.key} className="rounded-lg border border-line px-3 py-2">
                  <div className="flex items-start gap-3">
                    {info ? null : c.tweak ? (
                      <input
                        type="checkbox"
                        checked={checked.has(c.key)}
                        onChange={() => toggleCand(c.key)}
                        aria-label={`Marcar ${c.name}`}
                        className="mt-1 shrink-0 accent-[var(--color-neon)]"
                      />
                    ) : (
                      <input
                        type="checkbox"
                        checked={!!rev && rev.items.length > 0 && rev.picked.size === rev.items.length}
                        ref={(el) => {
                          if (el) el.indeterminate = !!rev && rev.picked.size > 0 && rev.picked.size < rev.items.length;
                        }}
                        disabled={!rev}
                        onChange={() => toggleAll(c.key)}
                        title={rev ? undefined : "Abre la lista y revísala antes de marcar"}
                        aria-label={`Marcar todo: ${c.name}`}
                        className="mt-1 shrink-0 accent-[var(--color-neon)] disabled:opacity-40"
                      />
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="flex items-baseline gap-2">
                        <span className="truncate text-sm text-ink">{c.name}</span>
                        {!info && (
                          <span className="ml-auto shrink-0 font-mono text-sm text-neon">
                            {c.partial ? "≥ " : ""}
                            {bytes(c.tweak ? c.size : rev ? sizeOf(c) : c.size)}
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-mute">{c.detail}</p>
                      {!c.tweak && !info && (
                        <button onClick={() => void review(c)} className="mt-1 flex items-center gap-1 text-[11px] text-neon hover:underline">
                          {isOpen ? <ChevronDown size={11} /> : <ChevronRight size={11} />}
                          {isOpen ? "Cerrar la lista" : `Revisar la lista (${c.count})`}
                        </button>
                      )}
                    </div>
                  </div>
                  {isOpen && (
                    <div className="mt-2 ml-6">
                      {r === "loading" || !r ? (
                        <p className="flex items-center gap-2 text-xs text-mute">
                          <Loader2 size={12} className="animate-spin" /> Leyendo la lista…
                        </p>
                      ) : r.items.length === 0 ? (
                        <p className="text-xs text-mute">Ya no queda nada de esto.</p>
                      ) : (
                        <ul className="max-pane-lg overflow-y-auto">
                          {r.items.map((i) => (
                            <li key={i.path} className={`flex items-center gap-2 rounded px-1.5 py-1 text-xs hover:bg-panel-2 ${r.picked.has(i.path) ? "bg-neon/5" : ""}`}>
                              <input
                                type="checkbox"
                                checked={r.picked.has(i.path)}
                                onChange={() => togglePath(c.key, i.path)}
                                aria-label={`Marcar ${i.name}`}
                                className="shrink-0 accent-[var(--color-neon)]"
                              />
                              <span className="min-w-0 flex-1 truncate text-dim" title={i.name}>
                                {i.dir ? "Carpeta · " : ""}
                                {i.name}
                              </span>
                              <span className="shrink-0 text-[11px] text-mute">{ago(i.modified)}</span>
                              <span className="w-20 shrink-0 text-right font-mono tabular text-ink">{bytes(i.size)}</span>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <p className="min-w-0 flex-1 text-[11px] text-mute">
            Solo se borra lo que esté marcado. Descargas va a la papelera; la papelera y Windows.old no se pueden recuperar.
          </p>
          <Button onClick={free} disabled={total === 0 || working !== null}>
            {working ? <Loader2 size={13} className="animate-spin" /> : <Check size={13} />}
            {working ? `Quitando ${working}…` : `Liberar ${bytes(total)}`}
          </Button>
        </div>
      </div>
      {dialog}
    </Card>
  );
}
