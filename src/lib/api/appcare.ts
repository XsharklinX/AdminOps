// Bloqueo, copia de la configuración, cuidado de la app y errores de Windows.
import { invoke } from "./core";

// ---------- Bloqueo de la app y copia de la configuración (v0.23) ----------

export interface LockStatus {
  enabled: boolean;
  kind: "pin" | "password" | "";
  idleMinutes: number;
  waitSecs: number;
}

export const lockApi = {
  status: () => invoke<LockStatus>("lock_status"),
  verify: (secret: string) => invoke<boolean>("lock_verify", { secret }),
  verifyWindows: (password: string) => invoke<boolean>("lock_verify_windows", { password }),
  set: (kind: "pin" | "password", secret: string, idleMinutes: number, current: string) => invoke<void>("lock_set", { kind, secret, idleMinutes, current }),
  setIdle: (idleMinutes: number, current: string) => invoke<void>("lock_set_idle", { idleMinutes, current }),
  disable: (current: string) => invoke<void>("lock_disable", { current }),
};

export const configApi = {
  export: (prefs: unknown) => invoke<string | null>("export_config", { prefs }),
  import: () => invoke<unknown | null>("import_config"),
};

// ---------- Cuidado de la app (v1.0) ----------

export interface DataUsage {
  journalEntries: number;
  snapshots: number;
  snapshotsBytes: number;
  reports: number;
  reportsBytes: number;
  speedtests: number;
  logsBytes: number;
}

export interface UpdateInfo {
  current: string;
  latest: string;
  newer: boolean;
  url: string;
  notes: string;
  /** Hay un archivo publicado que AdminOps puede descargar e instalar en este equipo. */
  installable: boolean;
  size: number;
  /** Hay alguna versión publicada en GitHub. */
  published: boolean;
  /** Es la versión portable: «Al cerrar AdminOps» no está disponible. */
  portable?: boolean;
  /** Mismo número que la instalada, pero otro programa: se volvió a publicar corregida (va con `newer`). */
  revised?: boolean;
  /** Cuándo se publicó en GitHub (ISO 8601, "" si no se sabe). */
  publishedAt?: string;
}

/** Cómo se nombra la versión ofrecida: «1.5.4», o «1.5.4 revisada» si se volvió a publicar con el mismo número. */
export function updateLabel(u: { latest: string; revised?: boolean }): string {
  return u.revised ? `${u.latest} revisada` : u.latest;
}

/** Si el equipo tiene la vuelta automática a la versión anterior, y si no, por qué (1.5.4). */
export interface AutoReturn {
  active: boolean;
  /** "ok", "missing", "link", "owner" o "unknown". */
  cause: "ok" | "missing" | "link" | "owner" | "unknown";
  reason: string;
  /** El botón «Repararlo» sirve (la causa es el dueño de la carpeta). */
  canRepair: boolean;
}

export const appcareApi = {
  autostart: () => invoke<boolean>("autostart_enabled"),
  setAutostart: (enabled: boolean) => invoke<void>("set_autostart", { enabled }),
  usage: () => invoke<DataUsage>("data_usage"),
  cleanup: (months: number, journal: boolean, snapshots: boolean, reports: boolean) =>
    invoke<{ journal: number; snapshots: number; reports: number; freed: number }>("data_cleanup", { months, journal, snapshots, reports }),
  checkUpdate: () => invoke<UpdateInfo>("check_update"),
  /**
   * Descarga la versión nueva, comprueba su huella SHA-256 y la instala sola: "installer" (el instalador
   * actualiza sin preguntar y vuelve a abrir AdminOps), "portable" (se cambia al cerrarse y se vuelve a
   * abrir) o "portable-manual" (la carpeta no se puede cambiar: se enseña el .zip).
   * `onClose`: la descarga y la comprobación se hacen ya, pero el instalador se abre al cerrar AdminOps ("later").
   */
  installUpdate: (onClose = false) =>
    invoke<{ how: "installer" | "portable" | "portable-manual" | "later"; verified: "both" | "one" | "none"; sha256: string }>("install_update", { onClose }),
  /** La versión que se instalará al cerrar AdminOps (null si no hay ninguna pendiente). */
  updatePending: () => invoke<string | null>("update_pending"),
  /** Descarta la actualización pendiente de «Al cerrar AdminOps». */
  updatePendingCancel: () => invoke<void>("update_pending_cancel"),
  autoReturn: () => invoke<AutoReturn>("auto_return_status"),
  /** Pone a los administradores como dueños de la carpeta del instalador (modo técnico). */
  autoReturnRepair: () => invoke<AutoReturn>("auto_return_repair"),
  openRelease: (url: string) => invoke<void>("open_release_page", { url }),
  /** El Setup de la versión anterior, guardado al actualizar (null si no hay uno que sirva). */
  previous: () => invoke<PreviousVersion | null>("previous_version"),
  /** Abre el instalador de la versión anterior en modo «volver». Devuelve su versión. */
  rollback: (acceptData: boolean) => invoke<string>("rollback_previous", { acceptData }),
};

/** La versión anterior guardada para poder volver (1.5). */
export interface PreviousVersion {
  version: string;
  size: number;
  savedAt: number;
  /** Los datos de ahora los lee también la versión anterior. */
  compatible: boolean;
}

// ---------- Errores de Windows (vigilancia) ----------

export interface WindowsAlert {
  id: string;
  time: number;
  key: string;
  level: "bad" | "warn" | "info";
  title: string;
  detail: string;
  explanation: string;
  advice: string;
  page: string | null;
  count: number;
  read: boolean;
  /** Lo que lo arregla, si AdminOps puede hacerlo. */
  fix: AlertFix | null;
  /** Sin notificación ni mensaje: un juego que se cerró con error (suele ser al salir con Alt+F4). */
  quiet?: boolean;
}

export interface AlertFix {
  label: string;
  kind: string;
  id: string;
}

/** Un aviso silenciado en este equipo. */
export interface MutedAlert {
  key: string;
  title: string;
  detail: string;
  at: number;
}

export const alertsApi = {
  list: () => invoke<WindowsAlert[]>("list_windows_alerts"),
  markRead: () => invoke<void>("mark_windows_alerts_read"),
  clear: () => invoke<void>("clear_windows_alerts"),
  dismiss: (id: string) => invoke<void>("dismiss_windows_alert", { id }),
  /** Arregla el aviso (por su clave): limpia, repara o reinicia lo que toque. */
  fix: (key: string) => invoke<string>("fix_windows_alert", { key }),
  mute: (id: string) => invoke<void>("mute_windows_alert", { id }),
  unmute: (key: string) => invoke<void>("unmute_windows_alert", { key }),
  muted: () => invoke<MutedAlert[]>("muted_windows_alerts"),
  checkNow: () => invoke<WindowsAlert[]>("check_windows_now"),
};
