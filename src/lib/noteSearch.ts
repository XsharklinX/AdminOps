// Buscar en las notas: en el título, en el texto y en lo que el OCR de Windows leyó dentro de sus capturas.
import type { Note, OcrWord } from "./api/notebook";

/** Sin mayúsculas ni tildes, para comparar («Configuración» = «configuracion»). */
export function fold(s: string): string {
  return s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
}

/** Lo encontrado dentro de una captura: cuál, un trozo del texto alrededor y las zonas de las palabras. */
export interface ImageHit {
  image: string;
  /** El trozo de texto con lo buscado: [antes, lo encontrado, después]. */
  snippet: [string, string, string];
  boxes: OcrWord[];
}

export interface NoteMatch {
  /** Está en el título o en el texto de la nota. */
  inText: boolean;
  /** Si solo está en una captura (o también), la primera captura donde sale. */
  image: ImageHit | null;
}

const AROUND = 40;

/** Un trozo de `flat` alrededor de `at` (plegar tildes no cambia la longitud: las posiciones valen en los dos). */
function snippetOf(flat: string, at: number, len: number): [string, string, string] {
  const start = Math.max(0, at - AROUND);
  const end = Math.min(flat.length, at + len + AROUND);
  return [(start > 0 ? "…" : "") + flat.slice(start, at), flat.slice(at, at + len), flat.slice(at + len, end) + (end < flat.length ? "…" : "")];
}

/**
 * Las palabras de la captura que forman lo buscado: cada palabra que contiene un trozo de la búsqueda (o lo
 * buscado entero, si el OCR partió o juntó las palabras de otra forma).
 */
function boxesFor(words: OcrWord[], q: string): OcrWord[] {
  const parts = q.split(/\s+/).filter((p) => p.length >= 2 || q.length < 2);
  return words.filter((w) => {
    const t = fold(w.t);
    return t.length > 0 && parts.some((p) => t.includes(p) || (p.length >= 4 && p.includes(t) && t.length >= 3));
  });
}

/** ¿Sale `query` en la nota? `null` si no. Una búsqueda vacía encuentra todas. */
export function matchNote(n: Note, query: string): NoteMatch | null {
  const q = fold(query.trim());
  if (!q) return { inText: true, image: null };
  const inText = fold(`${n.title} ${n.text}`).includes(q);
  let image: ImageHit | null = null;
  for (const it of n.imageText ?? []) {
    if (!it.text || !(n.images ?? []).includes(it.image)) continue;
    const flat = it.text.replace(/\s+/g, " ");
    const at = fold(flat).indexOf(q.replace(/\s+/g, " "));
    if (at < 0) continue;
    image = { image: it.image, snippet: snippetOf(flat, at, q.length), boxes: boxesFor(it.words ?? [], q) };
    break;
  }
  return inText || image ? { inText, image } : null;
}
