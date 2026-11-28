// Cierre de golpe explicado (1.5.4): si la vez anterior AdminOps se cerró de golpe, Inicio lo dice una vez,
// con la pantalla y la hora, y deja copiar el detalle. Nada se envía. Ver src-tauri/src/crashmark.rs.
import { useEffect, useState } from "react";
import { lastCrashApi, logQuietly, type LastCrash } from "../lib/api";
import { scrubForSupport } from "../lib/errors";
import { dayAndTime } from "../lib/format";
import { useToast } from "./feedback";
import { Notice } from "./ui";

/** El texto del aviso: «La última vez AdminOps se cerró de golpe en Discos (hoy 10:12)». */
export function crashMessage(c: LastCrash, now = new Date()): string {
  const where = c.page.trim() ? ` en ${c.page.trim()}` : "";
  return `La última vez AdminOps se cerró de golpe${where} (${dayAndTime(c.when, now)}).`;
}

/** El detalle para pegar: la hora local delante, y sin rutas con el nombre de usuario ni correos. */
export function crashDetail(c: LastCrash, report: string, now = new Date()): string {
  return scrubForSupport(`Hora: ${dayAndTime(c.when, now)}\n${report}`);
}

export function LastCrashNotice() {
  const [crash, setCrash] = useState<LastCrash | null>(null);
  const toast = useToast();
  useEffect(() => {
    lastCrashApi.get().then(setCrash).catch(logQuietly("LastCrash"));
  }, []);
  if (!crash) return null;
  const copy = () =>
    lastCrashApi
      .report()
      .then((t) => navigator.clipboard.writeText(crashDetail(crash, t)))
      .then(() => toast("ok", "Detalle copiado: pégalo en el aviso o en el caso."))
      .catch((e) => toast("error", `No se pudo copiar el detalle: ${String(e)}`));
  const close = () => {
    setCrash(null);
    lastCrashApi.dismiss().catch(logQuietly("LastCrash"));
  };
  const btn = "rounded border border-line px-2.5 py-1 text-xs text-ink hover:bg-panel-2";
  return (
    <Notice tone="warn">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <span className="min-w-0 flex-1">{crashMessage(crash)}</span>
        <span className="flex shrink-0 flex-wrap gap-2">
          <button type="button" onClick={() => void copy()} className={btn}>
            Copiar el detalle
          </button>
          <button type="button" onClick={close} className={btn}>
            Cerrar
          </button>
        </span>
      </div>
    </Notice>
  );
}
