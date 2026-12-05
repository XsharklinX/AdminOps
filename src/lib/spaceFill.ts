// Cuentas de «¿Qué está llenando el disco?»: lo marcado y el orden en que se aplican las limpiezas.

/** Lo que suman los elementos marcados de una lista. */
export function pickedSize(items: { path: string; size: number }[], picked: Set<string>): number {
  return items.reduce((n, i) => (picked.has(i.path) ? n + i.size : n), 0);
}

/**
 * Orden de las limpiezas: Teams, Windows.old y la papelera al final (así, lo que se acaba de mandar a la
 * papelera desde Descargas no se vacía en el mismo paso).
 */
const ORDER = ["teams-cache", "windows-old", "recycle-bin"];
export function orderCleanups<T extends { key: string }>(list: T[]): T[] {
  const rank = (k: string) => {
    const i = ORDER.indexOf(k);
    return i < 0 ? ORDER.length : i;
  };
  return [...list].sort((a, b) => rank(a.key) - rank(b.key));
}

/** Un sitio de «Qué puedes liberar» (space_freeable). */
export interface FreeableLike {
  key: string;
  name: string;
  detail: string;
  size: number;
  safe: boolean;
}

/** Fila de la lista única: las mismas que trae `space_fill_candidates`. */
export interface FreeRow {
  key: string;
  name: string;
  detail: string;
  size: number;
  tweak: string | null;
  count: number;
  partial: boolean;
  measured: boolean;
}

/**
 * Lo que solo sabe medir «Qué puedes liberar»: los temporales, la caché de Windows Update y la hibernación, con la
 * limpieza que los vacía (la hibernación no tiene: se explica y se enseña su comando). Descargas, la papelera y
 * Windows.old ya vienen entre los candidatos, una sola vez y con su cifra.
 */
export const FREEABLE_EXTRA: Record<string, string | null> = {
  "windows-temp": "cleanup.windows-temp",
  "update-cache": "cleanup.windows-update-cache",
  "user-temp": "cleanup.user-temp",
  hibernation: null,
};

/** Las limpiezas que se miden exactas al marcarlas (space_fill_measure); las demás ya vienen medidas. */
export const MEASURED_ON_CHECK = ["teams-cache", "windows-old", "recycle-bin"];

/** Las que vienen marcadas: se pueden borrar sin pensarlo. La caché de Windows Update no (para el servicio y su
 *  limpieza es de riesgo medio): la marca el técnico. */
export const CHECKED_FIRST = ["teams-cache", "windows-temp", "user-temp"];

/** Las limpiezas de la lista que piden administrador (admin = true en tweaks/cleanup.toml). */
export const ADMIN_CLEANUPS = ["windows-temp", "update-cache", "windows-old"];

/** Las que vienen marcadas en este modo: en modo usuario, ninguna que pida administrador. */
export function checkedFirst(isAdmin: boolean): string[] {
  return CHECKED_FIRST.filter((k) => isAdmin || !ADMIN_CLEANUPS.includes(k));
}

/** Una sola lista: los candidatos y lo que solo sale en «Qué puedes liberar», sin repetir nada, de mayor a menor. */
export function mergeFreeable(cands: FreeRow[], freeable: FreeableLike[]): FreeRow[] {
  const have = new Set(cands.map((c) => c.key));
  const extra = freeable
    .filter((f) => f.key in FREEABLE_EXTRA && !have.has(f.key) && f.size > 0)
    .map((f): FreeRow => ({ key: f.key, name: f.name, detail: f.detail, size: f.size, tweak: FREEABLE_EXTRA[f.key], count: 0, partial: false, measured: true }));
  return [...cands, ...extra].sort((a, b) => b.size - a.size);
}

/** La parte del mapa de cada fila (los nombres que da fill.rs): al pasar por la fila, se ilumina. */
const MAP_PART: Record<string, string> = {
  "old-downloads": "Descargas",
  "old-installers": "Descargas",
  "downloads-link": "Descargas",
  "windows-old": "Windows.old",
  "recycle-bin": "Papelera de reciclaje",
  "teams-cache": "AppData\\Local",
  "user-temp": "AppData\\Local",
  "windows-temp": "Windows",
  "update-cache": "Windows",
  hibernation: "Archivos de hibernación y paginación",
};
export function mapPartOf(key: string): string | null {
  return MAP_PART[key] ?? null;
}
