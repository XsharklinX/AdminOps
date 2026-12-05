// Procesos, red, software, espacio y drivers.
import { invoke } from "./core";

// ---------- Fase 8: procesos, red, software, espacio, drivers ----------

export interface ProcessView {
  pid: number;
  parent: number | null;
  name: string;
  exe: string | null;
  user: string | null;
  cpu: number;
  memory: number;
  diskReadPerSec: number;
  diskWritePerSec: number;
  started: number;
  protection: "none" | "sensitive" | "critical" | "self";
  note: string | null;
}

export interface Adapter {
  name: string;
  description: string;
  kind: string;
  linkSpeed: string;
  mac: string;
  ipv4: string[];
  gateway: string[];
  dns: string[];
  dhcp: boolean | null;
  ssid: string | null;
  signal: number | null;
}

export interface PingResult {
  label: string;
  target: string;
  sent: number;
  received: number;
  avgMs: number | null;
  minMs: number | null;
  maxMs: number | null;
}

export interface NetworkReport {
  adapters: Adapter[];
  pings: PingResult[];
  dns: { host: string; ok: boolean; ms: number; addresses: string[] }[];
  internet: boolean;
  captivePortal: boolean;
}

export interface SpeedResult {
  timestamp: number;
  server: string;
  isp: string | null;
  ip: string | null;
  ipv4?: string | null;
  ipv6?: string | null;
  location?: string | null;
  latencyMs: number;
  jitterMs: number;
  downloadMbps: number;
  uploadMbps: number;
  downloadLatencyMs: number | null;
  uploadLatencyMs: number | null;
  transferredMb: number;
}

export interface SpeedMeta {
  clientIp: string | null;
  ipv4: string | null;
  ipv6: string | null;
  isp: string | null;
  location: string | null;
  colo: string | null;
  country: string | null;
}

export interface SpeedProgress {
  phase: "meta" | "latency" | "download" | "upload" | "done";
  mbps: number;
  progress: number;
  latencyMs: number | null;
}

export interface SoftwareUpdate {
  name: string;
  id: string;
  version: string;
  available: string;
  source: string;
}

export interface Freeable {
  /** Clave del sitio: temporales, papelera, Windows.old… */
  key: string;
  name: string;
  detail: string;
  size: number;
  /** Se puede borrar sin consecuencias para el usuario. */
  safe: boolean;
}

/** Una carpeta del mapa «¿Qué está llenando el disco?». */
export interface FillItem {
  name: string;
  size: number;
  /** No dio tiempo a medirla entera: es «al menos» esto. */
  partial: boolean;
  /** Es la suma de las carpetas pequeñas. */
  other: boolean;
}
export interface FillGroup {
  total: number;
  items: FillItem[];
}
/** De dónde sale el mapa: del último análisis, medido ahora, en espera de que acabe un análisis, o nada. */
export type FillMapStatus = "derived" | "measured" | "waiting" | "none";
export interface FillMap {
  user: FillGroup;
  system: FillGroup;
  seconds: number;
  partial: boolean;
  status: FillMapStatus;
  /** Segundos desde 1970 del análisis del que sale (solo con `derived`; 0 si no). */
  scanAt: number;
  /** "" si es el mapa de la unidad del sistema; si el último análisis fue de otro disco o carpeta, su ruta (el mapa va en `folder`). */
  scope?: string;
  folder?: FillGroup;
  /** Medido leyendo la tabla de archivos del disco (modo técnico): segundos. */
  fast?: boolean;
  /** La unidad del sistema («C:»). */
  drive?: string;
}
/** Algo que se puede borrar para liberar espacio. */
export interface FillCandidate {
  key: string;
  name: string;
  detail: string;
  size: number;
  /** Limpieza del catálogo que lo vacía; sin ella es una lista para revisar antes. */
  tweak: string | null;
  count: number;
  partial: boolean;
  /** Falso: no se midió todavía (tamaño 0); se mide al marcarlo. */
  measured: boolean;
}
/** El tamaño exacto de una limpieza (Teams, Windows.old, papelera). `waiting`: hay un análisis en marcha y no se midió. */
export interface FillMeasure {
  size: number;
  partial: boolean;
  waiting: boolean;
}
export interface FillDeleteOutcome {
  /** Bytes de lo que ya no está en Descargas. */
  freed: number;
  /** Elementos que se mandaron a la papelera. */
  sent: number;
  /** Nombres de lo que no se mandó porque no cabe en la papelera (se borraría para siempre). */
  tooBig: string[];
  /** El envío falló (a medias o del todo): por qué. Lo contado en `sent` sí se fue. */
  error?: string | null;
}
export interface SpaceRecycleOutcome {
  /** Bytes de lo que ya no está en el disco. */
  freed: number;
  /** Rutas de lo marcado que ya no está en el disco. */
  gone: string[];
  /** Nombres de lo que no se mandó porque no cabe en la papelera (se borraría para siempre). */
  tooBig: string[];
  /** El envío falló (a medias o del todo): por qué. Lo de `gone` sí se fue. */
  error?: string | null;
}
export interface FillReviewItem {
  path: string;
  name: string;
  size: number;
  /** Segundos desde 1970. */
  modified: number;
  dir: boolean;
}

