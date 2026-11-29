import { listen } from "@tauri-apps/api/event";
import { toolsApi, type SpeedResult } from "./api";

/**
 * La prueba de velocidad de la barra de uso rápido vive aquí, no en el panel: así sigue midiendo (y guarda el resultado)
 * aunque se cierre el panel o se abra otra herramienta, y al volver se ve por dónde va o lo que salió.
 */
export type SpeedLive = { phase: string; mbps: number; progress: number; latencyMs: number | null };

export interface SpeedState {
  running: boolean;
  live: SpeedLive | null;
  result: SpeedResult | null;
  msg?: string;
  /** Las mediciones de antes de empezar esta. */
  history: SpeedResult[];
  /** Terminó con el panel cerrado y aún no se ha visto. */
  unseen: boolean;
}

const EMPTY: SpeedState = { running: false, live: null, result: null, history: [], unseen: false };
let state: SpeedState = EMPTY;
const subs = new Set<() => void>();
/** «Parar» se pidió durante esta medición; `launched`: la medición ya se pidió al programa. */
let stopAsked = false;
let launched = false;

function set(p: Partial<SpeedState>) {
  state = { ...state, ...p };
  subs.forEach((f) => f());
}

/** Cuánto va de la prueba entera (0 a 1): ping, bajada y subida pesan lo mismo. */
export function speedProgress(s: Pick<SpeedState, "running" | "live" | "result">): number {
  if (s.result) return 1;
  if (!s.running || !s.live) return 0;
  const idx = ["latency", "download", "upload"].indexOf(s.live.phase);
  if (s.live.phase === "done") return 1;
  if (idx < 0) return 0;
  return Math.min(1, (idx + Math.min(Math.max(s.live.progress, 0), 1)) / 3);
}

export const speedStore = {
  get: () => state,
  subscribe(f: () => void) {
    subs.add(f);
    return () => void subs.delete(f);
  },
  /** Empieza una medición y espera a que termine. Si ya hay una en marcha, no hace nada. */
  async start(): Promise<SpeedResult | null> {
    if (state.running) return null;
    set({ running: true, live: null, result: null, msg: undefined, unseen: false });
    stopAsked = false;
    launched = false;
    const history = await toolsApi.speedHistory().catch(() => [] as SpeedResult[]);
    if (stopAsked) {
      // «Parar» llegó antes de que empezara la medición: no empieza.
      set({ running: false, live: null, history });
      return null;
    }
    set({ history });
    let off: () => void;
    try {
      off = await listen<SpeedLive>("speedtest-progress", (e) => set({ live: e.payload }));
    } catch (e) {
      set({ running: false, live: null, msg: String(e), unseen: true });
      return null;
    }
    try {
      if (stopAsked) {
        set({ running: false, live: null });
        return null;
      }
      launched = true;
      const result = await toolsApi.speedtest();
      set({ running: false, live: null, result, unseen: true });
      return result;
    } catch (e) {
      set({ running: false, live: null, msg: String(e), unseen: true });
      return null;
    } finally {
      launched = false;
      off();
    }
  },
  /** Corta de verdad la descarga (el programa deja de medir y el resultado queda como cancelado). */
  stop() {
    if (!state.running) return;
    stopAsked = true;
    // Si la medición aún no ha empezado, `start` ve la marca y no la lanza.
    if (launched) void toolsApi.cancelSpeedtest().catch(() => {});
  },
  /** El panel está a la vista: lo que hay ya se ha visto. */
  seen() {
    if (state.unseen) set({ unseen: false });
  },
  /** Suelta lo que ocupa (mediciones anteriores) con la barra escondida mucho rato. */
  trim() {
    if (!state.running && state.history.length) set({ history: [] });
  },
};
