// «Desde tu última visita»: qué ha cambiado en este equipo desde la última vez que el técnico abrió su Panel.
// No vigila nada: junta la foto diaria de «¿Qué cambió?», el registro de arranques y el espacio libre apuntado entonces.
import type { PageId } from "../components/Sidebar";
import type { BootEvent, ChangeView } from "./api";
import { bytes, shortDate } from "./format";
import { addDays, isoDay } from "./whatChanged";

const GB = 1024 ** 3;
const DAY = 86_400_000;

/** Una visita: el día, el momento exacto y el espacio libre que había. */
export interface Visit {
  /** AAAA-MM-DD, en hora local. */
  day: string;
  /** Milisegundos. */
  at: number;
  /** Libre en el disco del sistema, o null si no se sabía. */
  free: number | null;
}

/** La de hoy y la anterior (null: es la primera vez en este equipo). */
export interface Visits {
  last: Visit;
  prev: Visit | null;
}

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

function asVisit(v: unknown): Visit | null {
  if (!v || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  if (typeof o.day !== "string" || !DAY_RE.test(o.day) || typeof o.at !== "number" || !Number.isFinite(o.at)) return null;
  return { day: o.day, at: o.at, free: typeof o.free === "number" && Number.isFinite(o.free) && o.free >= 0 ? o.free : null };
}

/** Lo guardado, si se entiende. */
export function readVisits(raw: string | null): Visits | null {
  if (!raw) return null;
  try {
    const o = JSON.parse(raw) as Record<string, unknown>;
    const last = asVisit(o?.last);
    return last ? { last, prev: asVisit(o.prev) } : null;
  } catch {
    return null;
  }
}

/**
 * Apunta la visita de ahora. El mismo día no cambia nada (la anterior sigue siendo la anterior todo el día);
 * otro día, la de hoy pasa a ser la última y la que había, la anterior. Con el reloj hacia atrás se empieza de cero.
 */
export function rollVisit(stored: Visits | null, now: Date, free: number | null): Visits {
  const day = isoDay(now);
  const mine: Visit = { day, at: now.getTime(), free };
  if (!stored || stored.last.day > day) return { last: mine, prev: null };
  if (stored.last.day === day) return stored.last.free === null && free !== null ? { ...stored, last: { ...stored.last, free } } : stored;
  return { last: mine, prev: stored.last };
}

function dayDate(day: string): Date {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(y, m - 1, d);
}

/** El día desde el que pedir los cambios: el siguiente a la visita (los de ese día ya estaban a la vista). */
export const changesFrom = (prev: Visit) => isoDay(addDays(dayDate(prev.day), 1));

/** «ayer», «hace 23 días». */
export function visitAgo(prev: Visit, now: Date): string {
  const days = Math.round((dayDate(isoDay(now)).getTime() - dayDate(prev.day).getTime()) / DAY);
  return days <= 1 ? "ayer" : `hace ${days} días`;
}

export interface SinceRow {
  id: "crashes" | "disk" | "programs" | "updates" | "drivers" | "startup" | "other";
  area: string;
  text: string;
  detail: string | null;
  /** Lo que conviene mirar (cierres, disco) frente a lo que solo se cuenta. */
  tone: "warn" | "mute";
  go: { page: PageId; focus?: string; label: string };
}

/** «A», «A y B», «A y 2 más». */
function names(list: ChangeView[]): string {
  const l = list.map((c) => c.label);
  if (l.length <= 1) return l[0] ?? "";
  return l.length === 2 ? `${l[0]} y ${l[1]}` : `${l[0]} y ${l.length - 1} más`;
}

const verb = (list: ChangeView[], one: string, many: string) => (list.length ? `${list.length === 1 ? one : many} ${names(list)}` : null);

export function sinceRows(input: { prev: Visit; changes: ChangeView[]; events: BootEvent[] | null; free: number | null }): SinceRow[] {
  const { prev, changes, events, free } = input;
  const rows: SinceRow[] = [];
  const of = (kind: ChangeView["kind"], change?: ChangeView["change"]) => changes.filter((c) => c.kind === kind && (!change || c.change === change));

  const crashes = (events ?? []).filter((e) => (e.kind === "unexpected" || e.kind === "bsod") && e.t * 1000 > prev.at);
  if (crashes.length) {
    const blue = crashes.filter((e) => e.kind === "bsod").length;
    const last = Math.max(...crashes.map((e) => e.t));
    rows.push({
      id: "crashes",
      area: "Cierres",
      text: crashes.length === 1 ? "1 cierre inesperado" : `${crashes.length} cierres inesperados`,
      detail: [blue ? `${blue} con pantallazo azul` : null, `${crashes.length === 1 ? "el" : "el último, el"} ${shortDate(last)}`].filter(Boolean).join(" · "),
      tone: "warn",
      go: { page: "machine", focus: "boots", label: "Arranques" },
    });
  }

  if (prev.free !== null && free !== null && prev.free - free >= 5 * GB) {
    rows.push({
      id: "disk",
      area: "Disco",
      text: `${bytes(prev.free - free)} menos de espacio libre`,
      detail: `de ${bytes(prev.free)} a ${bytes(free)}`,
      tone: "warn",
      go: { page: "space", label: "Liberar" },
    });
  }

  const programs = [verb(of("program", "added"), "Se instaló", "Se instalaron"), verb(of("program", "removed"), "Se quitó", "Se quitaron"), verb(of("program", "changed"), "Se actualizó", "Se actualizaron")].filter(
    (s): s is string => !!s,
  );
  if (programs.length) rows.push({ id: "programs", area: "Programas", text: programs[0], detail: programs.slice(1).join(" · ") || null, tone: "mute", go: { page: "uninstall", label: "Programas" } });

  const updates = of("update", "added");
  if (updates.length) {
    rows.push({
      id: "updates",
      area: "Windows",
      text: updates.length === 1 ? "1 actualización instalada" : `${updates.length} actualizaciones instaladas`,
      detail: names(updates),
      tone: "mute",
      go: { page: "winupdate", label: "Ver" },
    });
  }

  const drivers = of("driver");
  if (drivers.length) {
    rows.push({ id: "drivers", area: "Drivers", text: drivers.length === 1 ? "Cambió 1 driver" : `Cambiaron ${drivers.length} drivers`, detail: names(drivers), tone: "mute", go: { page: "drivers", label: "Drivers" } });
  }

  const startup = of("startup", "added");
  if (startup.length) {
    rows.push({
      id: "startup",
      area: "Arranque",
      text: startup.length === 1 ? `${startup[0].label} arranca ahora con Windows` : `${startup.length} programas nuevos arrancan con Windows`,
      detail: startup.length === 1 ? null : names(startup),
      tone: "mute",
      go: { page: "startup", label: "Revisar" },
    });
  }

  const other = changes.length - of("program").length - updates.length - drivers.length - startup.length;
  if (other > 0) {
    rows.push({ id: "other", area: "Otros", text: other === 1 ? "1 cambio más en servicios, arranque o energía" : `${other} cambios más en servicios, arranque o energía`, detail: null, tone: "mute", go: { page: "machine", focus: "changed", label: "Ver" } });
  }
  return rows;
}
