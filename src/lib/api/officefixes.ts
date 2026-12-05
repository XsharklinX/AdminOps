// Arreglos de oficina de la tanda «la próxima versión»: accesos directos rotos (shortcutfix.rs) y preferencias de
// impresión fijas (printprefs.rs). Los demás (teclado, Explorador, avisos, búsqueda, apps de Windows) son síntomas de
// «Resolver» (fixes/*.rs) y van por troubleshootApi.
import { invoke } from "./core";

// ---------- Accesos directos rotos ----------

export interface BrokenShortcut {
  /** Su número en la última búsqueda: lo que se manda para la vista previa y para arreglarlo. */
  idx: number;
  name: string;
  place: "desktop" | "start" | "taskbar" | string;
  /** Del Escritorio público: cambiarlo pide modo técnico. */
  shared: boolean;
  /** A dónde apunta (con el nombre del usuario tapado). */
  target: string;
  /** down: el servidor no responde · missing: no existe. */
  state: "down" | "missing" | string;
}

export interface BrokenShortcutGroup {
  /** Lo que falta (`\\servidor\carpeta` o `X:`); vacío: ya no existe y no hay sitio que cambiar. */
  root: string;
  items: BrokenShortcut[];
  suggestion: string | null;
  suggestionOk: number;
  sample: number;
}

export interface BrokenShortcutScan {
  scanned: number;
  groups: BrokenShortcutGroup[];
}

export interface ShortcutPreview {
  idx: number;
  name: string;
  target: string;
  ok: boolean;
}

export const shortcutFixApi = {
  scan: () => invoke<BrokenShortcutScan>("shortcuts_broken"),
  preview: (idx: number[], to: string) => invoke<ShortcutPreview[]>("shortcuts_preview", { idx, to }),
  /** `copies`: dónde quedó la copia de los de antes (sin el nombre del usuario). */
  retarget: (idx: number[], to: string) => invoke<{ done: number; failed: string[]; copies: string[] }>("shortcuts_retarget", { idx, to }),
};

// ---------- Preferencias de impresión ----------

export const PAPERS = [
  { id: "NorthAmericaLetter", label: "Carta" },
  { id: "NorthAmericaLegal", label: "Oficio" },
  { id: "ISOA4", label: "A4" },
] as const;
export const DUPLEXES = [
  { id: "OneSided", label: "Una cara" },
  { id: "TwoSidedLongEdge", label: "Doble cara (borde largo)" },
  { id: "TwoSidedShortEdge", label: "Doble cara (borde corto)" },
] as const;
export const COLORS = [
  { id: "Color", label: "Color" },
  { id: "Grayscale", label: "Escala de grises" },
  { id: "Monochrome", label: "Blanco y negro" },
] as const;

export interface PrintPref {
  name: string;
  /** Conectada desde un servidor: «para todos» se cambia en el servidor. */
  remote: boolean;
  /** Lo que usa el usuario de la sesión. */
  paper: string;
  duplex: string;
  color: string;
  /** Lo de la impresora, para todos. */
  allPaper: string;
  allDuplex: string;
  allColor: string;
  /** Lo que admite (solo Carta, Oficio y A4 de los papeles). */
  papers: string[];
  duplexes: string[];
  colors: string[];
}

export interface PrintPrefChange {
  printer: string;
  /** Vacío: no se cambia. */
  paper: string;
  duplex: string;
  color: string;
  all: boolean;
}

export const printPrefsApi = {
  list: () => invoke<PrintPref[]>("print_prefs"),
  set: (change: PrintPrefChange) => invoke<string>("print_prefs_set", { change }),
};

/** «ISOA4» → «A4»; lo que no es Carta, Oficio ni A4, con su nombre de Windows. */
export function prefLabel(list: readonly { id: string; label: string }[], id: string): string {
  if (!id) return "—";
  return list.find((x) => x.id === id)?.label ?? id;
}
