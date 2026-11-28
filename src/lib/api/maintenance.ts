// Mantenimiento a fondo y seguridad.
import { listen } from "@tauri-apps/api/event";
import { invoke } from "./core";
import { type SoftwareUpdate } from "./tools";

// ---------- Mantenimiento a fondo (v0.15) ----------

export interface InstalledProgram {
  id: string;
  name: string;
  publisher: string | null;
  version: string | null;
  installed: string | null;
  size: number | null;
  installLocation: string | null;
  silent: boolean;
  /** MSI | Inno Setup | NSIS | Propio (vacío: solo con su asistente). */
  silentKind: string;
  repairable: boolean;
  /** Runtimes, redistribuibles, drivers. */
  component: boolean;
  orphan: boolean;
  perUser: boolean;
}

export interface Leftover {
  kind: "folder" | "shortcut" | "registry";
  path: string;
  size: number;
  files: number;
}

export const programsApi = {
  list: () => invoke<InstalledProgram[]>("list_programs"),
  uninstall: (id: string, silent: boolean) => invoke<{ removed: boolean; message: string; leftovers: Leftover[]; reboot: boolean }>("uninstall_program", { id, silent }),
  removeLeftovers: (id: string, paths: string[]) => invoke<number>("remove_leftovers", { id, paths }),
  removeOrphan: (id: string) => invoke<void>("remove_orphan_entry", { id }),
  scanLeftovers: (id: string) => invoke<Leftover[]>("scan_leftovers", { id }),
  repair: (id: string) => invoke<string>("repair_program", { id }),
};

export interface UpdateHistoryEntry {
  title: string;
  date: string | null;
  result: "ok" | "partial" | "failed" | "aborted" | "progress";
  code: string | null;
  explanation: string | null;
}

export interface PendingUpdate {
  id: string;
  title: string;
  kb: string | null;
  size: number;
  hidden: boolean;
  driver: boolean;
}

/** La causa de un fallo de Windows Update, comprobada en este equipo. */
export interface UpdateCause {
  kind: "esp" | "disk" | "service" | "reboot" | "components" | "clock";
  /** Una frase con el dato medido. */
  sentence: string;
  /** El arreglo que toca primero (id del catálogo); sin él, no hay arreglo automático. */
  fix: string | null;
}

/** Avance de una actualización mientras se descarga e instala (evento `wu-progress`). */
export interface UpdateProgress {
  id: string;
  phase: "downloading" | "installing" | "done" | "reboot" | "failed";
  percent: number | null;
  bytes: number | null;
  total: number | null;
  code?: string | null;
  explanation?: string | null;
}

/** Se suscribe al avance de las actualizaciones; devuelve cómo darse de baja. */
export function onUpdateProgress(cb: (p: UpdateProgress) => void): () => void {
  let off: (() => void) | null = null;
  let gone = false;
  listen<UpdateProgress>("wu-progress", (e) => cb(e.payload))
    .then((u) => {
      if (gone) u();
      else off = u;
    })
    .catch(() => {});
  return () => {
    gone = true;
    off?.();
  };
}

export const updateApi = {
  /** Quita una actualización (por su número KB) y pausa las actualizaciones 7 días. Devuelve qué pasó. */
  uninstall: (kb: string, cumulative: boolean) => invoke<string>("update_uninstall", { kb, cumulative }),
  /** La causa del código en este equipo, o null si no se puede afirmar ninguna. */
  cause: (code: string) => invoke<UpdateCause | null>("update_cause", { code }),
  /** Descarga e instala; el avance de cada una llega por `onUpdateProgress`. */
  install: (ids: string[]) => invoke<UpdateProgress[]>("update_install", { ids }),
  /** ¿Sigue una instalación en marcha? Lo sabe el programa (la pantalla puede haberse cerrado y vuelto a abrir). */
  installRunning: () => invoke<boolean>("update_install_running"),
  history: () => invoke<UpdateHistoryEntry[]>("update_history"),
  pauseState: () => invoke<{ pausedUntil: string | null }>("update_pause_state"),
  pause: (days: number) => invoke<void>("update_pause", { days }),
  pending: () => invoke<PendingUpdate[]>("pending_updates"),
  setHidden: (id: string, title: string, hidden: boolean) => invoke<void>("set_update_hidden", { id, title, hidden }),
};

