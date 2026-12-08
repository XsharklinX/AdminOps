import { Ban, CheckCircle2, Printer, ShieldCheck, Download, Loader2, MessageSquare, Monitor, MonitorPlay, Play, RefreshCcw, RotateCw, Save, ScanSearch, Trash2, XCircle } from "lucide-react";
import { listen } from "@tauri-apps/api/event";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useConfirm, useToast } from "../components/feedback";
import { Button, Card, inputClass, Modal } from "../components/ui";
import { logQuietly, libraryApi, officeApi, remoteApi, stationsApi, type Station, type StationAction, type StationActionResult, type StationList, type StationProgress } from "../lib/api";
import { failed, SEVERITY_ORDER, SEVERITY_LABEL, severityOf, sortBySeverity, type Severity } from "../lib/stationSeverity";
import { DataTable } from "../components/DataTable";
import { Copyable } from "../components/Copyable";
import { HoverCard } from "../components/HoverCard";
import { usePageMemory } from "../lib/pageMemory";
import { publishBadge } from "../lib/machineState";
import { navKey } from "../lib/sections";

const ACTION_LABEL: Record<StationAction, string> = {
  restart: "Reiniciar",
  cancelRestart: "Cancelar reinicio",
  gpupdate: "Actualizar directivas",
  message: "Enviar mensaje",
  spooler: "Reiniciar la cola de impresión",
  defender: "Actualizar Defender",
  clearQueue: "Vaciar la cola de impresión",
  freeSpace: "Liberar espacio",
};

const SEVERITY_DOT: Record<Severity, string> = { offline: "bg-bad", disk: "bg-bad", security: "bg-warn", reboot: "bg-warn", space: "bg-warn", other: "bg-warn", ok: "bg-ok" };

/** Pone el resultado de un equipo en la lista: sustituye al anterior del mismo nombre o se añade. */
const withStation = (list: Station[], s: Station): Station[] => {
  const i = list.findIndex((x) => x.host.toLowerCase() === s.host.toLowerCase());
  if (i < 0) return [...list, s];
  const n = [...list];
  n[i] = s;
  return n;
};

/** Más ventanas de Escritorio remoto que esto a la vez es inmanejable. */
const MAX_RDP = 6;

const PORTS: Record<number, string> = { 3389: "Escritorio remoto", 445: "Carpetas", 5985: "WinRM" };

const parseHosts = (text: string) => [...new Set(text.split(/[\s,;]+/).map((h) => h.trim()).filter(Boolean))];
const days = (d: number | null | undefined) => (d == null ? "—" : `${Math.floor(d)} d`);

