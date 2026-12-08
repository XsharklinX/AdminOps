// El Panel del modo usuario: qué herramientas, qué arreglos rápidos y qué problemas comunes enseña.
// De fábrica sale todo; el técnico lo recorta por equipo en Ajustes → Modo usuario (`userpanel.rs`).
import { useSyncExternalStore } from "react";
import { invoke } from "./api";
import type { Symptom } from "./api/remote";

export type UserToolId = "rec" | "clip" | "speed" | "note" | "help" | "teams" | "mail";
export type UserFixId = "space" | "dns" | "explorer" | "printer";

/** Lo que el técnico ha decidido para este equipo. `null` en una lista: todas las de fábrica. */
export interface UserPanelConfig {
  tools: UserToolId[] | null;
  fixes: UserFixId[] | null;
  hideSymptoms: boolean;
  hideData: boolean;
  /** Programas de la oficina: ids del catálogo que el usuario puede instalar. */
  apps: string[];
}

export const USER_PANEL_DEFAULT: UserPanelConfig = { tools: null, fixes: null, hideSymptoms: false, hideData: false, apps: [] };

/** Las herramientas, en el orden de fábrica. Los mismos nombres y colores que en la barra de uso rápido. */
export const USER_TOOLS: { id: UserToolId; name: string; hint: string; color: string }[] = [
  { id: "rec", name: "Grabar pantalla", hint: "Graba lo que pasa para enseñárselo a tu técnico", color: "#f87171" },
  { id: "clip", name: "Captura de pantalla", hint: "Recorta una zona de la pantalla y la copia", color: "#a78bfa" },
  { id: "speed", name: "Velocidad de internet", hint: "Mide la bajada, la subida y el retardo", color: "#22d3ee" },
  { id: "note", name: "Notas", hint: "Apunta algo rápido sin abrir nada más", color: "#f5b84b" },
  { id: "help", name: "Asistencia rápida", hint: "Para que tu técnico vea tu pantalla con un código", color: "#f472b6" },
  { id: "teams", name: "Teams", hint: "Abre Microsoft Teams", color: "#7b83eb" },
  { id: "mail", name: "Correo", hint: "Abre tu programa de correo", color: "#28a8ea" },
];

/**
 * Los arreglos rápidos: nombrados por lo que le pasa a la persona, y solo los que funcionan sin administrador.
 * `action`: la acción del registro que se ejecuta (la impresora va aparte: cancela los documentos propios).
 */
export const USER_FIXES: { id: UserFixId; title: string; hint: string; color: string; action?: string }[] = [
  { id: "space", title: "Liberar espacio", hint: "Borra archivos temporales. No toca nada tuyo.", color: "#3ecf8e", action: "cleanup.user-temp" },
  { id: "dns", title: "Internet va raro", hint: "Algunas webs no cargan: reinicia la memoria de direcciones.", color: "#22d3ee", action: "cleanup.dns-cache" },
  { id: "explorer", title: "La barra de tareas o las carpetas se colgaron", hint: "Reinicia el Explorador de Windows. No cierra tus programas.", color: "#a78bfa", action: "repair.explorer" },
  { id: "printer", title: "La impresora no imprime", hint: "Quita tus documentos atascados en la cola.", color: "#94a3b8" },
];

/** Los seis problemas más habituales de la oficina. `space` no es un problema guiado: abre la pantalla de Espacio. */
export const USER_SYMPTOMS: { id: Symptom | "space"; title: string }[] = [
  { id: "internet", title: "No hay Internet" },
  { id: "printer", title: "No imprime" },
  { id: "audio", title: "No se oye o no me oyen" },
  { id: "slow", title: "Va lento" },
  { id: "space", title: "Me quedé sin espacio" },
  { id: "keyboard", title: "El teclado no escribe" },
];

