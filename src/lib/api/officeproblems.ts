// Problemas de oficina: carpeta compartida (sharecheck.rs), hora del equipo (timecheck.rs) y navegador secuestrado (browseraudit.rs).
import { invoke } from "./core";

export type CheckLevel = "ok" | "warn" | "bad" | "info" | "skip";

// ---------- «No puedo entrar a la carpeta compartida» ----------

export type ShareFixId = "forget-credential" | "close-connections" | "private-network";

export interface ShareStep {
  id: string;
  level: CheckLevel;
  title: string;
  text: string;
  fix: { id: ShareFixId; label: string } | null;
}

export interface ShareCheck {
  host: string;
  path: string;
  steps: ShareStep[];
  /** La carpeta se abrió. `null`: no se probó. */
  opened: boolean | null;
  /** Código de Windows (`os error N`) del fallo al abrir. */
  openCode: number | null;
  /** El error tal cual lo dio Windows (se explica con lib/errors). */
  openRaw: string | null;
}

export const shareCheckApi = {
  check: (path: string) => invoke<ShareCheck>("share_check", { path }),
  forgetCredential: (host: string) => invoke<string>("share_forget_credential", { host }),
  closeConnections: (host: string) => invoke<string>("share_close_connections", { host }),
  privateNetwork: (host: string) => invoke<string>("share_private_network", { host }),
};

// ---------- «La hora del equipo está mal» ----------

export interface TimeStep {
  id: "offset" | "zone" | "service";
  level: CheckLevel;
  title: string;
  text: string;
  fix: { id: "sync" | "zone"; label: string } | null;
}

export interface TimeCheck {
  steps: TimeStep[];
  offsetSeconds: number | null;
  source: "w32tm" | "https" | "none";
}

export const timeCheckApi = {
  check: () => invoke<TimeCheck>("time_check"),
};

// ---------- Navegador secuestrado ----------

export interface BrowserExt {
  browser: string;
  profile: string;
  id: string;
  name: string;
  install: string;
  fromStore: boolean;
  byPolicy: boolean;
  enabled: boolean;
  broad: string[];
  suspicious: boolean;
  why: string[];
}

export interface BrowserSearch {
  browser: string;
  profile: string;
  searchHost: string;
  searchOdd: boolean;
  startHosts: string[];
  startOdd: boolean;
}

export interface BrowserAudit {
  extensions: BrowserExt[];
  searches: BrowserSearch[];
  managed: boolean;
  browsers: string[];
}

export const browserAuditApi = {
  audit: () => invoke<BrowserAudit>("browser_audit"),
  removeExtension: (browser: string, profile: string, id: string) => invoke<string>("browser_remove_extension", { browser, profile, id }),
  openReset: (browser: string) => invoke<string>("browser_open_reset", { browser }),
};
