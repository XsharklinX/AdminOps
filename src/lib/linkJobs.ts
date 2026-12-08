// Lo que está en marcha en los equipos enlazados (limpiar, instalar, revisar): vive fuera de las ventanas, para que
// cerrar «Administrar» no pierda de vista lo que el otro equipo sigue haciendo. La franja de abajo (`LinkTray`) lo
// enseña, y cada pestaña lo lee de aquí al volver a abrirse.
import { listen } from "@tauri-apps/api/event";
import { useSyncExternalStore } from "react";
import { linkApi, type LinkAction } from "./pcLink";

export interface LinkJob {
  id: string;
  /** El equipo (identificador del enlace) y cómo se llama. */
  pc: string;
  pcName: string;
  /** clean · install · review. */
  kind: string;
  /** Qué dentro de su tipo (el programa que se instala). */
  key: string;
  /** «limpieza», «instalando Zoom»: lo que se lee en la franja. */
  label: string;
  /** Por dónde va, según el otro equipo. */
  step: string;
  started: number;
  state: "running" | "ok" | "error";
  /** Cómo acabó, en una frase. */
  text: string;
  result?: unknown;
  ended: number;
}

let jobs: LinkJob[] = [];
const subs = new Set<() => void>();
const emit = () => subs.forEach((s) => s());
const patch = (id: string, p: Partial<LinkJob>) => {
  jobs = jobs.map((j) => (j.id === id ? { ...j, ...p } : j));
  emit();
};

let wired = false;
function wire() {
  if (wired) return;
  wired = true;
  listen<{ job: string; step: string }>("link://progress", ({ payload }) => {
    if (payload.step) patch(payload.job, { step: payload.step });
  }).catch(() => {
    wired = false;
  });
}

/** Cuántos trabajos terminados se recuerdan por equipo (para que la pestaña enseñe el último resultado). */
const KEEP = 30;

/**
 * Lanza algo que tarda en un equipo enlazado y lo deja a la vista. `done` cuenta el resultado en una frase.
 * La promesa es la de la orden: quien la lance puede seguir usándola, o no.
 */
export function runJob<T>(pc: { id: string; name: string; ip: string }, kind: string, key: string, label: string, action: LinkAction, done: (r: T) => string): Promise<T> {
  wire();
  const id = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const finished = jobs.filter((j) => j.state !== "running");
  jobs = [...jobs.filter((j) => j.state === "running"), ...finished.slice(-KEEP), { id, pc: pc.id, pcName: pc.name, kind, key, label, step: "", started: Date.now(), state: "running", text: "", ended: 0 }];
  emit();
  return linkApi.call<T>(pc.id, pc.ip, action, id).then(
    (r) => {
      patch(id, { state: "ok", text: done(r), result: r, ended: Date.now() });
      return r;
    },
    (e) => {
      patch(id, { state: "error", text: String(e), ended: Date.now() });
      throw e;
    },
  );
}

/** Lo quita de la franja (sigue valiendo como último resultado de su pestaña). */
const hidden = new Set<string>();
export function dismissJob(id: string) {
  hidden.add(id);
  // Lista nueva: quien la lee solo repinta si cambia.
  jobs = [...jobs];
  emit();
}
export const jobHidden = (id: string) => hidden.has(id);

const subscribe = (s: () => void) => {
  subs.add(s);
  return () => void subs.delete(s);
};
export const useLinkJobs = () => useSyncExternalStore(subscribe, () => jobs);
/** La lista de ahora mismo, fuera de un componente. */
export const currentJobs = () => jobs;

/** El último trabajo de ese tipo en ese equipo (y de ese programa, si se dice). */
export function lastJob(list: LinkJob[], pc: string, kind: string, key?: string): LinkJob | null {
  for (let i = list.length - 1; i >= 0; i--) {
    const j = list[i];
    if (j.pc === pc && j.kind === kind && (key === undefined || j.key === key)) return j;
  }
  return null;
}

/** «2 min», «40 s»: lo que lleva. */
export function elapsedText(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  return s < 60 ? `${s} s` : `${Math.floor(s / 60)} min`;
}
