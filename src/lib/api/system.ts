// El equipo en vivo, el motor de ajustes, bloatware, inicio y usuario destino.
import { invoke } from "./core";

export interface SystemInfo {
  hostName: string;
  osName: string;
  osVersion: string;
  kernelVersion: string;
  cpuBrand: string;
  physicalCores: number;
  logicalCores: number;
  totalMemory: number;
  bootTime: number;
}

export interface DiskInfo {
  mount: string;
  name: string;
  fileSystem: string;
  kind: string;
  total: number;
  available: number;
  removable: boolean;
}

export interface ProcessInfo {
  pid: number;
  name: string;
  cpu: number;
  memory: number;
}

export interface LiveMetrics {
  cpuTotal: number;
  cpuPerCore: number[];
  memoryUsed: number;
  memoryTotal: number;
  swapUsed: number;
  swapTotal: number;
  uptime: number;
  processCount: number;
  netRxPerSec: number;
  netTxPerSec: number;
  disks: DiskInfo[];
  topProcesses: ProcessInfo[];
}

// La UI solo puede llamar a estos comandos concretos: nunca se envían
// scripts o comandos libres al backend.
export const api = {
  isAdmin: () => invoke<boolean>("is_admin"),
  relaunchAsAdmin: () => invoke<void>("relaunch_as_admin"),
  techOnOpen: () => invoke<{ on: boolean; relaunch: boolean }>("tech_on_open"),
  setTechOnOpen: (on: boolean) => invoke<void>("set_tech_on_open", { on }),
  /** «Volver a modo usuario»: AdminOps otra vez sin administrador, como el usuario de la sesión. */
  relaunchAsUser: () => invoke<void>("relaunch_as_user"),
  systemInfo: () => invoke<SystemInfo>("get_system_info"),
  liveMetrics: () => invoke<LiveMetrics>("get_live_metrics"),
};

// ---------- Motor de ajustes (Fase 2) ----------

export type Risk = "low" | "medium" | "high";
export type TweakStatus = "applied" | "notApplied" | "partial" | "unavailable" | "unknown" | "action";

export interface TweakView {
  id: string;
  name: string;
  description: string;
  category: string;
  risk: Risk;
  kind: "toggle" | "action";
  note: string | null;
  reboot: boolean;
  /** Cuánto tarda («al momento», «unos 15 min»). */
  eta: string;
  /** Lo que cierra o corta mientras se hace. */
  closes: string | null;
  needsAdmin: boolean;
  supported: boolean;
  status: TweakStatus;
  hasBackup: boolean;
  changes: string[];
}

export interface PreviewLine {
  what: string;
  before: string;
  after: string;
  undoable: boolean;
}

export interface TweakPreview {
  id: string;
  name: string;
  reboot: boolean;
  lines: PreviewLine[];
}

/** Lo medido antes y después de una acción (el texto en español lo da `measureApi.text`). */
export interface Measure {
  label: string;
  before: number;
  after: number;
  /** «GB libres», «trabajos», «ms», «», «GB», «s» o «estado». */
  unit: string;
}

export interface OpResult {
  status: TweakStatus;
  message: string;
  restorePointCreated: boolean;
  /** Lo que midió la acción antes y después, si mide algo. El aviso ya lo dice en `message`. */
  measure?: Measure | null;
}

export interface JournalEntry {
  id: number;
  timestamp: number;
  op: "apply" | "revert" | "run" | "restorePoint";
  tweakId: string | null;
  title: string;
  ok: boolean;
  message: string | null;
  reverted: boolean;
  undoable: boolean;
  measure?: Measure | null;
  /** Cuándo se vio que Windows (o una actualización) había cambiado de vuelta este ajuste aplicado (segundos Unix). */
  windowsUndid?: number | null;
}

export interface RestorePoint {
  sequence: number;
  description: string;
  created: string;
}

/** Prefijo de error del backend cuando no se pudo crear el punto de restauración. */
export const RP_FAILED = "RESTORE_POINT_FAILED::";

export const tweaksApi = {
  list: (category?: string) => invoke<TweakView[]>("list_tweaks", { category }),
  apply: (id: string, skipRestorePoint = false) => invoke<OpResult>("apply_tweak", { id, skipRestorePoint }),
  revert: (id: string) => invoke<OpResult>("revert_tweak", { id }),
  run: (id: string) => invoke<OpResult>("run_action", { id }),
  /** Arreglar un hallazgo del diagnóstico (aplica o ejecuta, según el ajuste). */
  fixFinding: (id: string) => invoke<string>("fix_finding", { id }),
  journal: () => invoke<JournalEntry[]>("get_journal"),
  /** Vuelve a mirar los ajustes aplicados (como mucho cada 10 min) y marca los que Windows deshizo. `true`: cambió alguna marca. */
  recheckApplied: () => invoke<boolean>("recheck_applied"),
  /** El diario en PDF (`ids`: solo esas entradas; vacío: todas). Nombre del archivo, o null si se cancela. */
  exportJournalPdf: (ids: number[]) => invoke<string | null>("export_journal_pdf", { ids }),
  index: () => invoke<{ id: string; name: string; description: string; category: string; risk: Risk; note: string | null; eta: string; closes: string | null; reboot: boolean }[]>("tweak_index"),
  revertEntry: (entryId: number) => invoke<OpResult>("revert_entry", { entryId }),
  /** Antes → después de cada cosa que tocarán esos ajustes (solo lee). */
  preview: (ids: string[]) => invoke<TweakPreview[]>("tweak_preview", { ids }),
  createRestorePoint: () => invoke<void>("create_restore_point"),
  listRestorePoints: () => invoke<RestorePoint[]>("list_restore_points"),
  openSystemRestore: () => invoke<void>("open_system_restore"),
};

// ---------- Bloatware, Inicio y usuario destino (Fase 3) ----------

export type Advice = "remove" | "optional" | "keep";

export interface AppView {
  package: string;
  name: string;
  description: string | null;
  note: string | null;
  advice: Advice | null;
  version: string | null;
  publisher: string | null;
  installed: boolean;
  provisioned: boolean;
  reinstallable: boolean;
}

export interface RemoveSummary {
  results: { package: string; ok: boolean; message: string }[];
  restorePointCreated: boolean;
}

export interface StartupItem {
  id: string;
  name: string;
  command: string;
  location: string;
  source: "registry" | "folder" | "task";
  enabled: boolean;
  needsAdmin: boolean;
  publisher: string | null;
  description: string | null;
  target: string | null;
}

export interface TargetUser {
  name: string;
  sid: string;
  redirected: boolean;
  /** La cuenta con la que corre AdminOps (en modo técnico puede no ser la de la sesión). */
  ownName: string;
}

export const systemApi = {
  listApps: () => invoke<AppView[]>("list_apps"),
  removeApps: (packages: string[], skipRestorePoint = false) =>
    invoke<RemoveSummary>("remove_apps", { packages, skipRestorePoint }),
  reinstallApp: (pkg: string) => invoke<void>("reinstall_app", { package: pkg }),
  listStartup: () => invoke<StartupItem[]>("list_startup"),
  /** Devuelve «Programas al iniciar: 14 → 13» si pudo medirlo. */
  setStartupEnabled: (id: string, enabled: boolean) => invoke<string | null>("set_startup_enabled", { id, enabled }),
  targetUser: () => invoke<TargetUser | null>("get_target_user"),
};
