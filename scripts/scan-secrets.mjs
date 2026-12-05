// Busca claves, tokens y contraseñas pegados por error antes de que lleguen al
// repositorio. Sin dependencias: corre igual en el equipo del desarrollador
// (antes de cada commit) y en la CI (sobre todo lo que está en git).
//
//   node scripts/scan-secrets.mjs            lo que está en git (git ls-files)
//   node scripts/scan-secrets.mjs --staged   solo lo que se va a subir con este commit
//   node scripts/scan-secrets.mjs --history  todo lo que se añadió alguna vez, en cualquier rama
//   node scripts/scan-secrets.mjs --history --ref HEAD   solo lo que lleva una rama (lo que se sube)
//   node scripts/scan-secrets.mjs --message <archivo>   el mensaje de un commit (hook commit-msg)
//
// Una línea con «secrets:ignore» se salta (por ejemplo, un ejemplo en la documentación).
//
// Además, los datos de la institución: una lista de palabras prohibidas guardada FUERA del repositorio
// (%USERPROFILE%\.adminops\palabras-prohibidas.txt, o la ruta de ADMINOPS_FORBIDDEN), una por línea, sin
// distinguir mayúsculas y por palabra entera. Estas no se saltan con «secrets:ignore» y también se buscan
// en los nombres de archivo y en los mensajes de commit. Los avisos nunca repiten la palabra: dicen su
// línea en la lista. Sin la lista (la CI), solo se buscan secretos.
import { execFileSync, spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

/** [nombre, patrón]. Pensados para que casi no den falsos positivos. */
export const RULES = [
  ["token de GitHub", /\bgh[pousr]_[A-Za-z0-9]{36,}\b/],
  ["token de GitHub (fine-grained)", /\bgithub_pat_[A-Za-z0-9_]{50,}\b/],
  ["clave de acceso de AWS", /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/],
  ["clave privada", /-----BEGIN (?:RSA |EC |DSA |OPENSSH |PGP |ENCRYPTED )?PRIVATE KEY(?: BLOCK)?-----/],
  ["token de Slack", /\bxox[abprs]-[A-Za-z0-9-]{20,}\b/],
  ["clave de API de Google", /\bAIza[0-9A-Za-z_-]{35}\b/],
  ["clave secreta de Stripe", /\b[sr]k_live_[0-9A-Za-z]{20,}\b/],
  ["token de Anthropic", /\bsk-ant-[A-Za-z0-9_-]{20,}\b/],
  ["clave de OpenAI", /\bsk-(?:proj-)?[A-Za-z0-9_-]{40,}\b/],
  ["JWT", /\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/],
  ["dirección con usuario y contraseña", /\b[a-z][a-z0-9+.-]*:\/\/[^\s/:@'"]{2,}:[^\s/@'"]{4,}@[^\s/'"]+/i],
  // nombre = "valor largo y sin espacios", sin parecer una variable o un marcador.
  ["contraseña o clave escrita en el código", /\b(?:api[_-]?key|secret|passw(?:or)?d|token|auth)\w*["']?\s*[:=]\s*["'](?![^"']*(?:\$\{|\{\{|<|%|\*{3}|xxx|example|ejemplo|changeme|tu_|your|dummy|placeholder|test))[A-Za-z0-9/+=_.-]{20,}["']/i],
];

/** Archivos que no se miran: binarios, dependencias y los propios ejemplos de las pruebas. */
const SKIP = [/(^|\/)package-lock\.json$/, /(^|\/)Cargo\.lock$/, /\.(png|jpe?g|gif|webp|ico|woff2?|pdf|zip|exe|dll|wasm|icns|ttf)$/i, /(^|\/)node_modules\//, /(^|\/)target\//, /(^|\/)scripts\/scan-secrets\.(mjs|test\.ts)$/, /(^|\/)src\/lib\/safeSvg\.test\.ts$/];
/** Para las palabras prohibidas solo se saltan los binarios y las dependencias: los ejemplos de las pruebas también se miran. */
const SKIP_WORDS = [/\.(png|jpe?g|gif|webp|ico|woff2?|pdf|zip|exe|dll|wasm|icns|ttf)$/i, /(^|\/)node_modules\//, /(^|\/)target\//];

export function skipped(path) {
  return SKIP.some((r) => r.test(path.replaceAll("\\", "/")));
}

function skippedForWords(path) {
  return SKIP_WORDS.some((r) => r.test(path.replaceAll("\\", "/")));
}

/** Dónde está la lista de palabras prohibidas: ADMINOPS_FORBIDDEN o %USERPROFILE%\.adminops\palabras-prohibidas.txt. */
export function wordsPath() {
  return process.env.ADMINOPS_FORBIDDEN || join(homedir(), ".adminops", "palabras-prohibidas.txt");
}

/**
 * Las palabras de la lista, como [{ n, re }] (n = su línea en el archivo). Las líneas vacías y las que
 * empiezan por «#» no cuentan. Por palabra entera: antes y después no puede haber una letra, un número o «_».
 */
export function parseWords(text) {
  const out = [];
  text.split(/\r?\n/).forEach((raw, i) => {
    const w = raw.trim();
    if (!w || w.startsWith("#")) return;
    const esc = w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    out.push({ n: i + 1, re: new RegExp(`(?<![\\p{L}\\p{N}_])${esc}(?![\\p{L}\\p{N}_])`, "iu") });
  });
  return out;
}

export function loadWords() {
  const p = wordsPath();
  if (!existsSync(p)) return null;
  return parseWords(readFileSync(p, "utf8"));
}

const wordRule = (w) => `dato de la institución (palabra de la línea ${w.n} de la lista)`;

/** Las palabras prohibidas de una línea suelta (nombres de archivo, mensajes): [rule]. */
export function scanWords(text, words) {
  return (words ?? []).filter((w) => w.re.test(text)).map(wordRule);
}

/** Los hallazgos de un texto: [{ line, rule }]. Nunca devuelve el valor encontrado. */
export function scan(text, words = [], { secrets = true } = {}) {
  const found = [];
  text.split(/\r?\n/).forEach((line, i) => {
    for (const rule of scanWords(line, words)) found.push({ line: i + 1, rule });
    if (!secrets || line.length > 4000 || line.includes("secrets:ignore")) return;
    for (const [rule, re] of RULES) if (re.test(line)) found.push({ line: i + 1, rule });
  });
  return found;
}

function git(args) {
  return execFileSync("git", args, { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 }).split("\0").filter(Boolean);
}

/** Lo que se va a subir (--staged) o todo lo de git más lo nuevo sin añadir todavía (publish:release hace «git add -A» después). */
function files(staged) {
  if (staged) return git(["diff", "--cached", "--name-only", "--diff-filter=ACMR", "-z"]);
  return [...git(["ls-files", "-z"]), ...git(["ls-files", "--others", "--exclude-standard", "-z"])];
}

function noList(words) {
  if (!words && !process.env.CI) console.log(`(Sin lista de palabras prohibidas en ${wordsPath()}: solo se buscan secretos.)`);
}

/** Lo que se añadió alguna vez: recorre `git log -p` y mira cada línea nueva, los nombres de archivo y los mensajes. */
async function history(words, ref) {
  const refs = ref ? [ref] : ["--all"];
  // core.quotePath=false: los nombres con tildes salen tal cual (si no, git los pone entre comillas y en octal).
  const proc = spawn("git", ["-c", "core.quotePath=false", "log", ...refs, "--no-color", "-U0", "-p", "--pretty=format:commit %H"], { stdio: ["ignore", "pipe", "inherit"] });
  const exited = new Promise((ok) => proc.on("close", ok));
  let commit = "";
  let path = "";
  let problems = 0;
  let n = 0;
  const report = (what, rule) => {
    problems++;
    console.error(`✕ ${commit} ${what}  posible ${rule}`);
  };
  for await (const line of createInterface({ input: proc.stdout })) {
    if (line.startsWith("commit ")) {
      commit = line.slice(7, 14);
      n++;
    } else if (line.startsWith("+++ b/") || line.startsWith('+++ "b/')) {
      // Entre comillas siguen saliendo los nombres con comillas o tabuladores.
      path = line.startsWith("+++ b/") ? line.slice(6) : line.slice(7).replace(/"$/, "");
      for (const rule of scanWords(path, words)) report("(nombre de archivo)", rule);
    } else if (line.startsWith("+") && !line.startsWith("+++")) {
      const secrets = !skipped(path);
      if (!secrets && skippedForWords(path)) continue;
      for (const f of scan(line.slice(1), words, { secrets })) report(path, f.rule);
    }
  }
  // Un ref que no existe (o git que falla) no puede dar el historial por bueno.
  if ((await exited) !== 0) {
    console.error(`No se pudo leer el historial${ref ? ` de «${ref}»` : ""}: git log falló.`);
    process.exit(2);
  }
  if (words?.length) {
    const log = spawn("git", ["log", ...refs, "--no-color", "--format=commit %H%n%B"], { stdio: ["ignore", "pipe", "inherit"] });
    const logExited = new Promise((ok) => log.on("close", ok));
    for await (const line of createInterface({ input: log.stdout })) {
      if (line.startsWith("commit ") && line.length === 47) commit = line.slice(7, 14);
      else for (const rule of scanWords(line, words)) report("(mensaje del commit)", rule);
    }
    if ((await logExited) !== 0) {
      console.error("No se pudieron leer los mensajes de los commits: git log falló.");
      process.exit(2);
    }
  }
  if (problems) {
    console.error(
      `\n${problems} hallazgo(s) en el historial. Una clave subida alguna vez ya no es secreta: cámbiala en su servicio.\nUn dato de la institución solo se quita reescribiendo el historial (git filter-repo --replace-text) y subiéndolo con --force.`,
    );
    process.exit(1);
  }
  console.log(`Sin claves, secretos${words?.length ? " ni datos de la institución" : ""} en el historial (${n} cambios revisados).`);
}

/**
 * El mensaje de un commit (hook commit-msg): secretos y palabras prohibidas. También las líneas que empiezan por «#»:
 * con `git commit -m` se quedan en el mensaje (y el carácter de comentario puede ser otro), y en la plantilla de git
 * no hay nada que choque.
 */
function message(file, words) {
  const all = readFileSync(file, "utf8").split(/\r?\n/);
  // Con «git commit -v», el diff va debajo de la línea de tijeras y no es parte del mensaje.
  const scissors = all.findIndex((l) => /^\S -+ >8 -+$/.test(l));
  const text = (scissors >= 0 ? all.slice(0, scissors) : all).join("\n");
  const found = scan(text, words);
  for (const f of found) console.error(`✕ mensaje del commit, línea ${f.line}  posible ${f.rule}`);
  if (found.length) {
    console.error("\nCambia el mensaje del commit: no puede llevar eso.");
    process.exit(1);
  }
}

function main() {
  const words = loadWords();
  const m = process.argv.indexOf("--message");
  if (m > 0) return message(process.argv[m + 1], words);
  noList(words);
  const r = process.argv.indexOf("--ref");
  if (process.argv.includes("--history")) return history(words, r > 0 ? process.argv[r + 1] : null);
  const staged = process.argv.includes("--staged");
  let problems = 0;
  for (const path of files(staged)) {
    for (const rule of scanWords(path, words)) {
      problems++;
      console.error(`✕ ${path}  posible ${rule} en el nombre del archivo`);
    }
    const secrets = !skipped(path);
    if (!secrets && (skippedForWords(path) || !words?.length)) continue;
    let text;
    try {
      // Lo que se va a subir es lo del índice, no lo que haya ahora en el disco.
      text = staged ? execFileSync("git", ["show", `:${path}`], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 }) : readFileSync(path, "utf8");
    } catch {
      continue;
    }
    if (text.includes("\0")) continue;
    for (const f of scan(text, words, { secrets })) {
      problems++;
      console.error(`✕ ${path}:${f.line}  posible ${f.rule}`);
    }
  }
  if (problems) {
    console.error(
      `\n${problems} hallazgo(s). Si es una clave de verdad, quítala del archivo, cámbiala en su servicio (la anterior ya no es secreta) y no la subas.\nSi es un ejemplo, añade «secrets:ignore» a esa línea.\nUn dato de la institución no se salta: quítalo o cámbialo por uno de ejemplo (empresa.local, PC-CONTA…).`,
    );
    process.exit(1);
  }
  console.log(`Sin claves, secretos${words?.length ? " ni datos de la institución" : ""} en ${staged ? "lo que se va a subir" : "el repositorio"}.`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
