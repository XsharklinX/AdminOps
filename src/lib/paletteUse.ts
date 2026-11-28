// «Lo que más usas» y «Lo último» de Ctrl+K: un contador por entrada elegida, guardado en las preferencias de la
// interfaz (clave «paletteUse», ver uipref.rs) para que siga ahí en modo técnico y en modo usuario. Solo se guarda el
// id de la entrada, cuántas veces y cuándo fue la última: nada de nombres de personas, equipos ni notas.
import { loadUiPref, saveUiPref } from "./api/uipref";
import { trackableKey } from "./ctrlkHabits";

export interface UseCount {
  /** Cuántas veces se eligió. */
  n: number;
  /** Cuándo fue la última, en milisegundos. */
  last: number;
}

export type PaletteUse = Record<string, UseCount>;

const DAY = 24 * 60 * 60 * 1000;
/** Cada 30 días sin usarla, una entrada vale la mitad. */
export const HALF_LIFE_DAYS = 30;
export const TOP_SHOWN = 5;
export const LAST_SHOWN = 3;
/** Lo que se guarda: pasado esto se olvida lo que menos vale. */
export const MAX_ENTRIES = 150;
/** Lo que más puede subir una entrada en la lista de resultados: menos de un punto, así que nunca pasa por encima de una coincidencia mejor. */
export const MAX_BOOST = 0.9;

/** Además de lo que ya cuenta «Lo de siempre», las soluciones, plantillas y guías (ids, no nombres). */
const EXTRA_TRACKED = ["solution:", "template:", "help:"];

/** La clave si se puede contar; null si no (contactos, notas, frases con nombres…). */
export function countableKey(key: string): string | null {
  const k = trackableKey(key);
  if (k) return k;
  return key.length <= 80 && EXTRA_TRACKED.some((p) => key.startsWith(p)) ? key : null;
}

export const isPaletteUse = (v: unknown): v is PaletteUse => {
  if (!v || typeof v !== "object" || Array.isArray(v)) return false;
  return Object.values(v as Record<string, unknown>).every((c) => {
    const x = c as UseCount | null;
    return !!x && typeof x.n === "number" && Number.isFinite(x.n) && x.n >= 1 && typeof x.last === "number" && Number.isFinite(x.last);
  });
};

/** Lo que vale una entrada ahora: sus usos, con menos peso cuanto más antigua es la última. */
export function weight(c: UseCount, now: number): number {
  const age = Math.max(0, now - c.last) / DAY;
  return c.n * 0.5 ** (age / HALF_LIFE_DAYS);
}

/** Apunta una entrada elegida ahora. Devuelve el mapa nuevo (o el mismo si la entrada no se cuenta). */
export function recordUse(use: PaletteUse, key: string, now: number): PaletteUse {
  const k = countableKey(key);
  if (!k) return use;
  const next: PaletteUse = { ...use, [k]: { n: (use[k]?.n ?? 0) + 1, last: now } };
  const keys = Object.keys(next);
  if (keys.length <= MAX_ENTRIES) return next;
  // Se queda con las que más valen (la recién elegida siempre).
  const keep = keys
    .filter((x) => x !== k)
    .sort((a, b) => weight(next[b], now) - weight(next[a], now) || a.localeCompare(b))
    .slice(0, MAX_ENTRIES - 1);
  return Object.fromEntries([...keep, k].map((x) => [x, next[x]]));
}

/** «Lo que más usas»: las de más peso (con el decaimiento por antigüedad). Empate: la más reciente, luego la clave. */
export function topUsed(use: PaletteUse, now: number, allowed: (key: string) => boolean, limit = TOP_SHOWN): string[] {
  return Object.keys(use)
    .filter(allowed)
    .sort((a, b) => weight(use[b], now) - weight(use[a], now) || use[b].last - use[a].last || a.localeCompare(b))
    .slice(0, limit);
}

/** «Lo último»: las últimas elegidas, la más reciente primero. */
export function lastUsed(use: PaletteUse, allowed: (key: string) => boolean, limit = LAST_SHOWN, skip: ReadonlySet<string> = new Set()): string[] {
  return Object.keys(use)
    .filter((k) => allowed(k) && !skip.has(k))
    .sort((a, b) => use[b].last - use[a].last || a.localeCompare(b))
    .slice(0, limit);
}

/** Cuánto sube una entrada con texto escrito: de 0 a `MAX_BOOST`, creciendo poco a poco con su peso. */
export function boostFor(use: PaletteUse, key: string, now: number): number {
  const c = use[key];
  if (!c) return 0;
  const w = weight(c, now);
  return MAX_BOOST * (w / (w + 3));
}

export async function loadPaletteUse(): Promise<PaletteUse> {
  // No hay nada antiguo en localStorage que pasar: la clave de «lo viejo» no existe.
  return (await loadUiPref("paletteUse", "adminops.paletteUse", isPaletteUse)) ?? {};
}

export function savePaletteUse(use: PaletteUse): Promise<void> {
  return saveUiPref("paletteUse", use);
}
