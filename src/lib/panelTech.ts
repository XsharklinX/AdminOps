// El Panel del técnico: quién causa cada medidor, qué herramientas salen y qué se puede hacer con lo reciente.
import type { JournalEntry, LiveMetrics, Risk } from "./api";
import { bytes } from "./format";
import { aboutProcess } from "./slowdown";
import { boardOrder, rowAlerts, type BoardRow, type Tone } from "./pcLink";

const GB = 1024 ** 3;

/** Lo que va debajo de un medidor: quién lo causa y, si tiene sentido, qué hacer. */
export interface Culprit {
  text: string;
  /** Un programa del usuario que se puede cerrar. */
  close?: { pid: number; name: string };
  /** O la pantalla donde se ve entero. */
  go?: { page: "processes" | "space" | "network"; label: string };
}

/** «chrome.exe» → «chrome». */
export const programName = (name: string) => name.replace(/\.exe$/i, "");

type ForCulprits = Pick<LiveMetrics, "memoryTotal" | "topProcesses" | "netRxPerSec" | "netTxPerSec">;

/**
 * Quién está detrás de cada número de «En vivo». Un programa del usuario se ofrece cerrar; lo que es de Windows
 * se nombra y se manda a Procesos, donde se explica. Con todo tranquilo se dice, sin ofrecer nada.
 */
export function culprits(m: ForCulprits, system: { available: number; total: number } | null): { cpu: Culprit; mem: Culprit; disk: Culprit | null; net: Culprit } {
  const who = (p: { pid: number; name: string }, value: string): Culprit =>
    aboutProcess(p.name) === null ? { text: `${programName(p.name)} · ${value}`, close: { pid: p.pid, name: p.name } } : { text: `${programName(p.name)} · ${value}`, go: { page: "processes", label: "Ver" } };
  const byCpu = [...m.topProcesses].sort((a, b) => b.cpu - a.cpu)[0];
  const byMem = [...m.topProcesses].sort((a, b) => b.memory - a.memory)[0];
  const cpu: Culprit = byCpu && byCpu.cpu >= 10 ? who(byCpu, `${Math.round(byCpu.cpu)} %`) : { text: "Nada lo carga ahora" };
  const mem: Culprit = byMem && byMem.memory >= Math.min(GB, m.memoryTotal * 0.1) ? who(byMem, bytes(byMem.memory)) : { text: "Ningún programa destaca" };
  const low = system && system.total > 0 && (system.available < 10 * GB || system.available / system.total < 0.1);
  const disk: Culprit | null = system ? (low ? { text: "Queda poco espacio", go: { page: "space", label: "Liberar" } } : { text: "Espacio de sobra" }) : null;
  // Medio megabyte por segundo sostenido ya se nota en una oficina.
  const net: Culprit = m.netRxPerSec + m.netTxPerSec >= 512 * 1024 ? { text: "Hay tráfico ahora", go: { page: "network", label: "Ver" } } : { text: "Sin tráfico apreciable" };
  return { cpu, mem, disk, net };
}

/** Las herramientas del Panel, en su orden de fábrica. */
export const TECH_TOOLS = ["temp", "rec", "clip", "speed", "rp", "explorer", "dns", "space", "sfc"] as const;
export type TechTool = (typeof TECH_TOOLS)[number];

/** Las que se ven, en el orden elegido. Sin elección (o con una que ya no dice nada), las de fábrica. */
export function visibleTechTools(saved: string[] | null | undefined): TechTool[] {
  if (!saved) return [...TECH_TOOLS];
  const known = saved.filter((id, i): id is TechTool => (TECH_TOOLS as readonly string[]).includes(id) && saved.indexOf(id) === i);
  return known;
}

/** Marca o desmarca una herramienta; lo marcado queda en el orden de fábrica. Con todas, vuelve a «de fábrica» (`null`). */
export function toggleTechTool(saved: string[] | null | undefined, id: TechTool): string[] | null {
  const now = new Set<string>(visibleTechTools(saved));
  if (now.has(id)) now.delete(id);
  else now.add(id);
  const next = TECH_TOOLS.filter((t) => now.has(t));
  return next.length === TECH_TOOLS.length ? null : next;
}

/** Lo que se puede hacer con una entrada de la actividad reciente. */
export interface ActivityRow {
  entry: JournalEntry;
  /** Lo que consiguió («Liberados 4,2 GB»), si lo dijo. */
  result: string | null;
  canUndo: boolean;
  /** Repetirla: solo acciones de «ejecutar» de riesgo bajo (las que su pantalla hace sin preguntar) que ni reinician ni cierran programas. */
  canRepeat: boolean;
}

export function activityRows(journal: JournalEntry[], catalog: Record<string, { closes: string | null; reboot: boolean; risk: Risk }>): ActivityRow[] {
  const seen = new Set<string>();
  return journal.map((entry) => {
    const info = entry.tweakId ? catalog[entry.tweakId] : undefined;
    // Una misma acción repetida varias veces solo ofrece «Repetir» en la más reciente.
    const first = !!entry.tweakId && !seen.has(entry.tweakId);
    if (entry.tweakId) seen.add(entry.tweakId);
    return {
      entry,
      result: entry.message?.trim() || null,
      canUndo: entry.ok && entry.undoable && !entry.reverted && entry.op !== "revert",
      canRepeat: first && entry.ok && entry.op === "run" && !!info && info.risk === "low" && !info.reboot && !info.closes,
    };
  });
}

/** Un equipo enlazado que pide atención, listo para una fila del Panel. */
export interface OfficeRow {
  row: BoardRow;
  tone: Tone;
  text: string;
  /** Lo que escribió la persona al pedir ayuda. */
  help: string | null;
  /** No responde y se puede encender por la red. */
  wake: boolean;
}

/** Los enlazados que piden atención (primero lo grave) y cuántos van bien. */
export function officeRows(rows: BoardRow[]): { attention: OfficeRow[]; fine: number } {
  const attention: OfficeRow[] = [];
  let fine = 0;
  for (const row of boardOrder(rows)) {
    const alerts = rowAlerts(row);
    if (row.state === "ok" && !alerts.length) {
      fine++;
      continue;
    }
    const answering = row.state === "ok";
    attention.push({
      row,
      tone: alerts.some((a) => a.tone === "bad") ? "bad" : answering ? "warn" : alerts[0]?.tone ?? "mute",
      text: alerts.map((a) => a.text).join(" · "),
      help: (answering && row.status?.help?.text) || null,
      wake: !answering && row.canWake,
    });
  }
  return { attention, fine };
}
