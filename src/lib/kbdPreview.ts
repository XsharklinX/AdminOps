// Vista previa de un teclado en la barra: las teclas que cambian respecto al español de España (la «Ñ», la «@», la «¿»…).
// Una tabla pequeña por distribución (KLID, como en kbdlang.rs). Si el teclado no está, no se enseña nada.

export interface KeyHint {
  /** Lo que sale. */
  ch: string;
  /** Cómo se escribe en ese teclado. */
  how: string;
}

const ALT_N = { ch: "ñ", how: "Alt+0241" };
const ALT_Q = { ch: "¿", how: "Alt+0191" };
const ALT_C = { ch: "ç", how: "Alt+0231" };

/** El español de España (`0000040A`) es la referencia: no lleva fila. */
export const KBD_PREVIEW: Record<string, KeyHint[]> = {
  // Latinoamericano: la ñ está donde en España; cambian la @ y la ¿, y no hay ç.
  "0000080A": [
    { ch: "@", how: "AltGr+Q" },
    { ch: "¿", how: "tecla ¿, sin Mayús" },
    ALT_C,
  ],
  "00000409": [ALT_N, { ch: "@", how: "Mayús+2" }, ALT_Q, ALT_C],
  "00020409": [
    { ch: "ñ", how: "AltGr+N" },
    { ch: "@", how: "Mayús+2" },
    { ch: "¿", how: "AltGr+/" },
    { ch: "ç", how: "AltGr+," },
  ],
  "00000809": [ALT_N, { ch: "@", how: "Mayús+'" }, ALT_Q, ALT_C],
  "0000040C": [ALT_N, { ch: "@", how: "AltGr+0" }, ALT_Q, { ch: "ç", how: "tecla 9" }],
  "00000407": [ALT_N, { ch: "@", how: "AltGr+Q" }, ALT_Q, ALT_C],
  "00000410": [ALT_N, { ch: "@", how: "AltGr+Ò" }, ALT_Q, ALT_C],
  "00000416": [ALT_N, { ch: "@", how: "Mayús+2" }, ALT_Q, { ch: "ç", how: "tecla Ç, donde la Ñ" }],
  "00000816": [ALT_N, { ch: "@", how: "AltGr+2" }, ALT_Q, { ch: "ç", how: "tecla Ç, donde la Ñ" }],
};

/** Las teclas que cambian en ese teclado, o `null` si no se conoce (o es el español de referencia). */
export function kbdPreview(klid: string | null): KeyHint[] | null {
  if (!klid) return null;
  return KBD_PREVIEW[klid.toUpperCase()] ?? null;
}
