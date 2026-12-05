// Un archivo soltado en el cohete: quién lo tiene abierto (y liberarlo), si está solo en OneDrive o también en el
// equipo, cuánto ocupa y su ruta para copiarla (barfile.rs). Va dentro de la barra de uso rápido, como sus paneles.
import { useEffect, useState } from "react";
import { invoke } from "../lib/api/core";
import { diagnoseApi, type Holder } from "../lib/api/diagnose";
import { bytes } from "../lib/format";

export interface BarFile {
  name: string;
  shown: string;
  dir: boolean;
  size: number | null;
  place: string;
  whereKind: "local" | "both" | "cloud";
  holders: Holder[];
  network: number;
}

/** El alto del panel (la barra se ajusta a él): cabecera, cuatro filas, botones y un aviso. */
export const BAR_FILE_H = 236;

export function barFileInfo(path: string): Promise<BarFile> {
  return invoke<BarFile>("bar_file_info", { path });
}

/** «Excel», «Excel y Word», «Excel, Word y el Explorador». */
export function holderNames(hs: Holder[]): string {
  const names = [...new Set(hs.map((h) => h.name))];
  return names.length <= 1 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} y ${names[names.length - 1]}`;
}

const ROW = "flex items-baseline justify-between gap-3 text-[11px]";
const KEY = "shrink-0 text-[#76869a]";

export function BarFilePanel({ base, path, onClose }: { base: string; path: string; onClose: () => void }) {
  const [info, setInfo] = useState<BarFile | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ text: string; ok: boolean } | null>(null);
  const [busy, setBusy] = useState(false);

  const load = () =>
    barFileInfo(path).then(
      (f) => {
        setInfo(f);
        setError(null);
      },
      (e) => setError(String(e)),
    );
  useEffect(() => {
    setInfo(null);
    setMsg(null);
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path]);

  // Liberarlo: se le pide a cada programa que lo tiene que se cierre (guarda lo suyo si hace falta), como en «Archivos en uso».
  const release = async () => {
    if (!info) return;
    setBusy(true);
    const failed: string[] = [];
    for (const h of info.holders.filter((x) => x.closable)) {
      try {
        // Si el programa no se cierra (pregunta si guardar, por ejemplo), lo dice su mensaje.
        const r = await diagnoseApi.closeHolder(h.pid, h.exe, false);
        if (!r.closed) failed.push(r.message);
      } catch (e) {
        failed.push(`${h.name}: ${e}`);
      }
    }
    // Se vuelve a mirar: «Liberado» solo si ya no lo tiene nadie (puede seguir con un servicio o con Windows).
    const now = await barFileInfo(path).catch(() => null);
    setBusy(false);
    if (now) setInfo(now);
    if (failed.length) setMsg({ text: failed.join(" · "), ok: false });
    else if (!now) setMsg({ text: "Se cerraron los programas, pero no se pudo volver a mirar el archivo.", ok: false });
    else if (now.holders.length) setMsg({ text: `Aún lo tiene ${holderNames(now.holders)}.`, ok: false });
    else setMsg({ text: "Liberado: ya se puede mover o borrar.", ok: true });
  };
  const copy = () =>
    navigator.clipboard.writeText(path).then(
      () => setMsg({ text: "Ruta copiada", ok: true }),
      () => setMsg({ text: "No se pudo copiar", ok: false }),
    );

  const closable = info?.holders.filter((h) => h.closable) ?? [];
  return (
    <div className={base} role="dialog" aria-label={`Qué le pasa a ${info?.name ?? "este archivo"}`}>
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 truncate text-[12px] font-semibold text-[#e8eef4]" title={info?.shown}>
          {info?.name ?? "Mirando el archivo…"}
        </div>
        <button type="button" className="text-[11px] text-[#76869a] hover:text-[#e8eef4]" onClick={onClose} aria-label="Cerrar">
          ×
        </button>
      </div>
      {error ? (
        <div className="mt-1 text-[11px] text-[#f2706b]">{error}</div>
      ) : !info ? (
        <div className="mt-1 text-[11px] text-[#a8b4c0]">Mirando quién lo tiene abierto y dónde está…</div>
      ) : (
        <div className="mt-1.5 space-y-1">
          <div className={ROW}>
            <span className={KEY}>Lo tiene abierto</span>
            <span className={`truncate text-right ${info.holders.length ? "text-[#f5b84b]" : "text-[#3ecf8e]"}`}>
              {info.holders.length ? holderNames(info.holders) : "Nadie en este equipo"}
              {info.network > 0 ? ` · y ${info.network} desde otro equipo` : ""}
            </span>
          </div>
          <div className={ROW}>
            <span className={KEY}>Dónde está</span>
            <span className={`text-right ${info.whereKind === "cloud" ? "text-[#f5b84b]" : "text-[#e8eef4]"}`}>{info.place}</span>
          </div>
          <div className={ROW}>
            <span className={KEY}>{info.dir ? "Es" : "Tamaño"}</span>
            <span className="font-mono text-[#e8eef4]">{info.dir ? "una carpeta" : bytes(info.size ?? 0)}</span>
          </div>
          <div className={ROW}>
            <span className={KEY}>Ruta</span>
            <span className="min-w-0 truncate font-mono text-[10.5px] text-[#a8b4c0]" title={info.shown}>
              {info.shown}
            </span>
          </div>
          <div className="flex flex-wrap gap-1.5 pt-1">
            {closable.length > 0 && (
              <button
                type="button"
                disabled={busy}
                className="rounded-md bg-[#5b8def] px-2.5 py-[3px] text-[11.5px] font-semibold text-[#0c1422] disabled:opacity-50"
                title={`Se le pide a ${holderNames(closable)} que se cierre: guarda lo suyo si hace falta`}
                onClick={() => void release()}
              >
                {busy ? "Liberando…" : "Liberarlo"}
              </button>
            )}
            <button type="button" className="rounded-md border border-[#2e3b49] px-2.5 py-[3px] text-[11.5px] text-[#e8eef4] hover:bg-[#1b242e]" onClick={() => void copy()}>
              Copiar la ruta
            </button>
          </div>
          {info.holders.length > closable.length && (
            <div className="text-[10.5px] text-[#76869a]">Lo tiene Windows o un servicio: ciérralo desde AdminOps → Archivos en uso.</div>
          )}
        </div>
      )}
      {msg && <div className={`mt-1 text-[11px] ${msg.ok ? "text-[#3ecf8e]" : "text-[#f2706b]"}`}>{msg.text}</div>}
    </div>
  );
}
