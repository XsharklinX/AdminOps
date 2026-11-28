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
