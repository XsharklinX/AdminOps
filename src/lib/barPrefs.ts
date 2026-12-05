import { loadUiPref, saveUiPref } from "./api/uipref";
import { barApi, isShortcutList, MAX_SHORTCUTS, type BarShortcut } from "./api/rocketbar";

// Preferencias de la barra de uso rápido que solo usa su ventana (se guardan en el almacenamiento del webview, que
// comparten AdminOps y la barra suelta). El tema de la barra está en theme.ts.

/** M2: cuánto hay que dejar el ratón en la pestaña (o en la línea del borde) para que salga la barra. */
export type BarHover = "auto" | "fast" | "slow" | "click";
const HOVER_KEY = "adminops.rocketHover";

export function getBarHover(): BarHover {
  try {
    const v = localStorage.getItem(HOVER_KEY);
    return v === "fast" || v === "slow" || v === "click" ? v : "auto";
  } catch {
    return "auto";
  }
}

export function setBarHover(v: BarHover) {
  try {
    localStorage.setItem(HOVER_KEY, v);
  } catch {
    /* sin almacenamiento: se queda lo de fábrica */
  }
}

/**
 * Milisegundos de espera con el ratón encima antes de sacar la barra; 0, solo con clic. De fábrica, la línea del borde
 * («Pegada al borde») sale enseguida y la pestaña con la flecha espera un poco más (se cruza al ir a la barra de
 * desplazamiento o a la X de las ventanas).
 */
export function barHoverMs(edgeLine: boolean): number {
  switch (getBarHover()) {
    case "fast":
      return 150;
    case "slow":
      return 900;
    case "click":
      return 0;
    default:
      return edgeLine ? 150 : 450;
  }
}

/**
 * M5: los accesos propios de quien abre la barra (en sus preferencias de AdminOps, que siguen ahí en modo técnico y en
 * modo usuario). Si nunca los tocó y no es administrador del equipo, los que el técnico puso para los usuarios.
 */
export async function loadBarShortcuts(admin: boolean): Promise<BarShortcut[]> {
  const own = await loadUiPref("barShortcuts", "adminops.barShortcuts", isShortcutList);
  if (own) return own.slice(0, MAX_SHORTCUTS);
  if (admin) return [];
  return barApi.userShortcuts().catch(() => []);
}

export function saveBarShortcuts(list: BarShortcut[]): Promise<void> {
  return saveUiPref("barShortcuts", list.slice(0, MAX_SHORTCUTS));
}