export interface BootAnalysis {
  boots: { time: string; totalMs: number; mainMs: number; postMs: number }[];
  culprits: { kind: "app" | "driver" | "service" | "device" | "other"; name: string; times: number; avgDelayMs: number }[];
}

export interface MaintenanceSchedule {
  weeks: number;
  day: string;
  time: string;
  tasks: string[];
}

export const maintenanceApi = {
  boot: () => invoke<BootAnalysis>("boot_analysis"),
  restoreStorage: () => invoke<{ used: number; max: number; count: number; oldest: string | null; newest: string | null }>("restore_storage"),
  deleteOldRestorePoints: () => invoke<number>("delete_old_restore_points"),
  driverBackups: () => invoke<{ name: string; drivers: number; size: number }[]>("list_driver_backups"),
  restoreDrivers: (name: string) => invoke<string>("restore_drivers", { name }),
  schedule: () =>
    invoke<{
      enabled: boolean;
      schedule: MaintenanceSchedule;
      available: [string, string][];
      lastRun: string | null;
      lastResult: number | null;
      nextRun: string | null;
      portable: boolean;
    }>("maintenance_schedule"),
  setSchedule: (schedule: MaintenanceSchedule | null) => invoke<void>("set_maintenance_schedule", { schedule }),
};

// ---------- Seguridad (v0.16) ----------

export interface SecurityCheck {
  id: string;
  label: string;
  /** "info": un dato; no suma ni resta en la nota. */
  status: "ok" | "warn" | "bad" | "unknown" | "info";
  detail: string;
  weight: number;
  fix: { label: string; page: string | null; focus: string | null; tool: string | null } | null;
}

export interface SecurityAudit {
  score: number;
  checks: SecurityCheck[];
  vulnerable: SoftwareUpdate[];
}

export interface BitlockerVolume {
  drive: string;
  protection: number;
  conversion: number;
  percent: number;
  hasRecoveryKey: boolean;
}

export interface SuspiciousItem {
  kind: "task" | "service" | "startup" | "hosts";
  name: string;
  detail: string;
  reason: string;
  id: string | null;
}

/** Un antivirus de terceros que ya no protege, y con qué programa instalado se quita. */
export interface StaleAv {
  name: string;
  state: "off" | "on" | "snoozed" | "expired";
  programs: { id: string; name: string }[];
}
export interface AvStaleInfo {
  /** Hay un antivirus caducado o apagado y nadie protege. */
  issue: boolean;
  stale: StaleAv[];
  defenderOn: boolean;
}
export interface AvRemoveResult {
  removed: boolean;
  message: string;
  reboot: boolean;
  /** Defender se encendió solo al quitar el otro. */
  defenderOn: boolean;
}

export const securityApi = {
  /** ¿Hay un antivirus caducado o apagado con Defender sin proteger? Solo lee. */
  avStale: () => invoke<AvStaleInfo>("av_stale_check"),
  /** Quita el antivirus caducado y mira si Defender se enciende solo. */
  avRemove: (programId: string) => invoke<AvRemoveResult>("av_remove_stale", { programId }),
  /** Enciende Defender (pide Modo técnico). */
  avEnableDefender: () => invoke<string>("av_enable_defender"),
  audit: () => invoke<SecurityAudit>("security_audit"),
  bitlocker: () => invoke<BitlockerVolume[]>("bitlocker_status"),
  keys: () => invoke<{ drive: string; id: string; key: string }[]>("bitlocker_keys"),
  exportKeys: () => invoke<string | null>("bitlocker_export"),
  suspicious: () => invoke<SuspiciousItem[]>("suspicious_items"),
  disableTask: (id: string) => invoke<void>("disable_task", { id }),
  extensions: () => invoke<{ browser: string; profile: string; name: string; id: string; enabled: boolean }[]>("browser_extensions"),
};