/** Comprobar puestos: qué equipos de una lista responden y cuáles necesitan atención. */
export function Stations() {
  const [lists, setLists] = useState<StationList[]>([]);
  const [current, setCurrent] = useState<StationList | null>(null);
  const [text, setText] = useState("");
  const [name, setName] = useState("");
  const [results, setResults] = useState<Station[] | null>(null);
  const [busy, setBusy] = useState<"quick" | "deep" | null>(null);
  // Cuántos equipos han terminado en la comprobación en marcha.
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const run = useRef("");
  const lastDeep = useRef(false);
  const [onlyIssues, setOnlyIssues] = usePageMemory("onlyIssues", false);
  // Puestos marcados para actuar sobre ellos a la vez.
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [acting, setActing] = useState<StationAction | null>(null);
  const [outcome, setOutcome] = useState<{ action: StationAction; results: StationActionResult[] } | null>(null);
  const [asking, setAsking] = useState<StationAction | null>(null);
  const [msg, setMsg] = useState("");
  const toast = useToast();
  const { confirm, dialog } = useConfirm();

  const load = useCallback(() => libraryApi.list("stations").then(setLists).catch(logQuietly("Stations")), []);
  useEffect(() => {
    void load();
  }, [load]);

  const hosts = useMemo(() => parseHosts(text), [text]);

  const open = (l: StationList) => {
    setCurrent(l);
    setName(l.name);
    setText(l.hosts.join("\n"));
    setResults(null);
  };

  const save = async () => {
    if (!name.trim() || !hosts.length) return toast("error", "Pon un nombre y al menos un equipo.");
    try {
      const saved = await libraryApi.save("stations", { id: current?.id ?? "", name: name.trim(), hosts });
      setCurrent(saved);
      toast("ok", "Lista guardada.");
      void load();
    } catch (e) {
      toast("error", String(e));
    }
  };

  const remove = async (l: StationList) => {
    if (!(await confirm({ title: "Borrar lista", body: `Se borrará la lista «${l.name}».`, confirmLabel: "Borrar", danger: true }))) return;
    await libraryApi.remove("stations", l.id).catch((e) => toast("error", String(e)));
    if (current?.id === l.id) setCurrent(null);
    void load();
  };

  /** Comprueba los equipos de la lista (o solo `only`) y los va pintando según terminan. */
  const check = async (deep: boolean, only?: string[]) => {
    const list = only ?? hosts;
    if (!list.length) return toast("error", "Escribe los equipos: nombres o IP, uno por línea.");
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    run.current = id;
    lastDeep.current = deep;
    setBusy(deep ? "deep" : "quick");
    setProgress({ done: 0, total: list.length });
    if (!only) {
      setResults([]);
      setPicked(new Set());
    }
    const off = await listen<StationProgress>("stations-progress", ({ payload }) => {
      if (payload.run !== run.current) return;
      setProgress({ done: payload.done, total: payload.total });
      setResults((prev) => withStation(prev ?? [], payload.station));
    });
    try {
      const final = await stationsApi.checkStream(list, deep, id);
      setResults((prev) => (only ? final.reduce(withStation, prev ?? []) : final));
    } catch (e) {
      toast("error", String(e));
    } finally {
      off();
      setBusy(null);
      setProgress(null);
    }
  };

  // Los que no respondieron en la última comprobación se cuentan en la columna de áreas (el número de «Remoto»).
  useEffect(() => {
    if (!results || busy) return;
    const n = results.filter((r) => !r.online).length;
    publishBadge(navKey("stations"), n ? { tone: "warn", text: String(n), title: `${n} ${n === 1 ? "puesto no respondió" : "puestos no respondieron"} en la última comprobación` } : null);
  }, [results, busy]);

  const sorted = useMemo(() => sortBySeverity(results ?? []), [results]);
  const toRecheck = useMemo(() => failed(results ?? []), [results]);
  const shown = sorted.filter((r) => !onlyIssues || !r.online || r.warnings.length > 0);
  const online = (results ?? []).filter((r) => r.online).length;
  const issues = (results ?? []).filter((r) => r.warnings.length > 0).length;

  const exportCsv = () => {
    const rows = [
      ["Equipo", "IP", "Responde", "ms", "Puertos", "Windows", "Usuario", "Libre GB", "Días sin reiniciar", "Días sin actualizar", "Avisos"],
      ...(results ?? []).map((r) => [
        r.host,
        r.ip,
        r.online ? "Sí" : "No",
        r.ms?.toString() ?? "",
        r.ports.map((p) => PORTS[p] ?? p).join(", "),
        r.remote?.os ?? "",
        r.remote?.user ?? "",
        r.remote?.freeGb != null ? r.remote.freeGb.toFixed(1) : "",
        r.remote?.bootDays != null ? Math.floor(r.remote.bootDays).toString() : "",
        r.remote?.updateDays != null ? Math.floor(r.remote.updateDays).toString() : "",
        [...r.warnings, r.remoteError].filter(Boolean).join(" · "),
      ]),
    ];
    const csv = rows.map((r) => r.map((c) => (/[;"\n]/.test(c) ? `"${c.replace(/"/g, '""')}"` : c)).join(";")).join("\r\n");
    officeApi.exportCsv(`Puestos ${name || ""}`.trim(), csv).catch((e) => toast("error", String(e)));
  };

  const rdp = (host: string) =>
    remoteApi.connectRdp(host, "", { fullscreen: false, multimon: false, clipboard: true, drives: false, printers: false, audio: true }).catch((e) => toast("error", String(e)));

  const togglePick = (host: string) =>
    setPicked((p) => {
      const n = new Set(p);
      if (n.has(host)) n.delete(host);
      else n.add(host);
      return n;
    });
  const allPicked = shown.length > 0 && shown.every((r) => picked.has(r.host));
  const pickAll = () => setPicked(allPicked ? new Set() : new Set(shown.map((r) => r.host)));
  const pickedList = [...picked];

  const act = async (action: StationAction, text?: string) => {
    setAsking(null);
    setActing(action);
    try {
      const results = await stationsApi.act(pickedList, action, text);
      setOutcome({ action, results });
      const failed = results.filter((r) => !r.ok).length;
      toast(failed ? "info" : "ok", `${ACTION_LABEL[action]}: ${results.length - failed} de ${results.length} correctos.`);
    } catch (e) {
      toast("error", String(e));
    } finally {
      setActing(null);
    }
  };

  const askRestart = async () => {
    const go = await confirm({
      title: `¿Reiniciar ${pickedList.length} ${pickedList.length === 1 ? "equipo" : "equipos"}?`,
      body: (
        <p>
          Quien esté usando {pickedList.length === 1 ? "el equipo" : "los equipos"} verá un aviso y tendrá 2 minutos para guardar su trabajo. Mientras tanto se puede
          cancelar con «Cancelar reinicio».
        </p>
      ),
      confirmLabel: "Reiniciar",
      danger: true,
    });
    if (go) void act("restart");
  };

  const rdpPicked = () => {
    const withRdp = (results ?? []).filter((r) => picked.has(r.host) && r.ports.includes(3389));
    if (!withRdp.length) return toast("info", "Ninguno de los elegidos tiene el Escritorio remoto abierto.");
    withRdp.slice(0, MAX_RDP).forEach((r) => rdp(r.host));
    if (withRdp.length > MAX_RDP) toast("info", `Se abrieron ${MAX_RDP}; elige menos equipos para abrir el resto.`);
  };

  return (
    <div className="mx-auto grid max-w-(--page-max) grid-cols-12 gap-4 p-6">
      <Card title="Listas de equipos" icon={<Monitor size={14} />} className="col-span-12 lg:col-span-3 lg:self-start">
        <button
          onClick={() => {
            setCurrent(null);
            setName("");
            setText("");
            setResults(null);
          }}
          className="mb-2 w-full rounded-md border border-dashed border-line py-1.5 text-xs text-neon hover:border-neon/50"
        >
          + Lista nueva
        </button>
        {lists.length === 0 && <p className="text-xs text-mute">Guarda aquí los equipos de cada oficina para comprobarlos de un vistazo.</p>}
        {lists.map((l) => (
          <div key={l.id} className={`group flex items-center gap-2 rounded-md px-2 py-1.5 ${current?.id === l.id ? "bg-neon/10" : "hover:bg-panel-2"}`}>
            <button onClick={() => open(l)} className="min-w-0 flex-1 text-left">
              <span className="block truncate text-sm text-ink">{l.name}</span>
              <span className="text-[11px] text-mute">{l.hosts.length} equipo(s)</span>
            </button>
            <button onClick={() => remove(l)} className="p-1 text-mute opacity-0 group-hover:opacity-100 hover:text-bad" title="Borrar">
              <Trash2 size={12} />
            </button>
          </div>
        ))}
      </Card>

      <div className="col-span-12 space-y-4 lg:col-span-9">
        <Card title="Equipos a comprobar" icon={<ScanSearch size={14} />}>
          <div className="grid gap-3 md:grid-cols-3">
            <div className="md:col-span-2">
              <textarea
                value={text}
                onChange={(e) => setText(e.target.value)}
                rows={6}
                placeholder={"PC-CONTA-01\nPC-RECEPCION\n192.168.1.20"}
                className={`${inputClass} font-mono text-xs`}
              />
              <p className="mt-1 text-[11px] text-mute">{hosts.length} equipo(s). Nombres o IP, uno por línea (también separados por comas).</p>
            </div>
            <div className="space-y-2">
              <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Nombre de la lista (Oficina central)" className={inputClass} />
              <Button kind="ghost" onClick={save}>
                <Save size={13} /> Guardar lista
              </Button>
              <div className="flex flex-col gap-2 border-t border-line pt-2">
                <Button onClick={() => check(false)} disabled={!!busy}>
                  {busy === "quick" ? <Loader2 size={13} className="animate-spin" /> : <Play size={13} />} Comprobar (rápido)
                </Button>
                <Button kind="ghost" onClick={() => check(true)} disabled={!!busy}>
                  {busy === "deep" ? <Loader2 size={13} className="animate-spin" /> : <ScanSearch size={13} />} A fondo (disco, reinicios, actualizaciones)
                </Button>
              </div>
            </div>
          </div>
          <p className="mt-2 text-[11px] text-mute">
            «A fondo» lee cada equipo por administración remota (WinRM o DCOM): funciona en un dominio con un usuario administrador; si no, se indica por qué.
          </p>
        </Card>

        {results && (
          <Card
            title={`${progress ? `Comprobando · ${progress.done} de ${progress.total}` : "Resultado"} · ${online} de ${results.length} responden${issues ? ` · ${issues} con avisos` : ""}`}
            icon={<CheckCircle2 size={14} />}
            right={
              <div className="flex items-center gap-3 text-[11px]">
                <label className="flex items-center gap-1.5 text-dim">
                  <input type="checkbox" checked={onlyIssues} onChange={(e) => setOnlyIssues(e.target.checked)} className="accent-[var(--color-neon)]" /> Solo con problemas
                </label>
                <button onClick={exportCsv} className="flex items-center gap-1 text-mute hover:text-ink">
                  <Download size={11} /> CSV
                </button>
              </div>
            }
          >
            {progress && (
              <div className="mb-3 flex items-center gap-3 text-xs text-dim" role="status">
                <span className="font-mono tabular-nums">{progress.done} de {progress.total}</span>
                <div className="h-1 flex-1 overflow-hidden rounded bg-line">
                  <div className="h-full bg-neon transition-[width]" style={{ width: `${progress.total ? (progress.done / progress.total) * 100 : 0}%` }} />
                </div>
              </div>
            )}
            {!busy && toRecheck.length > 0 && (
              <div className="mb-3 flex flex-wrap items-center gap-3 text-xs">
                <Button kind="ghost" onClick={() => void check(lastDeep.current, toRecheck.map((r) => r.host))}>
                  <RefreshCcw size={12} /> Volver a mirar {toRecheck.length === 1 ? "el que falló" : `los ${toRecheck.length} que fallaron`}
                </Button>
                <span className="text-[11px] text-mute">
                  Orden: {SEVERITY_ORDER.map((k) => SEVERITY_LABEL[k].toLowerCase()).join(" → ")}.
                </span>
              </div>
            )}
            {picked.size > 0 && (
              <div className="mb-3 flex flex-wrap items-center gap-2 rounded-lg border border-neon/30 bg-neon/5 px-3 py-2 text-xs">
                <span className="mr-1 text-ink">
                  {picked.size} {picked.size === 1 ? "elegido" : "elegidos"}
                </span>
                <Button kind="ghost" onClick={askRestart} disabled={!!acting}>
                  {acting === "restart" ? <Loader2 size={12} className="animate-spin" /> : <RotateCw size={12} />} Reiniciar
                </Button>
                <Button kind="ghost" onClick={() => act("cancelRestart")} disabled={!!acting}>
                  {acting === "cancelRestart" ? <Loader2 size={12} className="animate-spin" /> : <Ban size={12} />} Cancelar reinicio
                </Button>
                <Button kind="ghost" onClick={() => act("gpupdate")} disabled={!!acting}>
                  {acting === "gpupdate" ? <Loader2 size={12} className="animate-spin" /> : <RefreshCcw size={12} />} Actualizar directivas
                </Button>
                <Button kind="ghost" onClick={() => act("spooler")} disabled={!!acting}>
                  {acting === "spooler" ? <Loader2 size={12} className="animate-spin" /> : <Printer size={12} />} Desatascar impresión
                </Button>
                <Button kind="ghost" onClick={() => act("defender")} disabled={!!acting}>
                  {acting === "defender" ? <Loader2 size={12} className="animate-spin" /> : <ShieldCheck size={12} />} Actualizar Defender
                </Button>
                <Button kind="ghost" onClick={() => setAsking("message")} disabled={!!acting}>
                  {acting === "message" ? <Loader2 size={12} className="animate-spin" /> : <MessageSquare size={12} />} Mensaje
                </Button>
                <Button kind="ghost" onClick={rdpPicked} disabled={!!acting}>
                  <MonitorPlay size={12} /> Escritorio remoto
                </Button>
                <button onClick={() => setPicked(new Set())} className="ml-auto text-mute hover:text-ink">
                  Quitar selección
                </button>
              </div>
            )}
            {outcome && (
              <div className="mb-3 rounded-lg border border-line bg-void/40 px-3 py-2 text-xs">
                <div className="mb-1 flex items-center">
                  <span className="text-dim">{ACTION_LABEL[outcome.action]}</span>
                  <button onClick={() => setOutcome(null)} className="ml-auto text-mute hover:text-ink">
                    Cerrar
                  </button>
                </div>
                <ul className="space-y-0.5">
                  {outcome.results.map((r) => (
                    <li key={r.host} className="flex gap-2">
                      {r.ok ? <CheckCircle2 size={12} className="mt-0.5 shrink-0 text-ok" /> : <XCircle size={12} className="mt-0.5 shrink-0 text-bad" />}
                      <span className="font-medium text-ink">{r.host}</span>
                      <span className="text-dim">{r.detail}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            <div className="overflow-x-auto">
              <DataTable
                size="xs"
                alignTop
                rows={shown}
                live
                rowKey={(r) => r.host}
                rowClass={(r) => (picked.has(r.host) ? "bg-neon/5" : "")}
                columns={[
                  {
                    id: "pick",
                    header: <input type="checkbox" checked={allPicked} onChange={pickAll} title="Elegir todos" className="accent-[var(--color-neon)]" />,
                    headClass: "w-6",
                    cell: (r) => <input type="checkbox" checked={picked.has(r.host)} onChange={() => togglePick(r.host)} className="mt-1 accent-[var(--color-neon)]" />,
                  },
                  {
                    id: "severity",
                    header: "Atención",
                    sortBy: (r) => SEVERITY_ORDER.indexOf(severityOf(r).severity),
                    cell: (r) => {
                      const v = severityOf(r);
                      return (
                        <span className="flex items-center gap-1.5">
                          <span className={`size-2 shrink-0 rounded-full ${SEVERITY_DOT[v.severity]}`} />
                          <span className={v.severity === "ok" ? "text-mute" : "text-ink"}>{v.severity === "ok" ? "Bien" : v.reason ? `${SEVERITY_LABEL[v.severity]}: ${v.reason}` : SEVERITY_LABEL[v.severity]}</span>
                        </span>
                      );
                    },
                  },
                  {
                    id: "host",
                    header: "Equipo",
                    sortBy: (r) => r.host,
                    cell: (r) => (
                      <>
                        <HoverCard
                          className="block"
                          card={
                            <div className="space-y-1">
                              <div className="flex items-center justify-between gap-2">
                                <b className="truncate text-sm text-ink">{r.host}</b>
                                {r.online ? <span className="text-ok">{r.ms != null ? `${r.ms} ms` : "Responde"}</span> : <span className="text-bad">No responde</span>}
                              </div>
                              {r.remote ? (
                                <>
                                  <div className="text-dim">{r.remote.os} · {r.remote.user || "nadie conectado"}</div>
                                  <div className="text-mute">
                                    {r.remote.bootDays != null && `Encendido hace ${Math.floor(r.remote.bootDays)} d`}
                                    {r.remote.freeGb != null && r.remote.totalGb != null && ` · ${Math.round(r.remote.freeGb)} de ${Math.round(r.remote.totalGb)} GB libres`}
                                  </div>
                                  {r.remote.antivirus && <div className={r.remote.avOk === false ? "text-warn" : "text-mute"}>Antivirus: {r.remote.antivirus}</div>}
                                </>
                              ) : (
                                <div className="text-mute">{r.remoteError || "Sin revisión a fondo todavía"}</div>
                              )}
                              {r.warnings.length > 0 && <div className="text-warn">{r.warnings.slice(0, 3).join(" · ")}</div>}
                            </div>
                          }
                        >
                          <span className="block text-sm text-ink">{r.host}</span>
                        </HoverCard>
                        <Copyable value={r.ip} className="font-mono text-[11px] text-mute">{r.ip}</Copyable>
                      </>
                    ),
                  },
                  {
                    id: "state",
                    header: "Estado",
                    sortBy: (r) => (r.online ? (r.ms ?? 0) : null),
                    cell: (r) => (
                      <>
                        {r.online ? (
                          <span className="flex items-center gap-1 text-ok">
                            <CheckCircle2 size={12} /> {r.ms != null ? `${r.ms} ms` : "Responde"}
                          </span>
                        ) : (
                          <span className="flex items-center gap-1 text-bad">
                            <XCircle size={12} /> No responde
                          </span>
                        )}
                        <span className="mt-0.5 flex flex-wrap gap-1">
                          {r.ports.map((p) => (
                            <span key={p} className="rounded border border-line px-1 text-[10px] text-mute">
                              {PORTS[p] ?? p}
                            </span>
                          ))}
                        </span>
                      </>
                    ),
                  },
                  {
                    id: "windows",
                    header: "Windows · usuario",
                    sortBy: (r) => r.remote?.os ?? "",
                    className: "text-dim",
                    cell: (r) =>
                      r.remote ? (
                        <>
                          <span className="block">{r.remote.os}</span>
                          <span className="text-mute">{r.remote.user || "Nadie conectado"}</span>
                        </>
                      ) : (
                        <span className="text-mute">{r.remoteError || "—"}</span>
                      ),
                  },
                  { id: "free", header: "Libre", align: "right", sortBy: (r) => r.remote?.freeGb, cell: (r) => (r.remote?.freeGb != null ? `${r.remote.freeGb.toFixed(0)} GB` : "—"), className: "font-mono text-dim" },
                  { id: "boot", header: "Sin reiniciar", align: "right", sortBy: (r) => r.remote?.bootDays, cell: (r) => days(r.remote?.bootDays), className: "font-mono text-dim" },
                  { id: "update", header: "Sin actualizar", align: "right", sortBy: (r) => r.remote?.updateDays, cell: (r) => days(r.remote?.updateDays), className: "font-mono text-dim" },
                  {
                    id: "disks",
                    header: "Discos",
                    sortBy: (r) => ({ bad: 0, warn: 1, ok: 2 })[r.remote?.diskHealth ?? ""] ?? 3,
                    cell: (r) => (!r.remote?.diskHealth ? "—" : r.remote.diskHealth === "ok" ? <span className="text-ok">Bien</span> : r.remote.diskHealth === "warn" ? <span className="text-warn">Avisos</span> : <span className="text-bad">Fallando</span>),
                  },
                  {
                    id: "av",
                    header: "Antivirus",
                    sortBy: (r) => (r.remote?.avOk === false ? 0 : 1),
                    cell: (r) => (r.remote?.avOk == null ? <span className="text-mute">{r.remote?.antivirus || "—"}</span> : <span className={r.remote.avOk ? "text-ok" : "text-bad"} title={r.remote.antivirus}>{r.remote.avOk ? "Activo" : "Apagado o caducado"}</span>),
                  },
                  { id: "bsod", header: "Pantallazos", align: "right", sortBy: (r) => r.remote?.bsods ?? -1, cell: (r) => (r.remote?.bsods == null ? "—" : r.remote.bsods === 0 ? "0" : <span className="text-bad">{r.remote.bsods}</span>), className: "font-mono" },
                  { id: "warnings", header: "Avisos", sortBy: (r) => r.warnings.length, cell: (r) => r.warnings.join(" · "), className: "text-warn" },
                  {
                    id: "actions",
                    header: "",
                    align: "right",
                    cell: (r) =>
                      r.ports.includes(3389) && (
                        <button onClick={() => rdp(r.host)} className="rounded px-1.5 py-0.5 text-[11px] text-neon hover:bg-neon/10" title="Conectar por Escritorio remoto">
                          Conectar
                        </button>
                      ),
                  },
                ]}
              />
            </div>
          </Card>
        )}
      </div>
      {asking === "message" && (
        <Modal title={`Mensaje a ${pickedList.length} ${pickedList.length === 1 ? "equipo" : "equipos"}`} onClose={() => setAsking(null)}>
          <textarea
            value={msg}
            onChange={(e) => setMsg(e.target.value.slice(0, 250))}
            rows={4}
            autoFocus
            placeholder="Por ejemplo: A las 13:00 se reiniciarán los equipos para instalar actualizaciones."
            className={inputClass}
          />
          <p className="mt-1 text-[11px] text-mute">Aparece en la pantalla de quien tenga la sesión abierta durante 10 minutos. {msg.length}/250</p>
          <div className="mt-3 flex justify-end gap-2">
            <Button kind="ghost" onClick={() => setAsking(null)}>
              Cancelar
            </Button>
            <Button onClick={() => act("message", msg)} disabled={!msg.trim()}>
              <MessageSquare size={13} /> Enviar
            </Button>
          </div>
        </Modal>
      )}
      {dialog}
    </div>
  );
}
