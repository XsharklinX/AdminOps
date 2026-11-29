// Atajos propios de la barra de uso rápido (Ajustes → General). La última palabra la tiene Rust (rocketbar.rs: check_combo);
// esto avisa al momento, antes de guardar.

export const KEY_IDS = ["bar", "1", "2", "3", "4", "5", "6", "7", "8", "9"] as const;
export type KeyId = (typeof KEY_IDS)[number];

/** Los de fábrica: Ctrl+Alt+T saca la barra y Ctrl+Alt+Mayús+1…9 abre la herramienta de ese puesto. */
export const FACTORY_KEYS: Record<KeyId, string> = {
  bar: "Ctrl+Alt+T",
  "1": "Ctrl+Alt+Mayús+1",
  "2": "Ctrl+Alt+Mayús+2",
  "3": "Ctrl+Alt+Mayús+3",
  "4": "Ctrl+Alt+Mayús+4",
  "5": "Ctrl+Alt+Mayús+5",
  "6": "Ctrl+Alt+Mayús+6",
  "7": "Ctrl+Alt+Mayús+7",
  "8": "Ctrl+Alt+Mayús+8",
  "9": "Ctrl+Alt+Mayús+9",
};

export interface KeyLike {
  code: string;
  ctrlKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
  metaKey: boolean;
}

/** La tecla de una pulsación (por su posición, no por lo que escribe: con AltGr o Mayús no cambia). */
function keyName(code: string): string | null {
  const m = /^Key([A-Z])$/.exec(code) ?? /^Digit([0-9])$/.exec(code) ?? /^(F(?:[1-9]|1[0-2]))$/.exec(code);
  return m ? m[1] : null;
}

/** «Ctrl+Alt+Mayús+K», en el orden de siempre. `null`: solo se pulsaron modificadores (se espera la tecla). */
export function comboFromEvent(e: KeyLike): { text: string } | { error: string } | null {
  if (["ControlLeft", "ControlRight", "AltLeft", "AltRight", "ShiftLeft", "ShiftRight", "MetaLeft", "MetaRight"].includes(e.code)) return null;
  const key = keyName(e.code);
  if (!key) return { error: "Solo valen letras, números y F1 a F12." };
  const parts = [e.ctrlKey && "Ctrl", e.altKey && "Alt", e.shiftKey && "Mayús", e.metaKey && "Win"].filter((p): p is string => !!p);
  return { text: [...parts, key].join("+") };
}

/** Por qué no vale como atajo de toda la sesión (o `null` si vale). Igual que `check_combo` de Rust. */
export function checkCombo(text: string): string | null {
  const parts = text.split("+");
  const key = parts[parts.length - 1];
  const mods = new Set(parts.slice(0, -1));
  const isF = /^F\d+$/.test(key);
  if (!mods.has("Ctrl") && !mods.has("Alt") && !mods.has("Win")) return "Hace falta Ctrl, Alt o Win además de la tecla.";
  if (!isF && mods.has("Ctrl") && mods.has("Alt") && !mods.has("Mayús")) {
    return "Ctrl+Alt con una letra o un número es la tecla AltGr del teclado español (quita «@», «#» y «|»): añade Mayús.";
  }
  if (!isF && mods.size < 2) return "Una letra o un número necesita dos teclas de control (por ejemplo Ctrl+Mayús): con una sola pisaría los atajos de los demás programas.";
  if (text === "Alt+F4") return "Alt+F4 cierra ventanas: elige otra.";
  return null;
}

/** Los atajos que rigen: los guardados y, donde no hay, los de fábrica. */
export function effectiveKeys(saved: Record<string, string> | undefined): Record<KeyId, string> {
  return Object.fromEntries(KEY_IDS.map((id) => [id, saved?.[id] ?? FACTORY_KEYS[id]])) as Record<KeyId, string>;
}

/** Lo guardado tras cambiar un atajo: el de fábrica no se guarda (se quita), para que «Restablecer» sea no tener nada. */
export function withKey(saved: Record<string, string> | undefined, id: KeyId, text: string): Record<string, string> {
  const next = { ...(saved ?? {}) };
  if (text === FACTORY_KEYS[id]) delete next[id];
  else next[id] = text;
  return next;
}