export interface SpaceEntry {
  name: string;
  path: string;
  size: number;
  files: number;
  hasChildren: boolean;
  /** Última modificación en segundos: la del archivo o, en una carpeta, la más reciente de dentro. */
  modified?: number;
}

/** Lo que ocupa un tipo de archivo (vídeo, correo…). */
export interface KindSize {
  id: string;
  size: number;
}

/** Varios archivos con el mismo contenido. */
export interface DupGroup {
  /** Lo que ocupa cada copia. */
  size: number;
  /** Comparados por muestras y no enteros (más de 256 MB). */
  sampled: boolean;
  files: SpaceEntry[];
}

export interface Duplicates {
  groups: DupGroup[];
  /** Lo que se recupera dejando una copia de cada grupo. */
  wasted: number;
  checked: number;
  /** Archivos que solo están en la nube: no se leen para no descargarlos. */
  cloudSkipped: number;
  seconds: number;
  truncated: boolean;
}

/** Una carpeta del análisis: sus subcarpetas y de qué está llena. */
export interface SpaceFolder {
  path: string;
  size: number;
  files: number;
  children: SpaceEntry[];
  kinds: KindSize[];
}

export interface SpaceView {
  root: string;
  size: number;
  files: number;
  denied: number;
  seconds: number;
  /** Leído del índice de archivos del disco (MFT) de una vez, no carpeta a carpeta. */
  fast: boolean;
  /** AdminOps abierto como administrador. */
  elevated: boolean;
  folder: SpaceFolder;
  largestFiles: SpaceEntry[];
  /** Grandes y sin tocar en más de un año. */
  oldFiles: SpaceEntry[];
}

export const toolsApi = {
  processes: () => invoke<ProcessView[]>("list_processes"),
  killProcess: (pid: number, name: string, tree: boolean) => invoke<void>("kill_process", { pid, name, tree }),
  openProcessLocation: (pid: number) => invoke<void>("open_process_location", { pid }),
  network: () => invoke<NetworkReport>("network_diagnostics"),
  speedtest: () => invoke<SpeedResult>("run_speedtest"),
  cancelSpeedtest: () => invoke<void>("cancel_speedtest"),
  speedHistory: () => invoke<SpeedResult[]>("list_speedtests"),
  softwareUpdates: (refresh = false) => invoke<SoftwareUpdate[]>("list_software_updates", { refresh }),
  ignoredUpdates: () => invoke<string[]>("ignored_updates"),
  cachedUpdates: () => invoke<SoftwareUpdate[] | null>("cached_software_updates"),
  setUpdateIgnored: (id: string, ignored: boolean) => invoke<string[]>("set_update_ignored", { id, ignored }),
  upgradeSoftware: (ids: string[]) =>
    invoke<{ id: string; name: string; ok: boolean; message: string }[]>("upgrade_software", { ids }),
  scanSpace: (path: string) => invoke<SpaceView>("scan_space", { path }),
  cancelSpaceScan: () => invoke<void>("cancel_space_scan"),
  /** Una carpeta del último análisis. */
  spaceFolder: (path: string) => invoke<SpaceFolder>("space_folder", { path }),
  /** Los archivos sueltos de una carpeta, de mayor a menor. */
  spaceFiles: (path: string) => invoke<SpaceEntry[]>("space_files", { path }),
  /** Archivos repetidos dentro del último análisis. Tarea «duplicates». */
  spaceDuplicates: () => invoke<Duplicates>("space_duplicates"),
  /** Los archivos más grandes de un tipo en el último análisis. */
  spaceKindFiles: (kind: string) => invoke<SpaceEntry[]>("space_kind_files", { kind }),
  revealInExplorer: (path: string) => invoke<void>("reveal_in_explorer", { path }),
  /** Dónde se puede recuperar espacio en este equipo, medido de verdad. */
  spaceFreeable: () => invoke<Freeable[]>("space_freeable"),
  /** El mapa de las carpetas grandes: `measure` falso lo saca del último análisis; verdadero recorre el disco (con tope de tiempo). */
  spaceFillMap: (measure: boolean) => invoke<FillMap>("space_fill_map", { measure }),
  /** Lo que se puede borrar para liberar espacio (en menos de 2 s; lo que no da tiempo sale sin medir). */
  spaceFillCandidates: () => invoke<FillCandidate[]>("space_fill_candidates"),
  /** El tamaño exacto de «teams-cache», «windows-old» o «recycle-bin». */
  spaceFillMeasure: (key: string) => invoke<FillMeasure>("space_fill_measure", { key }),
  /** La lista de «old-downloads» u «old-installers» para revisar antes de borrar. */
  spaceFillReview: (key: string) => invoke<FillReviewItem[]>("space_fill_review", { key }),
  /** Manda a la papelera lo marcado de Descargas (solo lo que cabe en ella); devuelve lo que se fue y lo que no cabía. */
  spaceFillDelete: (paths: string[]) => invoke<FillDeleteOutcome>("space_fill_delete", { paths }),
  /** Manda a la papelera lo marcado en el análisis (solo lo que cabe en ella); devuelve lo que se fue y lo que no cabía. */
  spaceRecycle: (paths: string[]) => invoke<SpaceRecycleOutcome>("space_recycle", { paths }),
  backupDrivers: () => invoke<string>("backup_drivers"),
};
