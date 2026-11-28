// La búsqueda de soluciones («Resolver un problema» y Ctrl+K): entiende cómo lo dice quien tiene el problema.
// Compara sin tildes ni mayúsculas, por palabras, con sinónimos pequeños (internet / red / wifi…), con las frases
// de usuario de cada solución («no me sale el internet») y perdonando una falta en las palabras de 5 letras o más.
import { editDistance } from "./palette";

/** Sin tildes ni mayúsculas. */
export const normText = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

const tokenize = (s: string) => s.split(/[^a-z0-9]+/).filter(Boolean);

/** Palabras de relleno: «no me sale el internet» busca «sale internet». */
const STOP = new Set(["el", "la", "los", "las", "lo", "de", "del", "al", "se", "me", "mi", "mis", "te", "tu", "que", "y", "o", "en", "un", "una", "unos", "unas", "no", "por", "con", "para", "es", "esta", "esto", "ya", "a", "le", "les", "su", "sus", "muy", "mas", "hay", "tengo", "tiene", "puedo", "puede", "deja", "como", "va", "ha", "he", "son", "estoy", "estan"]);

/**
 * Familias de palabras que significan lo mismo para quien busca. Cada una es un comienzo de palabra: «imprim» vale
 * para «imprime», «imprimir» e «imprimiendo». Los comienzos de 3 letras o menos solo valen como palabra entera.
 */
const GROUPS: string[][] = [
  ["internet", "red", "redes", "wifi", "wlan", "conexion"],
  ["impres", "imprim"],
  ["lent", "tard", "pesad", "despacio"],
  ["sonido", "audio", "oye", "oyen", "oyes", "oir", "escuch", "altavoz", "altavoces", "volumen", "microfono"],
  ["pantalla", "monitor"],
  ["negr", "oscur"],
  ["contrasena", "clave", "password", "pin"],
  ["arranc", "enciend", "encend", "prend"],
  ["correo", "email", "mail", "outlook"],
  ["espacio", "lleno", "llena", "almacen"],
  ["actualiz", "update"],
  ["usb", "pendrive", "pincho"],
  ["bateria", "autonomia", "cargador"],
  ["portatil", "laptop", "notebook"],
  ["virus", "malware", "infect", "troyano"],
  ["cuelg", "colg", "congel", "bloquea", "trabad"],
  ["equipo", "ordena", "computa", "compu", "pc"],
];

const tokenHas = (tokens: string[], stem: string) => tokens.some((t) => (stem.length <= 3 ? t === stem : t.startsWith(stem)));

/** Las palabras que significan lo mismo que `w` (incluida ella). */
export function synonymsOf(w: string): string[] {
  const out = new Set<string>([w]);
  for (const g of GROUPS) {
    // `w` es de la familia si empieza como algún comienzo (o, si es una abreviatura, un comienzo empieza como ella).
    if (g.some((s) => (s.length <= 3 ? w === s : w.startsWith(s) || (w.length >= 4 && s.startsWith(w))))) for (const s of g) out.add(s);
  }
  return [...out];
}

interface Haystack {
  text: string;
  tokens: string[];
}

export interface SearchableSolution {
  id?: string;
  title: string;
  problem: string;
  solution: string;
  tags: string[];
  /** Frases de usuario. */
  say?: string[];
}

const cache = new WeakMap<object, { say: string[] | undefined; hay: Haystack }>();

function haystackOf(s: SearchableSolution, say: string[] | undefined): Haystack {
  const hit = cache.get(s);
  if (hit && hit.say === say) return hit.hay;
  const text = normText(`${s.title} ${s.problem} ${s.solution} ${s.tags.join(" ")} ${(say ?? []).join(" ")}`);
  const hay = { text, tokens: [...new Set(tokenize(text))] };
  cache.set(s, { say, hay });
  return hay;
}

/** ¿Encaja una palabra de la búsqueda (ya sin tildes) con el texto de la solución? */
function wordMatches(w: string, hay: Haystack): boolean {
  if (hay.text.includes(w)) return true;
  if (synonymsOf(w).some((s) => s !== w && tokenHas(hay.tokens, s))) return true;
  // Una falta por palabra de 5 letras o más (una letra de más, de menos, cambiada o dos cruzadas).
  if (w.length >= 5) return hay.tokens.some((t) => t.length >= 4 && Math.abs(t.length - w.length) <= 1 && editDistance(w, t, 1) <= 1);
  return false;
}

/**
 * ¿Responde esta solución a lo que se ha escrito? Todas las palabras importantes tienen que encajar. Sin texto,
 * todas valen. `say` son sus frases de usuario (las de AdminOps están en `SOLUTION_SAY`).
 */
export function solutionMatches(s: SearchableSolution, query: string, say?: string[]): boolean {
  const all = tokenize(normText(query));
  if (!all.length) return true;
  const words = all.filter((w) => !STOP.has(w));
  const hay = haystackOf(s, say ?? s.say);
  // Si todo era relleno («no me»), se busca tal cual.
  return (words.length ? words : all).every((w) => wordMatches(w, hay));
}
