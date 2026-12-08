// Remoto › Equipos de la red. Todos los ordenadores de la red en una sola pantalla: busca, reconoce cada uno
// (nombre, apodo, Windows, quién tiene la sesión, espacio libre) y deja conectarse, limpiar y lo demás desde su
// tarjeta. Junta lo que antes estaba repartido: el escaneo de Red › Dispositivos, la administración a distancia
// de Puestos y las conexiones de Acceso remoto. Impresoras, móviles y demás se quedan en Red › Dispositivos.
import { listen } from "@tauri-apps/api/event";
import { Brush, Check, Hand, Laptop, Link2, Loader2, MessageSquare, Monitor, MoreHorizontal, Pencil, Power, RefreshCw, RotateCcw, ScreenShare, Search, Stethoscope, TriangleAlert } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useToast } from "../components/feedback";
import { AwayActions, ManageDialog, PairDialog, StatusFacts, useBoard } from "../components/NetLink";
import type { PageId } from "../components/Sidebar";
import { Bar, Button, Card, EmptyState, inputClass, Modal } from "../components/ui";
import { lanApi, officeApi, remoteApi, stationsApi, type LanDevice, type RemoteTool, type Station, type StationAction, type StationProgress, type StationReview } from "../lib/api";
import { lastJob, runJob, useLinkJobs } from "../lib/linkJobs";
import { agoText, CLEAN_PARTS, cleanSummary, linkApi, linkFor, type BoardRow, type CleanResult, type PcLink } from "../lib/pcLink";
import { connectWays, daysText, FORGET_AFTER_MS, maskMac, osText, mergePcs, othersText, pcHost, pcTitle, seenText, toKnown, type KnownPc, type NetPc } from "../lib/netPcs";

const KEY = "adminops.netpcs";
type Store = Record<string, KnownPc[]>;
function readStore(): Store {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? "{}");
    return v && typeof v === "object" ? (v as Store) : {};
  } catch {
    return {};
  }
}
function writeStore(net: string, pcs: KnownPc[]) {
  try {
    localStorage.setItem(KEY, JSON.stringify({ ...readStore(), [net]: pcs }));
    localStorage.setItem(`${KEY}.last`, net);
  } catch {
    /* sin almacenamiento */
  }
}
const lastNet = () => {
  try {
    return localStorage.getItem(`${KEY}.last`) ?? "";
  } catch {
    return "";
  }
};

const RDP_OPTIONS = { fullscreen: false, multimon: false, clipboard: true, drives: false, printers: false, audio: true };
const idOf = (p: NetPc) => p.mac || `ip-${p.ip}`;

