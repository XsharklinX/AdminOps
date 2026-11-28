// «Hacer todo» en «Qué hacer ahora»: cuánto tardan juntos los arreglos y qué cierran o cortan.
// Cada arreglo del catálogo trae su tiempo en texto («al momento», «unos 30 s», «unos 2 min», «5–20 min»).

/** Segundos que se cuentan para un texto de tiempo; si no se entiende, medio minuto. */
export function etaSeconds(eta: string): number {
  const t = eta.trim().toLowerCase();
  if (!t) return 30;
  if (t.startsWith("al momento")) return 1;
  const range = t.match(/(\d+)\s*[–-]\s*(\d+)\s*(s|min|h)\b/);
  if (range) return Math.round(((Number(range[1]) + Number(range[2])) / 2) * unit(range[3]));
  const one = t.match(/(\d+)\s*(s|min|h)\b/);
  if (one) return Number(one[1]) * unit(one[2]);
  if (t.includes("minutos")) return 180;
  return 30;
}

const unit = (u: string) => (u === "s" ? 1 : u === "min" ? 60 : 3600);

/** «al momento», «unos 40 s», «unos 3 min» o «más de una hora». */
export function etaText(seconds: number): string {
  if (seconds < 15) return "al momento";
  if (seconds < 60) return `unos ${Math.round(seconds / 5) * 5} s`;
  if (seconds < 3600) return `unos ${Math.round(seconds / 60)} min`;
  return "más de una hora";
}

export interface BatchInfo {
  seconds: number;
  /** Lo que cierran o cortan, sin repetir. */
  closes: string[];
  reboot: boolean;
}

/** Suma lo de varios arreglos. `info` trae lo del catálogo; lo que no esté cuenta como medio minuto sin cierres. */
export function sumBatch(ids: string[], info: Record<string, { eta: string; closes: string | null; reboot: boolean } | undefined>): BatchInfo {
  let seconds = 0;
  let reboot = false;
  const closes: string[] = [];
  for (const id of ids) {
    const t = info[id];
    seconds += etaSeconds(t?.eta ?? "");
    if (t?.reboot) reboot = true;
    if (t?.closes && !closes.includes(t.closes)) closes.push(t.closes);
  }
  return { seconds, closes, reboot };
}

/** «unos 3 min · cierra las carpetas abiertas · reinicia». */
export function batchText(b: BatchInfo): string {
  return [etaText(b.seconds), ...b.closes, b.reboot ? "reinicia" : null].filter(Boolean).join(" · ");
}
