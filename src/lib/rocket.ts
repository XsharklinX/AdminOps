import type { RocketBoost, RocketChange, RocketStatus } from "./api/rocket";
import { bytes } from "./format";

/** «hoy 10:12», «ayer 23:05» o «27/11 09:40» para la hora local que apunta el programa («2026-11-28T10:12:00»). */
export function changeWhen(at: string, now: Date = new Date()): string {
  const d = new Date(at);
  if (Number.isNaN(d.getTime())) return "";
  const hm = `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  const day = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((day(now) - day(d)) / 86_400_000);
  if (diff === 0) return `hoy ${hm}`;
  if (diff === 1) return `ayer ${hm}`;
  return `${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")} ${hm}`;
}

/** «Se ocultó desde su menú hoy 10:12»: qué pasó con la barra, desde dónde y cuándo. */
export function changeLine(c: RocketChange, now: Date = new Date()): string {
  const what = { off: "Se apagó", hidden: "Se ocultó", app: "Pasó a dentro de AdminOps", desktop: "Se activó en el escritorio", reopened: "La reabrió el vigilante" }[c.what];
  const from = { menu: "desde su menú", ajustes: "desde Ajustes", lateral: "desde la barra lateral", bandeja: "desde el menú del reloj", vigilante: "", otro: "" }[c.from];
  const when = changeWhen(c.at, now);
  return [what, from, when].filter(Boolean).join(" ");
}

/** El punto de la barra lateral y su explicación: verde activa, ámbar oculta hasta reiniciar, rojo si se cierra sola, gris el resto. */
export function rocketDot(s: RocketStatus | null, now: Date = new Date()): { tone: "ok" | "warn" | "bad" | "mute"; title: string; active: boolean } {
  if (!s) return { tone: "mute", title: "Barra de uso rápido", active: false };
  const last = s.lastChange ? changeLine(s.lastChange, now) : "";
  const withLast = (text: string) => (last ? `${text}\n${last}` : text);
  if (s.mode === "desktop" && s.gaveUp) return { tone: "bad", title: "La barra de uso rápido se cierra sola: mira el registro", active: false };
  if (s.mode === "desktop" && s.hiddenUntilRestart) return { tone: "warn", title: withLast("Barra de uso rápido: oculta hasta reiniciar. Púlsala para volver a mostrarla en el escritorio."), active: false };
  if (s.mode === "desktop" && s.windowAlive) return { tone: "ok", title: "Barra de uso rápido: activa en el escritorio. Púlsala para sacarla.", active: true };
  if (s.mode === "desktop") return { tone: "mute", title: "Barra de uso rápido: abriéndose en el escritorio.", active: false };
  if (s.mode === "app") return { tone: "mute", title: withLast("Barra de uso rápido: solo dentro de AdminOps. Púlsala para llevarla al escritorio."), active: false };
  return { tone: "mute", title: withLast("Barra de uso rápido: apagada. Púlsala para activarla en el escritorio."), active: false };
}

const MB = 1024 * 1024;

/** La frase de después de optimizar: lo que se notó, sin cifras de relleno. */
/** «Contabilidad», «Contabilidad y Caja», «Contabilidad, Caja y SAP». */
export function listNames(names: string[]): string {
  return names.length <= 1 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} y ${names[names.length - 1]}`;
}

export function rocketSummary(b: RocketBoost): { title: string; line: string; sub: string } {
  const parts: string[] = [];
  // Menos de 50 MB de memoria es ruido de la medida: no se presume de ello.
  if (b.ramFreed >= 50 * MB) parts.push(`${bytes(b.ramFreed)} de memoria liberados`);
  if (b.tempFreed >= MB) parts.push(`${bytes(b.tempFreed)} de temporales borrados`);
  else if (b.tempFiles > 0) parts.push(b.tempFiles === 1 ? "1 temporal borrado" : `${b.tempFiles} temporales borrados`);
  const secs = Math.max(1, Math.round(b.ms / 1000));
  const sub = [`Sin cerrar nada · ${secs} s`];
  if (b.tempSkipped > 0) sub.push(`${b.tempSkipped} en uso, se quedan`);
  if (b.kept?.length) sub.push(`respetados ${listNames(b.kept)}`);
  if (!parts.length) return { title: "Listo", line: "El equipo ya estaba ligero", sub: sub.join(" · ") };
  return { title: "Listo", line: parts.join(" y "), sub: sub.join(" · ") };
}

/** Antes y después de optimizar: el espacio que salió de temporales y cachés, y la memoria libre en %. Los programas de inicio no los toca. */
export function rocketGains(b: RocketBoost): { space: string; free: [number, number] | null } {
  const freePct = (used: number) => Math.round(100 - (used / b.ramTotal) * 100);
  return {
    space: b.tempFreed > 0 ? bytes(b.tempFreed) : "nada que borrar",
    free: b.ramTotal > 0 ? [freePct(b.ramUsedBefore), freePct(b.ramUsedAfter)] : null,
  };
}

/** Se ve la animación entera aunque la limpieza termine antes (y no parece que no hizo nada). */
export const ROCKET_MIN_MS = 2400;
/** Cuánto se queda el resultado a la vista antes de plegarse. */
export const ROCKET_RESULT_MS = 6500;

/** Memoria en uso → color del anillo: verde, ámbar desde el 80 %, rojo desde el 90 %. */
export function memLevel(pct: number): "ok" | "warn" | "bad" {
  return pct >= 90 ? "bad" : pct >= 80 ? "warn" : "ok";
}

/** Dos minutos seguidos por encima del 90 %: el cohete late y pide que lo toquen. */
export const NUDGE_AFTER_MS = 120_000;
export function shouldNudge(highSince: number | null, now: number): boolean {
  return highSince !== null && now - highSince >= NUDGE_AFTER_MS;
}

/** Tamaño de cada panel al lado de la burbuja (px de la página, antes del tamaño elegido). */
export const BUBBLE = 68;
export const PANEL_W = 344;
export const PANEL_H = { progress: 152, result: 124, nudge: 68, auto: 68, error: 68, hung: 100, menu: 320, deep: 222, details: 236, call: 170 } as const;
export type PanelKind = keyof typeof PANEL_H;

/** Sumas por línea del desglose: la barra más larga es la del que más soltó. */
export function share(n: number, max: number): number {
  return max <= 0 ? 0 : Math.max(4, Math.round((n / max) * 100));
}