export function NetPCs({ onNavigate }: { onNavigate: (page: PageId, focus?: string | null) => void }) {
  const toast = useToast();
  const [net, setNet] = useState(lastNet);
  const [pcs, setPcs] = useState<NetPc[]>(() => mergePcs(readStore()[lastNet()] ?? [], [], Date.now()));
  const [found, setFound] = useState<LanDevice[] | null>(null);
  const [scanning, setScanning] = useState<string | null>(null);
  const [error, setError] = useState("");
  /** Lo que cada equipo contó de sí mismo por la administración remota, por su nombre o dirección. */
  const [remote, setRemote] = useState<Record<string, Station>>({});
  const [reading, setReading] = useState(false);
  const [tools, setTools] = useState<RemoteTool[]>([]);
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState<Record<string, string>>({});
  const [menu, setMenu] = useState<{ id: string; kind: "connect" | "more" } | null>(null);
  const [detail, setDetail] = useState<NetPc | null>(null);
  const [message, setMessage] = useState<NetPc | null>(null);
  const [restart, setRestart] = useState<NetPc | null>(null);
  /** Los equipos enlazados con AdminOps: se administran sin entrar en su pantalla. */
  const [links, setLinks] = useState<PcLink[]>([]);
  const [pairing, setPairing] = useState<NetPc | null>(null);
  const [managing, setManaging] = useState<NetPc | null>(null);
  /** Cómo está cada enlazado, contado por él mismo: no hace falta administración a distancia de Windows. */
  const board = useBoard();
  const jobs = useLinkJobs();
  /** Un enlazado que no salió en la búsqueda (otra subred, o no contesta al sondeo) pero se administra igual. */
  const [managingRow, setManagingRow] = useState<BoardRow | null>(null);
  const loadLinks = useCallback(() => linkApi.status().then((s) => alive.current && setLinks(s.links), () => {}), []);
  const run = useRef("");
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  /** Pregunta a los equipos encendidos cómo están (Windows, sesión, espacio…); cada uno aparece en cuanto responde. */
  const readRemote = useCallback(async (list: NetPc[]) => {
    const hosts = list.filter((p) => p.online).map(pcHost);
    if (!hosts.length) return;
    const id = `netpcs-${Date.now()}`;
    run.current = id;
    setReading(true);
    const off = await listen<StationProgress>("stations-progress", ({ payload }) => {
      if (payload.run === id && alive.current) setRemote((r) => ({ ...r, [payload.station.host]: payload.station }));
    }).catch(() => () => {});
    try {
      const all = await stationsApi.checkStream(hosts.slice(0, 100), true, id);
      if (alive.current && run.current === id) setRemote((r) => ({ ...r, ...Object.fromEntries(all.map((s) => [s.host, s])) }));
    } catch (e) {
      if (alive.current) toast("error", String(e));
    } finally {
      off();
      if (alive.current && run.current === id) setReading(false);
    }
  }, [toast]);

  const scan = useCallback(async () => {
    setScanning("Buscando equipos en la red…");
    setError("");
    try {
      const s = await lanApi.scan();
      if (!alive.current) return;
      const known = readStore()[s.key] ?? [];
      const show = (devices: LanDevice[]) => {
        const next = mergePcs(known, devices, Date.now());
        setNet(s.key);
        setFound(devices);
        setPcs(next);
        writeStore(s.key, toKnown(next));
        return next;
      };
      show(s.devices);
      setScanning("Reconociendo cada equipo…");
      // La identificación dice cuáles son ordenadores de verdad: sin ella, un PC sin nombre parece «desconocido».
      const named = await lanApi.identify(s.key, s.devices).catch(() => s.devices);
      if (!alive.current) return;
      const next = show(named);
      setScanning(null);
      void readRemote(next);
    } catch (e) {
      if (!alive.current) return;
      setError(String(e));
      setScanning(null);
    }
  }, [readRemote]);

  useEffect(() => {
    void scan();
    remoteApi.tools().then((t) => alive.current && setTools(t), () => {});
    void loadLinks();
    // Si quitan el enlace desde el otro equipo, la insignia se va sola.
    const off = listen("link://changed", () => {
      void loadLinks();
      void board.refresh();
    });
    return () => void off.then((f) => f(), () => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps -- una búsqueda al abrir; después, con el botón
  }, []);

  const info = (p: NetPc) => remote[pcHost(p)] ?? remote[p.ip] ?? null;
  const setAlias = async (p: NetPc, alias: string) => {
    try {
      if (p.mac && net) await lanApi.setAlias(net, p.mac, alias);
      setPcs((list) => {
        const next = list.map((x) => (idOf(x) === idOf(p) ? { ...x, alias } : x));
        if (net) writeStore(net, toKnown(next));
        return next;
      });
      setDetail((d) => (d && idOf(d) === idOf(p) ? { ...d, alias } : d));
      toast("ok", alias ? `Apodo guardado: «${alias}».` : "Apodo quitado.");
    } catch (e) {
      toast("error", String(e));
    }
  };

  const act = async (p: NetPc, action: StationAction, doing: string, text?: string) => {
    const id = idOf(p);
    setBusy((b) => ({ ...b, [id]: doing }));
    try {
      const [r] = await stationsApi.act([pcHost(p)], action, text);
      if (!r) throw new Error("El equipo no respondió.");
      toast(r.ok ? "ok" : "error", `${pcTitle(p)}: ${r.detail}`);
      if (r.ok && (action === "freeSpace" || action === "restart")) void readRemote([p]);
    } catch (e) {
      toast("error", `${pcTitle(p)}: ${e}`);
    } finally {
      setBusy((b) => {
        const { [id]: _done, ...rest } = b;
        return rest;
      });
    }
  };

  const connect = async (p: NetPc, way: string) => {
    setMenu(null);
    try {
      if (way === "rdp") await remoteApi.connectRdp(pcHost(p), "", RDP_OPTIONS);
      else if (way === "msra") await officeApi.remoteAssistance();
      else await remoteApi.openTool(way);
    } catch (e) {
      toast("error", String(e));
    }
  };
  const wake = (p: NetPc) => {
    setMenu(null);
    officeApi.wake(p.mac).then(
      () => toast("ok", `Señal de encendido enviada a ${pcTitle(p)}. Si está preparado para encenderse por la red, arranca en un minuto.`),
      (e) => toast("error", String(e)),
    );
  };

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = q ? pcs.filter((p) => `${p.alias} ${p.name} ${p.ip} ${p.os} ${p.maker} ${info(p)?.remote?.user ?? ""}`.toLowerCase().includes(q)) : pcs;
    // Los enlazados, delante: son los que se administran.
    const linked = (p: NetPc) => Number(!p.thisPc && !!linkFor(p, links));
    return [...list].sort((a, b) => linked(b) - linked(a));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `info` solo lee `remote`
  }, [pcs, query, remote, links]);
  const rowOf = (l: PcLink | null) => (l ? (board.rows?.find((r) => r.id === l.id) ?? null) : null);
  /** Los enlazados que la búsqueda no encontró: siguen aquí, con lo que se sabe de ellos. */
  const missing = useMemo(() => {
    const seen = new Set(pcs.filter((p) => !p.thisPc).map((p) => linkFor(p, links)?.id));
    const q = query.trim().toLowerCase();
    return (board.rows ?? []).filter((r) => !seen.has(r.id) && (!q || `${r.name} ${r.ip}`.toLowerCase().includes(q)));
  }, [pcs, links, board.rows, query]);
  const quickClean = (row: BoardRow) => {
    const parts = CLEAN_PARTS.filter((c) => c.on && (!c.admin || row.status?.elevated)).map((c) => c.id);
    void runJob<CleanResult>({ id: row.id, name: row.name, ip: row.ip }, "clean", "", "limpieza", { do: "clean", parts }, cleanSummary).then(() => board.refresh(), () => {});
  };
  const on = pcs.filter((p) => p.online).length;
  const managed = pcs.filter((p) => info(p)?.remote).length;
  const others = found ? othersText(found) : "";

  return (
    <div className="mx-auto flex max-w-(--page-max) flex-col gap-4 px-8 py-6" onClick={() => menu && setMenu(null)}>
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative min-w-56 flex-1">
          <Search size={14} className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-mute" />
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Buscar por nombre, apodo, dirección o persona…" aria-label="Buscar un equipo" className={`${inputClass} w-full pl-8`} />
        </div>
        <span className="text-xs text-mute" role="status">
          {scanning ?? (pcs.length ? `${pcs.length === 1 ? "1 equipo" : `${pcs.length} equipos`} · ${on} ${on === 1 ? "encendido" : "encendidos"}${reading ? " · preguntando a cada uno…" : ` · ${managed} con administración a distancia`}` : "")}
        </span>
        <Button kind="secondary" onClick={() => void scan()} disabled={scanning !== null}>
          {scanning ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />} Buscar equipos
        </Button>
      </div>

      {error && (
        <Card className="flex items-center gap-3 border-warn/40 p-4 text-sm text-warn">
          <TriangleAlert size={16} className="shrink-0" /> No se pudo buscar en la red: {error}
        </Card>
      )}

      {!pcs.length && !scanning && !error && (
        <EmptyState icon={<Monitor size={28} strokeWidth={1.4} />} title="No se ha encontrado ningún equipo en esta red">
          Comprueba que estás en la red de la oficina y pulsa «Buscar equipos». Los equipos apagados no responden.
        </EmptyState>
      )}

      <div className="grid gap-3 lg:grid-cols-2">
        {shown.map((p) => {
          const id = idOf(p);
          const st = info(p);
          const r = st?.remote ?? null;
          const doing = busy[id];
          const low = r?.freeGb != null && r.totalGb ? r.freeGb / r.totalGb < 0.1 : false;
          const ways = connectWays(p, tools);
          const link = p.thisPc ? null : linkFor(p, links);
          const row = rowOf(link);
          /** Contesta por el enlace: sus datos valen aunque Windows no deje leerlo a distancia. */
          const live = row?.state === "ok" ? row.status : null;
          const cleaning = !!link && lastJob(jobs, link.id, "clean")?.state === "running";
          const Icon = p.laptop ? Laptop : Monitor;
          return (
            <Card key={id} className={`relative space-y-3 p-4 ${p.online ? "" : "opacity-70"}`}>
              <div className="flex items-start gap-3">
                <span className={`grid size-10 shrink-0 place-items-center rounded-lg ${p.online ? "bg-neon/10 text-neon" : "bg-panel-2 text-mute"}`}>
                  <Icon size={20} strokeWidth={1.6} />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                    <button type="button" className="truncate text-[15px] font-semibold text-ink hover:underline" onClick={() => setDetail(p)} title="Ver cómo está este equipo">
                      {pcTitle(p)}
                    </button>
                    {p.thisPc && <span className="rounded-full border border-neon/40 px-2 py-px text-[10.5px] text-neon">este equipo</span>}
                    {link && (
                      <span className="flex items-center gap-1 rounded-full border border-neon/40 px-2 py-px text-[10.5px] text-neon" title="Enlazado con AdminOps: se administra desde aquí sin entrar en su pantalla">
                        <Link2 size={10} /> enlazado
                      </span>
                    )}
                    <span className={`flex items-center gap-1 text-[11px] ${p.online ? "text-ok" : "text-mute"}`}>
                      <span className={`size-1.5 rounded-full ${p.online ? "bg-ok" : "bg-mute"}`} /> {p.online ? "encendido" : `apagado · visto ${seenText(p.lastSeen, Date.now(), false)}`}
                    </span>
                  </div>
                  <div className="truncate text-xs text-dim">
                    {[p.alias.trim() && p.name, p.ip, osText(r?.os || p.os), p.maker].filter(Boolean).join(" · ")}
                  </div>
                </div>
              </div>

              {live ? (
                <StatusFacts status={live} cols={3} />
              ) : p.online &&
                (r ? (
                  <div className="grid grid-cols-3 gap-2 text-xs">
                    <div className="min-w-0">
                      <div className="text-mute">Sesión</div>
                      <div className="truncate text-ink" title={r.user || undefined}>
                        {r.user ? r.user.split(/[\\/]/).pop() : "nadie"}
                      </div>
                    </div>
                    <div>
                      <div className="text-mute">Espacio libre</div>
                      <div className={low ? "font-medium text-bad" : "text-ink"}>{r.freeGb != null ? `${Math.round(r.freeGb).toLocaleString("es")} GB` : "—"}</div>
                    </div>
                    <div>
                      <div className="text-mute">Sin reiniciar</div>
                      <div className={r.bootDays != null && r.bootDays >= 30 ? "text-warn" : "text-ink"}>{r.bootDays != null ? daysText(r.bootDays) : "—"}</div>
                    </div>
                  </div>
                ) : st ? (
                  <button type="button" onClick={() => onNavigate("remote")} title={st.remoteError || undefined} className="flex w-full items-center gap-2 rounded-md border border-line bg-panel px-2.5 py-1.5 text-left text-xs text-dim hover:border-line-2">
                    <TriangleAlert size={13} className="shrink-0 text-warn" />
                    <span className="min-w-0 flex-1">No deja administrarlo a distancia. En ese equipo: Acceso remoto → «Dejar este equipo listo».</span>
                  </button>
                ) : (
                  <div className="flex items-center gap-2 text-xs text-mute">
                    <Loader2 size={12} className="animate-spin" /> Preguntándole cómo está…
                  </div>
                ))}

              {live?.help && (
                <button type="button" onClick={() => onNavigate("stations", "linked")} title="Verlo en Enlazados y marcarlo como visto" className="flex w-full items-center gap-2 rounded-md border border-warn/40 bg-warn/5 px-2.5 py-1.5 text-left text-xs text-warn">
                  <Hand size={13} className="shrink-0" />
                  <span className="min-w-0 flex-1 truncate">
                    {live.help.user} pide ayuda: «{live.help.text}» · {agoText(live.help.when)}
                  </span>
                </button>
              )}
              {row && row.state !== "ok" && (
                <div className="flex flex-wrap items-center gap-2 rounded-md border border-line bg-panel px-2.5 py-1.5 text-xs text-dim">
                  <TriangleAlert size={13} className="shrink-0 text-warn" />
                  <span className="min-w-0 flex-1">El enlace no contesta. {row.why}</span>
                  <AwayActions row={row} wake={false} onChanged={(watched) => board.patch(row.id, { watched })} />
                </div>
              )}

              <div className="flex flex-wrap items-center gap-2">
                {p.online ? (
                  <>
                    {/* El clic no sube: fuera de los menús, cualquier clic los cierra. */}
                    <div className="relative" onClick={(e) => e.stopPropagation()}>
                      <Button size="sm" disabled={p.thisPc} onClick={() => setMenu(menu?.id === id && menu.kind === "connect" ? null : { id, kind: "connect" })}>
                        <ScreenShare size={13} /> Conectar
                      </Button>
                      {menu?.id === id && menu.kind === "connect" && (
                        <div className="absolute top-full left-0 z-20 mt-1 w-80 rounded-lg border border-line-2 bg-panel p-1 shadow-elev-3" onClick={(e) => e.stopPropagation()}>
                          {ways.map((w) => (
                            <button key={w.id} type="button" disabled={w.off} onClick={() => void connect(p, w.id)} className="flex w-full items-start gap-2 rounded-md px-2.5 py-2 text-left hover:bg-panel-2 disabled:opacity-55 disabled:hover:bg-transparent">
                              <span className="min-w-0 flex-1">
                                <span className="block text-sm text-ink">{w.label}</span>
                                <span className="block text-xs leading-snug text-mute">{w.note}</span>
                              </span>
                              {w.recommended && <span className="mt-0.5 shrink-0 rounded-full border border-ok/40 px-1.5 py-px text-[10.5px] text-ok">recomendado</span>}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                    {live && row ? (
                      <Button size="sm" kind="secondary" disabled={cleaning} onClick={() => quickClean(row)} title="Limpia por el enlace lo de siempre (temporales, papelera, cachés). No cierra nada; lo ves avanzar abajo.">
                        {cleaning ? <Loader2 size={13} className="animate-spin" /> : <Brush size={13} />} {cleaning ? "Limpiando…" : "Limpiar"}
                      </Button>
                    ) : (
                      <Button size="sm" kind="secondary" disabled={!r || !!doing} onClick={() => void act(p, "freeSpace", "Limpiando…")} title={r ? "Borra archivos temporales de más de dos días. No cierra nada." : "Hace falta administración a distancia en ese equipo, o enlazarlo con AdminOps"}>
                        {doing === "Limpiando…" ? <Loader2 size={13} className="animate-spin" /> : <Brush size={13} />} Limpiar
                      </Button>
                    )}
                    {link && (
                      <Button size="sm" kind="secondary" onClick={() => setManaging(p)} title="Limpiar a fondo, instalar programas, cambiar ajustes, avisar y mandar archivos">
                        <Link2 size={13} /> Administrar
                      </Button>
                    )}
                  </>
                ) : (
                  <Button size="sm" kind="secondary" disabled={!p.mac} onClick={() => wake(p)} title="Manda la señal de encendido por la red (Wake-on-LAN)">
                    <Power size={13} /> Encender
                  </Button>
                )}
                {doing && doing !== "Limpiando…" && (
                  <span className="flex items-center gap-1.5 text-xs text-mute">
                    <Loader2 size={12} className="animate-spin" /> {doing}
                  </span>
                )}
                <div className="relative ml-auto">
                  <button
                    type="button"
                    aria-label={`Más acciones para ${pcTitle(p)}`}
                    title="Más acciones"
                    className="grid size-8 place-items-center rounded-md text-mute hover:bg-panel-2 hover:text-ink"
                    onClick={(e) => {
                      e.stopPropagation();
                      setMenu(menu?.id === id && menu.kind === "more" ? null : { id, kind: "more" });
                    }}
                  >
                    <MoreHorizontal size={16} />
                  </button>
                  {menu?.id === id && menu.kind === "more" && (
                    <div className="absolute top-full right-0 z-20 mt-1 w-60 rounded-lg border border-line-2 bg-panel p-1 text-sm shadow-elev-3" onClick={(e) => e.stopPropagation()}>
                      {(
                        [
                          [Stethoscope, "Ver cómo está", () => setDetail(p), false],
                          [Pencil, "Ponerle un apodo", () => setDetail(p), false],
                          [MessageSquare, "Enviar un mensaje", () => setMessage(p), !p.online || p.thisPc],
                          [RotateCcw, "Reiniciar (avisa 2 minutos)", () => setRestart(p), !r || p.thisPc],
                          [Power, "Encender por la red", () => wake(p), p.online || !p.mac],
                          link ? ([Link2, "Administrar con AdminOps", () => setManaging(p), !p.online] as const) : ([Link2, "Enlazar con AdminOps…", () => setPairing(p), !p.online || p.thisPc] as const),
                        ] as const
                      ).map(([I, label, go, off]) => (
                        <button
                          key={label}
                          type="button"
                          disabled={off}
                          onClick={() => {
                            setMenu(null);
                            go();
                          }}
                          className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-ink hover:bg-panel-2 disabled:opacity-45 disabled:hover:bg-transparent"
                        >
                          <I size={14} className="text-dim" /> {label}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </Card>
          );
        })}
      </div>

      {missing.length > 0 && (
        <div className="space-y-2">
          <h3 className="text-sm font-semibold text-ink">Enlazados que no han salido en esta búsqueda</h3>
          <div className="grid gap-3 lg:grid-cols-2">
            {missing.map((row) => {
              const ok = row.state === "ok" && row.status;
              return (
                <Card key={row.id} className={`space-y-3 p-4 ${ok ? "" : "opacity-80"}`}>
                  <div className="flex items-start gap-3">
                    <span className={`grid size-10 shrink-0 place-items-center rounded-lg ${ok ? "bg-neon/10 text-neon" : "bg-panel-2 text-mute"}`}>
                      <Monitor size={20} strokeWidth={1.6} />
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                        <span className="truncate text-[15px] font-semibold text-ink">{row.name}</span>
                        <span className="flex items-center gap-1 rounded-full border border-neon/40 px-2 py-px text-[10.5px] text-neon">
                          <Link2 size={10} /> enlazado
                        </span>
                        <span className={`flex items-center gap-1 text-[11px] ${ok ? "text-ok" : "text-mute"}`}>
                          <span className={`size-1.5 rounded-full ${ok ? "bg-ok" : "bg-mute"}`} /> {ok ? "contesta por el enlace" : `sin respuesta · contestó ${agoText(row.seen)}`}
                        </span>
                      </div>
                      <div className="truncate text-xs text-dim">{[row.ip, row.status?.os].filter(Boolean).join(" · ")}</div>
                    </div>
                  </div>
                  {ok ? <StatusFacts status={row.status!} cols={3} /> : <p className="text-xs text-dim">{row.why}</p>}
                  <div className="flex flex-wrap items-center gap-2">
                    {ok ? (
                      <Button size="sm" kind="secondary" onClick={() => setManagingRow(row)}>
                        <Link2 size={13} /> Administrar
                      </Button>
                    ) : (
                      <AwayActions row={row} onChanged={(watched) => board.patch(row.id, { watched })} />
                    )}
                  </div>
                </Card>
              );
            })}
          </div>
        </div>
      )}

      {(others || pcs.some((p) => !p.online)) && (
        <p className="text-xs text-mute">
          {others && (
            <>
              También hay {others} en la red:{" "}
              <button type="button" className="text-neon hover:underline" onClick={() => onNavigate("devices")}>
                verlos en Red › Dispositivos
              </button>
              .{" "}
            </>
          )}
          {pcs.some((p) => !p.online) && `Los equipos apagados se recuerdan ${Math.round(FORGET_AFTER_MS / 86_400_000)} días por su tarjeta de red, aunque cambien de dirección.`}
        </p>
      )}

      {detail && <PcDetail pc={pcs.find((x) => idOf(x) === idOf(detail)) ?? detail} station={info(detail)} onClose={() => setDetail(null)} onAlias={(a) => void setAlias(detail, a)} onAct={(action, doing) => void act(detail, action, doing)} />}
      {message && (
        <MessageDialog
          pc={message}
          onClose={() => setMessage(null)}
          onSend={(text) => {
            const p = message;
            setMessage(null);
            void act(p, "message", "Enviando el mensaje…", text);
          }}
        />
      )}
      {pairing && (
        <PairDialog
          title={pcTitle(pairing)}
          ip={pairing.ip}
          onClose={() => setPairing(null)}
          onLinked={() => {
            const p = pairing;
            setPairing(null);
            void loadLinks().then(() => alive.current && setManaging(p));
          }}
        />
      )}
      {managing &&
        (() => {
          const l = linkFor(managing, links);
          return (
            l && (
              <ManageDialog
                title={pcTitle(managing)}
                ip={rowOf(l)?.ip || managing.ip}
                link={l}
                onClose={() => {
                  setManaging(null);
                  void board.refresh();
                }}
                onUnlinked={() => {
                  setManaging(null);
                  void loadLinks();
                }}
              />
            )
          );
        })()}
      {managingRow &&
        (() => {
          const l = links.find((x) => x.id === managingRow.id && x.role === "managed");
          return (
            l && (
              <ManageDialog
                title={managingRow.name}
                ip={managingRow.ip}
                link={l}
                onClose={() => {
                  setManagingRow(null);
                  void board.refresh();
                }}
                onUnlinked={() => {
                  setManagingRow(null);
                  void loadLinks();
                }}
              />
            )
          );
        })()}
      {restart && (
        <Modal
          title={`Reiniciar ${pcTitle(restart)}`}
          onClose={() => setRestart(null)}
          footer={
            <>
              <Button kind="ghost" onClick={() => setRestart(null)}>
                Cancelar
              </Button>
              <Button
                onClick={() => {
                  const p = restart;
                  setRestart(null);
                  void act(p, "restart", "Pidiendo el reinicio…");
                }}
              >
                Reiniciar en 2 minutos
              </Button>
            </>
          }
        >
          <p className="text-sm text-dim">
            A quien esté usando el equipo le sale el aviso de Windows y tiene dos minutos para guardar su trabajo.
            {info(restart)?.remote?.user ? ` Ahora mismo tiene la sesión abierta ${info(restart)?.remote?.user.split(/[\\/]/).pop()}.` : ""}
          </p>
        </Modal>
      )}
    </div>
  );
}

/** Un equipo por dentro: quién es (apodo, marca, Windows, tarjeta de red) y cómo está, sin entrar en su pantalla. */
function PcDetail({ pc, station, onClose, onAlias, onAct }: { pc: NetPc; station: Station | null; onClose: () => void; onAlias: (alias: string) => void; onAct: (action: StationAction, doing: string) => void }) {
  const [alias, setAlias] = useState(pc.alias);
  const [review, setReview] = useState<StationReview | null>(null);
  const [error, setError] = useState("");
  const host = pcHost(pc);
  useEffect(() => {
    if (!pc.online) return;
    let live = true;
    stationsApi.review(host).then(
      (r) => live && setReview(r),
      (e) => live && setError(String(e)),
    );
    return () => {
      live = false;
    };
  }, [host, pc.online]);
  const r = review?.station.remote ?? station?.remote ?? null;
  const facts: [string, string][] = [
    ["Nombre en la red", pc.name || "—"],
    ["Dirección", pc.ip],
    ["Marca y modelo", pc.maker || "—"],
    ["Windows", osText(r?.os || pc.os) || "—"],
    ["Sesión abierta", r ? (r.user ? (r.user.split(/[\\/]/).pop() ?? "") : "nadie") : "—"],
    ["Tarjeta de red", pc.mac ? maskMac(pc.mac) : "—"],
    ["Visto por última vez", seenText(pc.lastSeen, Date.now(), pc.online)],
  ];
  const tile = (label: string, value: string, note: string, tone: "" | "warn" | "bad", bar?: number) => (
    <div key={label} className="rounded-lg border border-line bg-panel p-3">
      <div className="text-xs text-mute">{label}</div>
      <div className={`text-base font-semibold ${tone === "bad" ? "text-bad" : tone === "warn" ? "text-warn" : "text-ink"}`}>{value}</div>
      {bar != null && (
        <div className="mt-1.5">
          <Bar value={bar} color={tone === "bad" ? "var(--color-bad)" : tone === "warn" ? "var(--color-warn)" : "var(--color-ok)"} />
        </div>
      )}
      <div className="mt-1 text-[11px] text-dim">{note}</div>
    </div>
  );
  const usedPct = r?.freeGb != null && r.totalGb ? 100 - (r.freeGb / r.totalGb) * 100 : null;
  const mem = review?.memUsedPct ?? null;
  return (
    <Modal title={pcTitle(pc)} onClose={onClose} width="w-[640px]">
      <div className="space-y-4">
        <form
          className="flex items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            onAlias(alias.trim());
          }}
        >
          <label className="min-w-0 flex-1 text-xs text-mute">
            Apodo
            <input value={alias} onChange={(e) => setAlias(e.target.value.slice(0, 40))} placeholder="Por ejemplo: Caja de la entrada" className={`${inputClass} mt-1 w-full`} disabled={!pc.mac} />
          </label>
          <Button kind="secondary" disabled={!pc.mac || alias.trim() === pc.alias.trim()}>
            <Check size={13} /> Guardar
          </Button>
        </form>
        <dl className="grid grid-cols-2 gap-x-6 gap-y-1.5 text-sm">
          {facts.map(([k, v]) => (
            <div key={k} className="flex min-w-0 items-baseline justify-between gap-3 border-b border-line/50 py-1">
              <dt className="shrink-0 text-xs text-mute">{k}</dt>
              <dd className="truncate text-ink select-text" title={v}>
                {v}
              </dd>
            </div>
          ))}
        </dl>
        <p className="text-[11px] text-mute">{pc.mac ? "Se reconoce por su tarjeta de red, aunque el router le cambie la dirección." : "Sin tarjeta de red a la vista no se puede recordar: solo sale mientras responde."}</p>

        {pc.online && (
          <div className="space-y-3 border-t border-line pt-3">
            <h4 className="text-sm font-semibold">Cómo está</h4>
            {!review && !error && (
              <div className="flex items-center gap-2 text-sm text-mute">
                <Loader2 size={14} className="animate-spin" /> Leyendo el equipo a distancia…
              </div>
            )}
            {error && !r && <p className="text-sm text-warn">No deja leerlo a distancia. En ese equipo: Acceso remoto → «Dejar este equipo listo». ({error})</p>}
            {r && (
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                {tile("Memoria", mem != null ? `${Math.round(mem)} %` : "—", mem == null ? "sin dato" : mem >= 90 ? "casi llena" : mem >= 80 ? "bastante ocupada" : "con margen", mem != null && mem >= 90 ? "bad" : mem != null && mem >= 80 ? "warn" : "", mem ?? undefined)}
                {tile("Disco C:", r.freeGb != null ? `${Math.round(r.freeGb).toLocaleString("es")} GB libres` : "—", usedPct == null ? "sin dato" : usedPct >= 90 ? "hay que limpiar" : usedPct >= 80 ? "va justo" : "de sobra", usedPct != null && usedPct >= 90 ? "bad" : usedPct != null && usedPct >= 80 ? "warn" : "", usedPct ?? undefined)}
                {tile("Sin reiniciar", r.bootDays != null ? daysText(r.bootDays) : "—", r.pendingReboot ? "Windows pide reiniciar" : r.bootDays != null && r.bootDays >= 30 ? "conviene reiniciar" : "bien", r.pendingReboot || (r.bootDays != null && r.bootDays >= 30) ? "warn" : "")}
                {tile("Antivirus", r.antivirus || "—", r.avOk == null ? "sin dato" : r.avOk ? "al día" : "desactualizado o apagado", r.avOk === false ? "bad" : "")}
              </div>
            )}
            {review && review.issues.length > 0 && (
              <div className="space-y-1.5">
                <h4 className="text-sm font-semibold">Lo que conviene hacer</h4>
                {review.issues.map((i) => (
                  <div key={i.text} className="flex items-center gap-3 rounded-lg border border-line bg-panel px-3 py-2">
                    <span className={`size-2 shrink-0 rounded-full ${i.level === "bad" ? "bg-bad" : i.level === "warn" ? "bg-warn" : "bg-ok"}`} />
                    <span className="min-w-0 flex-1 text-sm text-ink">{i.text}</span>
                    {i.fix ? (
                      <Button size="sm" kind="secondary" onClick={() => onAct(i.fix as StationAction, "Arreglando…")}>
                        {FIX_LABEL[i.fix] ?? "Arreglar"}
                      </Button>
                    ) : (
                      i.level === "ok" && <span className="text-xs text-ok">bien</span>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </Modal>
  );
}

const FIX_LABEL: Partial<Record<StationAction, string>> = { freeSpace: "Limpiar", restart: "Reiniciar", clearQueue: "Vaciar la cola", spooler: "Reiniciar la impresión", defender: "Actualizar el antivirus", gpupdate: "Actualizar directivas" };

function MessageDialog({ pc, onClose, onSend }: { pc: NetPc; onClose: () => void; onSend: (text: string) => void }) {
  const [text, setText] = useState("");
  return (
    <Modal
      title={`Mensaje para ${pcTitle(pc)}`}
      onClose={onClose}
      footer={
        <>
          <Button kind="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button disabled={!text.trim()} onClick={() => onSend(text.trim())}>
            Enviar
          </Button>
        </>
      }
    >
      <p className="mb-2 text-xs text-mute">Le sale en una ventana de Windows a quien tenga la sesión abierta en ese equipo.</p>
      <textarea autoFocus value={text} onChange={(e) => setText(e.target.value.slice(0, 250))} rows={3} placeholder="Voy a reiniciar tu equipo en 10 minutos: guarda lo que tengas abierto." className={`${inputClass} w-full resize-none`} />
    </Modal>
  );
}
