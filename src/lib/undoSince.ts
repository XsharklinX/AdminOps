// «Deshacer lo de hoy» (o desde una hora) en el Historial: qué se deshace, en qué orden y qué no se puede.
import type { JournalEntry } from "./api";

export interface UndoPlan {
  /** Lo que se deshace, del más reciente al más antiguo (como una desinstalación: lo último primero). */
  undo: JournalEntry[];
  /** Lo que se hizo en ese tiempo y no tiene vuelta atrás (una limpieza, una desinstalación…), del más reciente al más antiguo. */
  cannot: JournalEntry[];
}

/** Medianoche de hoy, en segundos Unix (hora del equipo). */
export function todayStart(now: Date = new Date()): number {
  const d = new Date(now);
  d.setHours(0, 0, 0, 0);
  return Math.floor(d.getTime() / 1000);
}

/** «HH:MM» de hoy, en segundos Unix. `null` si no es una hora válida o aún no ha llegado. */
export function sinceTime(hhmm: string, now: Date = new Date()): number | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec(hhmm.trim());
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h > 23 || min > 59) return null;
  const d = new Date(now);
  d.setHours(h, min, 0, 0);
  return d.getTime() > now.getTime() ? null : Math.floor(d.getTime() / 1000);
}

const newestFirst = (a: JournalEntry, b: JournalEntry) => b.timestamp - a.timestamp || b.id - a.id;

/**
 * El plan desde `since` (segundos Unix). Se deshace lo que el Historial deja deshacer y aún no se deshizo. Lo que
 * no tiene vuelta atrás son las acciones y ajustes que salieron bien y no se pueden deshacer; los deshechos, los
 * fallidos y los puntos de restauración no cuentan.
 */
export function planUndo(entries: JournalEntry[], since: number): UndoPlan {
  const recent = entries.filter((e) => e.timestamp >= since && e.ok && (e.op === "apply" || e.op === "run")).sort(newestFirst);
  return {
    undo: recent.filter((e) => e.undoable && !e.reverted),
    cannot: recent.filter((e) => !e.undoable),
  };
}
