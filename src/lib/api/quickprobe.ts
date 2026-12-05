// Ctrl+K con una IP o una ruta de red: ping, un puerto y abrir la carpeta compartida (quickprobe.rs).
import { invoke } from "./core";

export interface QuickPing {
  ip: string;
  /** Milisegundos de la respuesta; null si no respondió. */
  ms: number | null;
}

export const quickProbeApi = {
  ping: (target: string) => invoke<QuickPing>("quick_ping", { target }),
  port: (target: string, port: number) => invoke<boolean>("quick_port", { target, port }),
  openShare: (target: string) => invoke<void>("open_share", { target }),
};

/** Lo que dice el ping en una línea. */
export function pingText(p: QuickPing): string {
  return p.ms === null ? `No responde al ping (${p.ip}). Puede estar apagado o tener el ping cerrado.` : `Responde en ${p.ms} ms (${p.ip})`;
}

/** El servidor de una ruta \\servidor\carpeta. */
export function shareHost(path: string): string {
  return path.replace(/^\\+/, "").split("\\")[0];
}
