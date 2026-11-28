// Desinstalar varios programas de una vez: la cola va uno detrás de otro, primero los que se quitan en
// silencio y después los que abren su asistente (la cola espera a que cada uno termine).
export type RunState = "pending" | "running" | "ok" | "error" | "skipped";

export interface RunResult {
  st: RunState;
  msg: string;
  /** El desinstalador pidió reiniciar el equipo. */
  reboot?: boolean;
}

/** Primero los silenciosos; entre iguales se mantiene el orden en que se eligieron. */
export function queueOrder<T extends { silent: boolean }>(programs: T[]): T[] {
  return [...programs].sort((a, b) => Number(b.silent) - Number(a.silent));
}

export interface BatchSummary {
  ok: number;
  failed: number;
  skipped: number;
  reboot: number;
}

export function summarizeBatch(status: Record<string, RunResult | undefined>, ids: string[]): BatchSummary {
  const sum: BatchSummary = { ok: 0, failed: 0, skipped: 0, reboot: 0 };
  for (const id of ids) {
    const r = status[id];
    if (!r) continue;
    if (r.st === "ok") {
      sum.ok++;
      if (r.reboot) sum.reboot++;
    } else if (r.st === "error") sum.failed++;
    else if (r.st === "skipped") sum.skipped++;
  }
  return sum;
}

/** «Hecho: 4 · Falló: 1 · Sin hacer: 1 · Piden reiniciar el equipo: 2». Solo lo que no es cero (salvo «Hecho»). */
export function summaryText(s: BatchSummary): string {
  const parts = [`Hecho: ${s.ok}`];
  if (s.failed) parts.push(`Falló: ${s.failed}`);
  if (s.skipped) parts.push(`Sin hacer: ${s.skipped}`);
  if (s.reboot) parts.push(`${s.reboot === 1 ? "Pide" : "Piden"} reiniciar el equipo: ${s.reboot}`);
  return parts.join(" · ");
}
