// «Qué ocupa C: y qué puedes liberar»: un mapa rápido de las carpetas grandes del usuario y del sistema y, debajo,
// UNA sola lista de lo que se puede borrar (Descargas viejas, instaladores, Windows.old, caché de Teams, papelera,
// temporales, caché de Windows Update, hibernación): cada cosa una vez, con una cifra; al pasar por una fila se
// ilumina su parte del mapa. Si el último análisis fue de otro disco, una memoria o una subcarpeta, el mapa es el
// de eso. Lo medido viene del Rust (sin entrar en enlaces y con tope de tiempo); aquí solo se enseña y se marca.
import { Check, ChevronDown, ChevronRight, Loader2, PieChart, RefreshCw, Sparkles } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { InlineCommand } from "./ActionCommand";
import { useConfirm, useToast } from "./feedback";
import { Button, Card, Notice } from "./ui";
import { toolsApi, tweaksApi, type FillCandidate, type FillGroup, type FillMap, type FillMeasure, type FillReviewItem } from "../lib/api";
import { ago, bytes } from "../lib/format";
import { percent as sharePercent } from "../lib/spaceView";
import { ADMIN_CLEANUPS, checkedFirst, MEASURED_ON_CHECK, mapPartOf, mergeFreeable, orderCleanups, pickedSize } from "../lib/spaceFill";

/** El último mapa medido (se repite al volver a la página sin medir otra vez durante un rato). */
let cached: { at: number; map: FillMap } | null = null;
/** Cada cuánto se pregunta si acabó el análisis que tenía el mapa en espera. */
const POLL_MS = 2000;
const CACHE_MS = 10 * 60_000;

/** Lo que va de cada lista para revisar: sus elementos y cuáles están marcados. */
type Review = { items: FillReviewItem[]; picked: Set<string> };

/** Las listas que se revisan elemento a elemento antes de borrar (lo de Descargas). */
const REVIEW = ["old-downloads", "old-installers"];