/** Lo que se ve, en el orden que eligió el técnico; lo que esta versión no conoce se salta. */
export function visibleTools(c: UserPanelConfig) {
  if (!c.tools) return USER_TOOLS;
  return c.tools.flatMap((id) => USER_TOOLS.filter((t) => t.id === id));
}
export function visibleFixes(c: UserPanelConfig) {
  if (!c.fixes) return USER_FIXES;
  const on = new Set<string>(c.fixes);
  return USER_FIXES.filter((f) => on.has(f.id));
}

/** Para guardar: una lista con todo y en su orden de fábrica es «de fábrica» (`null`), así lo nuevo de otra versión sale solo. */
export function compact<T extends string>(list: T[], all: readonly T[]): T[] | null {
  return list.length === all.length && list.every((x, i) => x === all[i]) ? null : list;
}

/** «94 Mb de bajada · 21 de subida · 12 ms». */
export function speedLine(r: { downloadMbps: number; uploadMbps: number; latencyMs: number }): string {
  const n = (v: number) => (v >= 10 ? Math.round(v).toLocaleString("es") : v.toLocaleString("es", { maximumFractionDigits: 1 }));
  return `${n(r.downloadMbps)} Mb de bajada · ${n(r.uploadMbps)} de subida · ${Math.round(r.latencyMs)} ms`;
}

/** Los datos del equipo en texto, para pegarlos en un mensaje o dictarlos. Lo vacío no sale. */
export function machineDataText(rows: [string, string][]): string {
  return rows
    .filter(([, v]) => v.trim())
    .map(([k, v]) => `${k}: ${v}`)
    .join("\n");
}

// ---------- lo guardado en este equipo ----------

let current: UserPanelConfig = USER_PANEL_DEFAULT;
let asked = false;
const subs = new Set<() => void>();
const set = (c: UserPanelConfig) => {
  current = c;
  subs.forEach((f) => f());
};

function clean(raw: Partial<UserPanelConfig> | null | undefined): UserPanelConfig {
  const r = raw ?? {};
  return {
    tools: Array.isArray(r.tools) ? r.tools : null,
    fixes: Array.isArray(r.fixes) ? r.fixes : null,
    hideSymptoms: !!r.hideSymptoms,
    hideData: !!r.hideData,
    apps: Array.isArray(r.apps) ? r.apps : [],
  };
}

export const userPanelApi = {
  /** Vuelve a leer lo guardado. Si no se puede leer, se queda lo de fábrica. */
  load: () =>
    invoke<UserPanelConfig>("user_panel_get").then(
      (c) => set(clean(c)),
      () => {},
    ),
  /** Solo en modo técnico (administrador). */
  save: async (c: UserPanelConfig) => {
    await invoke<void>("user_panel_set", { panel: c });
    set(c);
  },
};

/** «Programas de la oficina»: instala uno de los que eligió el técnico, sin pedir administrador. */
export const installUserApp = (id: string) => invoke<string>("user_app_install", { id });

/** Lo que responde el programa cuando hace falta administrador: la tarjeta pasa a «Pídelo a tu técnico». */
export const needsAdmin = (message: string) => /necesita administrador/i.test(message);

// ---------- las vistas del Panel del usuario ----------

/** Inicio, sus herramientas en grande o los programas de la oficina: las tres viven en la pantalla «Panel». */
export type UserView = "home" | "tools" | "apps";
let view: UserView = "home";
const viewSubs = new Set<() => void>();
export function setUserView(v: UserView) {
  if (v === view) return;
  view = v;
  viewSubs.forEach((f) => f());
}
export function useUserView(): UserView {
  return useSyncExternalStore(
    (f) => {
      viewSubs.add(f);
      return () => void viewSubs.delete(f);
    },
    () => view,
  );
}

/** Lo que el técnico decidió para el Panel de los usuarios de este equipo (de fábrica mientras se lee). */
export function useUserPanel(): UserPanelConfig {
  if (!asked) {
    asked = true;
    void userPanelApi.load();
  }
  return useSyncExternalStore(
    (f) => {
      subs.add(f);
      return () => void subs.delete(f);
    },
    () => current,
  );
}
