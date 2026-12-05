import { ChevronDown, Cpu, FolderOpen, HardDriveDownload, HardDriveUpload, Loader2, RefreshCw } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { disksApi } from "../lib/api";
import { driverCopyApi, type DriverCopyResult, type DriverScan } from "../lib/api/driverCopy";
import { uxApi } from "../lib/api/ux";
import { bytes } from "../lib/format";
import { useConfirm, useToast } from "./feedback";
import { TaskStatus } from "./TaskStatus";
import { Button, Notice } from "./ui";

/**
 * «Guardar los drivers del equipo antes de formatear»: los que no vienen con Windows, a una carpeta o memoria USB, y
 * después «Instalar desde una copia» los pone todos de una vez. Mirar la lista no pide administrador; copiar e
 * instalar, sí (pnputil).
 */
export function DriverCopyCard({ isAdmin }: { isAdmin: boolean }) {
  const toast = useToast();
  const { confirm, dialog } = useConfirm();
  const [scan, setScan] = useState<DriverScan | null>(null);
  const [scanError, setScanError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState<"save" | "install" | null>(null);
  const [saved, setSaved] = useState<DriverCopyResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setScan(await driverCopyApi.scan());
      setScanError(null);
    } catch (e) {
      setScanError(String(e));
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  const save = async () => {
    const parent = await disksApi.pickFolder();
    if (!parent) return;
    setBusy("save");
    setError(null);
    setSaved(null);
    try {
      const r = await driverCopyApi.save(parent);
      // Parado antes de copiar ninguno: no queda carpeta que enseñar.
      setSaved(r.cancelled && r.copied === 0 ? null : r);
      if (r.cancelled) toast("info", r.copied === 0 ? "Copia parada antes de copiar ningún driver." : `Copia parada: ${r.copied} de ${r.total} drivers copiados.`);
      else toast(r.failed.length ? "error" : "ok", `${r.copied} de ${r.total} drivers copiados.`);
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(null);
    }
  };

  const install = async () => {
    const dir = await disksApi.pickFolder();
    if (!dir) return;
    const ok = await confirm({
      title: "Instalar desde una copia",
      body: "Se instalan todos los drivers de esa carpeta (y sus subcarpetas). Los que ya estén o no sirvan para este equipo se saltan solos. Puede tardar varios minutos.",
      confirmLabel: "Instalar",
    });
    if (!ok) return;
    setBusy("install");
    setError(null);
    try {
      toast("ok", await driverCopyApi.install(dir));
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(null);
    }
  };

  const used = scan?.drivers.filter((d) => d.devices.length > 0) ?? [];
  const unused = (scan?.drivers.length ?? 0) - used.length;

  return (
    <section className="rounded-2xl border border-line/70 bg-panel p-4 shadow-elev-1">
      <div className="flex flex-wrap items-center gap-3">
        <Cpu size={18} className="shrink-0 text-neon" />
        <div className="min-w-0 flex-1">
          <div className="text-sm font-medium text-ink">Drivers de este equipo</div>
          <div className="text-[11px] text-mute">
            {scanError
              ? "No se pudo leer la lista de drivers."
              : !scan
                ? "Mirando qué drivers no vienen con Windows…"
                : scan.drivers.length === 0
                  ? "Todos los drivers vienen con Windows: no hace falta copiarlos."
                  : `${scan.drivers.length} ${scan.drivers.length === 1 ? "no viene" : "no vienen"} con Windows · ${bytes(scan.totalSize)}${scan.devicesInUse ? ` · ${scan.devicesInUse} dispositivos con driver` : ""}`}
          </div>
        </div>
        <Button onClick={() => void save()} disabled={!isAdmin || busy !== null || !scan?.drivers.length} title={isAdmin ? "Copia todos a una carpeta o memoria USB, para instalarlos tras formatear" : "Requiere administrador: pasa a modo técnico"}>
          {busy === "save" ? <Loader2 size={14} className="animate-spin" /> : <HardDriveDownload size={14} />} Guardar todos los drivers
        </Button>
        <Button kind="secondary" onClick={() => void install()} disabled={!isAdmin || busy !== null} title={isAdmin ? "Elige la carpeta de una copia hecha antes de formatear" : "Requiere administrador: pasa a modo técnico"}>
          {busy === "install" ? <Loader2 size={14} className="animate-spin" /> : <HardDriveUpload size={14} />} Instalar desde una copia
        </Button>
        <button type="button" onClick={() => void load()} disabled={loading} className="text-mute hover:text-ink disabled:opacity-40" title="Volver a mirar" aria-label="Volver a mirar los drivers">
          <RefreshCw size={13} className={loading ? "animate-spin" : ""} />
        </button>
      </div>

      {!isAdmin && <p className="mt-2 text-[11px] text-mute">Ver la lista no pide nada; copiar e instalar piden administrador (pasa a modo técnico).</p>}
      {scanError && <Notice tone="warn" className="mt-3">{scanError}</Notice>}
      {error && <Notice tone="error" className="mt-3">{error}</Notice>}
      {busy === "save" && <TaskStatus task="drivers-copy" active fallback="Copiando drivers…" className="mt-3" />}
      {busy === "install" && <TaskStatus task="drivers-install" active fallback="Instalando drivers…" className="mt-3" />}

      {saved && (
        <div className="mt-3 rounded-lg border border-line bg-void/40 p-3 text-xs">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <span className="text-dim">
              Destino: <span className="font-mono text-ink">{saved.shown}</span>
            </span>
            <span className={saved.copied === saved.total ? "text-ok" : "text-warn"}>
              Copiados: {saved.copied} de {saved.total}
            </span>
            <button type="button" onClick={() => uxApi.revealPath(saved.dir).catch((e) => toast("error", String(e)))} className="ml-auto flex items-center gap-1 text-neon hover:underline">
              <FolderOpen size={12} /> Abrir la carpeta
            </button>
          </div>
          {saved.cancelled && <p className="mt-1 text-warn">Copia parada antes de terminar: tiene solo los que dio tiempo a copiar.</p>}
          {saved.failed.length > 0 && <p className="mt-1 text-warn">No se pudieron copiar: {saved.failed.join(", ")}.</p>}
          <p className="mt-1 text-mute">Dentro va «LEEME - drivers.txt» con la lista y cómo instalarlos sin AdminOps.</p>
        </div>
      )}

      {scan && scan.drivers.length > 0 && (
        <>
          <button type="button" onClick={() => setOpen((v) => !v)} className="mt-3 flex items-center gap-1 text-xs text-dim hover:text-ink" aria-expanded={open}>
            <ChevronDown size={13} className={`transition-transform ${open ? "" : "-rotate-90"}`} /> Ver cuáles ({used.length} en uso{unused ? `, ${unused} sin usar ahora` : ""})
          </button>
          {open && (
            <ul className="pane-md mt-2 divide-y divide-line/60 overflow-y-auto rounded-lg border border-line/70">
              {scan.drivers.map((d) => (
                <li key={d.inf} className="flex items-center gap-2 px-3 py-1.5 text-xs">
                  <span className={`min-w-0 flex-1 truncate ${d.devices.length ? "text-ink" : "text-mute"}`} title={d.devices.join(", ") || d.original}>
                    {d.devices[0] ?? d.original}
                    {d.devices.length > 1 && <span className="text-mute"> y {d.devices.length - 1} más</span>}
                  </span>
                  <span className="hidden shrink-0 truncate text-mute sm:inline">{d.provider}</span>
                  {d.version && <span className="shrink-0 font-mono text-[11px] text-dim">{d.version}</span>}
                  <span className="w-16 shrink-0 text-right text-[11px] text-mute">{d.size ? bytes(d.size) : ""}</span>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
      {dialog}
    </section>
  );
}