function Bar({ title, group, highlight }: { title: string; group: FillGroup; /** La parte que se ilumina (la fila de abajo que señala el ratón). */ highlight?: string | null }) {
  if (group.total === 0) return null;
  const lit = (name: string) => !highlight || name === highlight;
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
            className={`h-full border-r border-void transition-opacity last:border-r-0 ${lit(i.name) ? "" : "opacity-30"} ${highlight && i.name === highlight ? "outline-2 -outline-offset-2 outline-ink" : ""}`}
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
          <li key={i.name} className={`flex min-w-0 items-baseline gap-2 rounded px-1 text-[11px] ${highlight && i.name === highlight ? "bg-neon/10" : ""}`}>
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

export function SpaceFill({
  onFreed,
  onCleanup,
  scanRev = 0,
  freedRev = 0,
  isAdmin = true,
}: {
  /** Modo técnico: en modo usuario las limpiezas que piden administrador no se pueden marcar. */
  isAdmin?: boolean;
  onFreed?: () => void;
  /** Ir a Limpieza (el resto de limpiezas del catálogo). */
  onCleanup?: () => void;
  /** Sube cuando empieza o acaba un análisis (Space.tsx). */
  scanRev?: number;
  /** Sube cuando se borra algo desde otra parte de Espacio (archivos, duplicados): la lista se vuelve a medir. */
  freedRev?: number;
}) {
  const [map, setMap] = useState<FillMap | null>(cached && Date.now() - cached.at < CACHE_MS ? cached.map : null);
  const hadMap = useRef(map !== null);
  const [mapError, setMapError] = useState<string | null>(null);
  /** Qué se está pidiendo del mapa: sacarlo del análisis o medir el disco. */
  const [mapBusy, setMapBusy] = useState<"derive" | "measure" | null>(null);
  const mapReq = useRef(0);
  const mapStatus = useRef(map?.status);
  mapStatus.current = map?.status;
  const [cands, setCands] = useState<FillCandidate[] | null>(null);
  const loadId = useRef(0);
  /** El tamaño exacto de las limpiezas marcadas (Teams, Windows.old, papelera), una vez medido. */
  const [refined, setRefined] = useState<Record<string, FillMeasure>>({});
  const [refining, setRefining] = useState<Set<string>>(new Set());
  /** Las que no se midieron porque había un análisis en marcha: se vuelven a pedir al acabar. */
  const [waitingKeys, setWaitingKeys] = useState<Set<string>>(new Set());
  const [checked, setChecked] = useState<Set<string>>(new Set());
  /** Las filas que ya se enseñaron alguna vez: sus marcas de fábrica no se vuelven a poner. */
  const offered = useRef<Set<string>>(new Set());
  /** En modo usuario no se puede marcar lo que pide administrador (fallaría al liberar). */
  const locked = (key: string) => !isAdmin && ADMIN_CLEANUPS.includes(key);
  const [reviews, setReviews] = useState<Record<string, Review | "loading">>({});
  const [open, setOpen] = useState<string | null>(null);
  const [working, setWorking] = useState<string | null>(null);
  /** Se liberó algo después del análisis del que sale el mapa: el mapa va atrasado. */
  const [freedSinceScan, setFreedSinceScan] = useState(false);
  /** La parte del mapa que se ilumina: la de la fila señalada. */
  const [hover, setHover] = useState<string | null>(null);
  const toast = useToast();
  const { confirm, dialog } = useConfirm();

  /** `measure` falso: sacarlo del último análisis; verdadero: medir el disco. `quiet`: sin quitar lo que se ve (sondeo). */
  const loadMap = useCallback((measure: boolean, quiet = false) => {
    const req = ++mapReq.current;
    if (!quiet) {
      setMapError(null);
      setMapBusy(measure ? "measure" : "derive");
      if (measure) {
        setMap(null);
        setFreedSinceScan(false);
      }
    }
    toolsApi
      .spaceFillMap(measure)
      .then((m) => {
        if (req !== mapReq.current) return;
        cached = m.status === "measured" ? { at: Date.now(), map: m } : null;
        setMap(m);
        setMapBusy(null);
      })
      .catch((e) => {
        if (req !== mapReq.current) return;
        setMapBusy(null);
        if (!quiet) setMapError(String(e));
      });
  }, []);
  const loadCands = useCallback(() => {
    const id = ++loadId.current;
    setCands(null);
    setReviews({});
    setOpen(null);
    setRefined({});
    setRefining(new Set());
    setWaitingKeys(new Set());
    // Primero los candidatos y después «Qué puedes liberar» (temporales, Windows Update, hibernación): miden con el
    // mismo candado y, a la vez, los candidatos saldrían sin medir.
    // Lo que se borra sin pensarlo viene marcado la primera vez que sale; al volver a medir (tras liberar o borrar
    // archivos) se quedan las marcas del técnico, también lo que desmarcó.
    const markFirst = (keys: string[]) => {
      const fresh = keys.filter((k) => checkedFirst(isAdmin).includes(k) && !offered.current.has(k));
      for (const k of keys) offered.current.add(k);
      if (fresh.length) setChecked((s) => new Set([...s, ...fresh]));
    };
    const extras = (base: FillCandidate[]) =>
      toolsApi
        .spaceFreeable()
        .then((f) => {
          if (id !== loadId.current) return;
          const merged = mergeFreeable(base, f);
          setCands(merged);
          markFirst(merged.filter((x) => !base.some((b) => b.key === x.key)).map((x) => x.key));
        })
        .catch(() => {});
    toolsApi
      .spaceFillCandidates()
      .then((c) => {
        if (id !== loadId.current) return;
        setCands(c);
        markFirst(c.map((x) => x.key));
        void extras(c);
      })
      .catch(() => {
        if (id !== loadId.current) return;
        setCands([]);
        void extras([]);
      });
  }, [isAdmin]);
  useEffect(() => {
    if (!hadMap.current) loadMap(false);
    loadCands();
  }, [loadMap, loadCands]);
  // Se borró algo desde otra parte de Espacio: la lista se vuelve a medir.
  const firstFreed = useRef(true);
  useEffect(() => {
    if (firstFreed.current) {
      firstFreed.current = false;
      return;
    }
    loadCands();
  }, [freedRev, loadCands]);

  // Empieza o acaba un análisis: lo medido se queda; lo demás se vuelve a sacar (o a poner en espera).
  const firstRev = useRef(true);
  useEffect(() => {
    if (firstRev.current) {
      firstRev.current = false;
      return;
    }
    if (mapStatus.current !== "measured") loadMap(false, true);
    setWaitingKeys(new Set());
  }, [scanRev, loadMap]);
  // El aviso de «mapa atrasado» se va solo cuando el mapa sale de otro análisis (uno cancelado no cambia nada).
  const scanAt = map?.status === "derived" ? map.scanAt : null;
  const lastScanAt = useRef(scanAt);
  useEffect(() => {
    if (scanAt === null || scanAt === lastScanAt.current) return;
    lastScanAt.current = scanAt;
    setFreedSinceScan(false);
  }, [scanAt]);
  // Lo que espera a un análisis se vuelve a pedir cada 2 s (también si el análisis empezó antes de abrir esta pantalla).
  const anyWaiting = waitingKeys.size > 0;
  useEffect(() => {
    if (!anyWaiting) return;
    const t = setInterval(() => setWaitingKeys(new Set()), POLL_MS);
    return () => clearInterval(t);
  }, [anyWaiting]);
  // Con el mapa en espera, se pregunta cada 2 s si ya acabó el análisis.
  const waitingMap = map?.status === "waiting";
  useEffect(() => {
    if (!waitingMap) return;
    const t = setInterval(() => loadMap(false, true), POLL_MS);
    return () => clearInterval(t);
  }, [waitingMap, loadMap]);

  // Al marcar Teams, Windows.old o la papelera se mide su tamaño exacto (no se mide al abrir). Los temporales y la
  // caché de Windows Update ya vienen medidos.
  useEffect(() => {
    for (const c of cands ?? []) {
      const key = c.key;
      if (!c.tweak || !MEASURED_ON_CHECK.includes(key) || !checked.has(key) || refined[key] || refining.has(key) || waitingKeys.has(key)) continue;
      const id = loadId.current;
      setRefining((s) => new Set(s).add(key));
      void toolsApi
        .spaceFillMeasure(key)
        .catch((): FillMeasure => ({ size: c.size, partial: true, waiting: false }))
        .then((m) => {
          if (id !== loadId.current) return;
          setRefining((s) => {
            const n = new Set(s);
            n.delete(key);
            return n;
          });
          if (m.waiting) setWaitingKeys((s) => new Set(s).add(key));
          else setRefined((r) => ({ ...r, [key]: m }));
        });
    }
  }, [cands, checked, refined, refining, waitingKeys]);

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

  // Una limpieza que al medirla exacta resulta vacía ya no se ofrece.
  const list = (cands ?? []).filter((c) => !(refined[c.key] && refined[c.key].size === 0 && !refined[c.key].partial));
  /** Lo que libera una limpieza: lo exacto si ya se midió; si no, lo que dijo al abrir. */
  const cleanSize = (c: FillCandidate) => refined[c.key]?.size ?? c.size;
  const cleanPartial = (c: FillCandidate) => (refined[c.key] ? refined[c.key].partial : c.partial);
  // Mientras se afina lo marcado, «Liberar» espera: el tamaño que se confirma tiene que ser el exacto.
  // Lo que espera a que acabe un análisis no bloquea: se libera con el tamaño que dijo al abrir.
  // Lo nunca medido sí espera: no se lanza una limpieza (Windows.old) sin saber cuánto quita.
  const refiningMarked = list.some((c) => c.tweak && MEASURED_ON_CHECK.includes(c.key) && checked.has(c.key) && !refined[c.key] && !(waitingKeys.has(c.key) && c.measured));
  /** Lo que se dice de su tamaño en el diálogo: «≥» si es lo mínimo, «aprox.» si espera a afinarse. */
  const sizeNote = (c: FillCandidate) =>
    `${!refined[c.key] && waitingKeys.has(c.key) ? "aprox. " : ""}${cleanPartial(c) ? "≥ " : ""}${bytes(cleanSize(c))}`;
  const reviewOf = (key: string) => {
    const r = reviews[key];
    return r && r !== "loading" ? r : null;
  };
  /** Lo que libera cada fila con lo marcado ahora. */
  const sizeOf = (c: FillCandidate) => {
    if (c.tweak) return checked.has(c.key) ? cleanSize(c) : 0;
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
                {c.name} · <span className="font-mono">{sizeNote(c)}</span>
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
          {tweaks.some((c) => c.key.endsWith("temp") || c.key === "update-cache") && (
            <p className="text-[12px] text-mute">De los temporales, lo que algún programa tenga abierto ahora se queda: por eso puede liberarse algo menos.</p>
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
    if (map?.status === "derived") setFreedSinceScan(true);
    loadCands();
    // Lo medido se vuelve a medir; lo sacado del análisis se vuelve a sacar (y dice de cuándo es).
    loadMap(map?.status === "measured");
    onFreed?.();
  };

  const drive = map?.drive || "C:";
  /** El último análisis fue de otro disco, una memoria o una subcarpeta: el mapa es el de eso. */
  const scope = map?.status === "derived" && map.scope ? map.scope : null;

  return (
    <Card
      title={scope ? `Qué ocupa ${scope}` : `Qué ocupa ${drive} y qué puedes liberar`}
      icon={<PieChart size={14} />}
      className="col-span-12"
      right={
        <button
          onClick={() => loadMap(true)}
          disabled={mapBusy !== null || map?.status === "waiting" || (map?.status === "none" && !scope)}
          title={scope ? `Medir las carpetas grandes de ${drive} (el mapa de ${scope} sale del análisis)` : undefined}
          className="flex items-center gap-1 text-[11px] text-mute hover:text-ink disabled:opacity-40"
        >
          <RefreshCw size={11} /> {scope ? `Medir ${drive}` : "Medir otra vez"}
        </button>
      }
    >
      {mapError ? (
        <Notice tone="error" where="Espacio">
          {mapError}
        </Notice>
      ) : !map ? (
        mapBusy === "measure" ? (
          <p className="flex items-center gap-2 text-sm text-mute">
            <Loader2 size={13} className="animate-spin" /> Midiendo las carpetas grandes… En modo técnico son unos segundos (se lee la tabla del disco); si no, como
            mucho unos 40. Puedes seguir usando AdminOps.
          </p>
        ) : (
          <Loader2 size={13} className="animate-spin text-mute" />
        )
      ) : map.status === "waiting" ? (
        <p className="flex items-center gap-2 text-sm text-mute">
          <Loader2 size={13} className="animate-spin" /> Se calcula al terminar el análisis
        </p>
      ) : map.status === "none" ? (
        <Button onClick={() => loadMap(true)}>
          <PieChart size={13} /> Medir qué llena {drive}
        </Button>
      ) : scope ? (
        <>
          {map.folder && map.folder.total > 0 ? (
            <Bar title={scope} group={map.folder} />
          ) : (
            <p className="text-sm text-mute">No hay nada que enseñar: lo analizado está vacío o son archivos pequeños.</p>
          )}
          <p className="mt-2 text-[11px] text-mute">
            Sacado del análisis de {scope} ({ago(map.scanAt)}). Lo que se puede liberar, abajo, es siempre de {drive}.
          </p>
        </>
      ) : (
        <>
          <div className="grid gap-5 lg:grid-cols-2">
            <Bar title="Usuario de esta sesión" group={map.user} highlight={hover} />
            <Bar title="Sistema" group={map.system} highlight={hover} />
          </div>
          {map.user.total === 0 && map.system.total === 0 && <p className="text-sm text-mute">No se pudo medir ninguna carpeta.</p>}
          <p className="mt-2 text-[11px] text-mute">
            {map.status === "derived" ? (
              <>
                Sacado del último análisis ({ago(map.scanAt)}).
                {freedSinceScan && " Aún no refleja lo que acabas de liberar: pulsa «Medir otra vez» para verlo al día."}
              </>
            ) : (
              <>
                Medido en {map.seconds.toFixed(1)} s{map.fast ? " leyendo la tabla del disco" : ""}, sin entrar en enlaces ni contar lo que solo está en la nube.
              </>
            )}
            {map.partial && " No dio tiempo a medirlo todo: lo marcado con «≥» es al menos esa cantidad."}
          </p>
        </>
      )}

      <div className="mt-4 border-t border-line pt-3">
        <h3 className="mb-2 flex items-center gap-1.5 text-xs font-medium text-ink">
          <Sparkles size={12} className="text-neon" /> {scope ? `Qué puedes liberar en ${drive}` : "Qué puedes liberar"}
        </h3>
        {cands === null ? (
          <p className="flex items-center gap-2 text-sm text-mute">
            <Loader2 size={13} className="animate-spin" /> Buscando lo que se puede quitar…
          </p>
        ) : list.length === 0 ? (
          <p className="text-sm text-mute">No hay nada claro que quitar: ni Descargas viejas, ni Windows.old, ni temporales, ni caché de Teams, ni papelera con cosas.</p>
        ) : (
          <ul className="space-y-2">
            {list.map((c) => {
              const r = reviews[c.key];
              const rev = reviewOf(c.key);
              const isOpen = open === c.key;
              // Solo una explicación (Descargas es un enlace, la hibernación es un ajuste): ni se marca ni se revisa.
              const info = !c.tweak && !REVIEW.includes(c.key);
              const part = scope ? null : mapPartOf(c.key);
              return (
                <li
                  key={c.key}
                  onMouseEnter={() => setHover(part)}
                  onMouseLeave={() => setHover(null)}
                  onFocus={() => setHover(part)}
                  onBlur={() => setHover(null)}
                  className={`rounded-lg border px-3 py-2 transition-colors ${part && hover === part ? "border-neon/50" : "border-line"}`}
                >
                  <div className="flex items-start gap-3">
                    {info ? null : c.tweak ? (
                      <input
                        type="checkbox"
                        checked={checked.has(c.key) && !locked(c.key)}
                        disabled={locked(c.key)}
                        title={locked(c.key) ? "Pide modo técnico" : undefined}
                        onChange={() => toggleCand(c.key)}
                        aria-label={`Marcar ${c.name}`}
                        className="mt-1 shrink-0 accent-[var(--color-neon)] disabled:opacity-40"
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
                        {info && c.size > 0 && <span className="ml-auto shrink-0 font-mono text-sm text-mute">{bytes(c.size)}</span>}
                        {!info &&
                          (!c.tweak && c.partial && c.size === 0 && !rev ? (
                            <span className="ml-auto shrink-0 text-[11px] text-mute">Sin medir · abre la lista</span>
                          ) : c.tweak && !c.measured && !refined[c.key] ? (
                            <span className="ml-auto flex shrink-0 items-center gap-1.5 text-[11px] text-mute">
                              {refining.has(c.key) && <Loader2 size={11} className="animate-spin" />}
                              {waitingKeys.has(c.key) && checked.has(c.key) ? "Se mide al terminar el análisis" : "Sin medir · se mide al marcarlo"}
                            </span>
                          ) : (
                            <span className="ml-auto flex shrink-0 items-center gap-1.5 font-mono text-sm text-neon">
                              {c.tweak && refining.has(c.key) && <Loader2 size={11} className="animate-spin text-mute" aria-label="Midiendo" />}
                              {c.tweak && waitingKeys.has(c.key) && checked.has(c.key) && (
                                <span className="font-sans text-[11px] text-mute">aprox. · se afina al terminar el análisis ·</span>
                              )}
                              {c.tweak ? (cleanPartial(c) ? "≥ " : "") : c.partial && !rev ? "≥ " : ""}
                              {bytes(c.tweak ? cleanSize(c) : rev ? sizeOf(c) : c.size)}
                            </span>
                          ))}
                      </div>
                      <p className="text-[11px] text-mute">{c.detail}</p>
                      {c.tweak ? (
                        <InlineCommand id={c.tweak} className="mt-1" />
                      ) : (
                        c.key === "hibernation" && <InlineCommand id="performance.hibernation" className="mt-1" />
                      )}
                      {!c.tweak && !info && (
                        <button onClick={() => void review(c)} className="mt-1 flex items-center gap-1 text-[11px] text-neon hover:underline">
                          {isOpen ? <ChevronDown size={11} /> : <ChevronRight size={11} />}
                          {isOpen ? "Cerrar la lista" : c.partial ? "Revisar la lista entera" : `Revisar la lista (${c.count})`}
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
            Solo se borra lo que esté marcado. Los temporales y la caché de Teams vienen marcados: se pueden borrar sin pensarlo. Descargas va a la
            papelera; la papelera y Windows.old no se pueden recuperar.
            {onCleanup && (
              <button onClick={onCleanup} className="ml-1 inline-flex items-center gap-0.5 text-neon hover:underline">
                Más limpiezas <ChevronRight size={11} />
              </button>
            )}
          </p>
          <Button onClick={free} disabled={total === 0 || working !== null || refiningMarked}>
            {working ? <Loader2 size={13} className="animate-spin" /> : <Check size={13} />}
            {working ? `Quitando ${working}…` : `Liberar ${bytes(total)}`}
          </Button>
        </div>
      </div>
      {dialog}
    </Card>
  );
}
