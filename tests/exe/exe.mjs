// Prueba sobre el programa compilado (G2, Fase 30 del ROADMAP).
//
// La prueba de tests/ui mira la interfaz en un navegador con el sistema
// simulado. Esta arranca el AdminOps.exe de verdad, en una carpeta portable
// limpia (como un equipo donde se abre por primera vez), y se conecta a su
// WebView2 por el puerto de depuración para:
//   1. comprobar que arranca y pinta en menos de 15 s;
//   2. recorrer todas las pantallas y cada una de sus secciones en los dos
//      temas, sin «Algo falló», sin pantallas vacías y sin errores en la
//      consola (capturas en tests/exe/out);
//   3. abrir un portal de prueba (un servidor que levanta la propia prueba) y
//      comprobar que carga, que se oculta al salir de Tickets y que al volver
//      conserva la sesión;
//   4. «¿Se puede pulsar?»: tras el portal, ir a Ajustes y hacer un clic de
//      ratón de verdad (no simulado dentro de la página): si algo invisible
//      tapa la ventana, el clic no llega y la prueba falla;
//   5. grabar 5 s con «Grabar el fallo» y comprobar que el vídeo se guarda;
//   5b. la barra de uso rápido (ventana «rocket»): cada herramienta con su botón, «El teclado» y
//       «La impresora» (solo leen) abren su panel, caben en la ventana y Esc los cierra (se salta con aviso si el
//       cohete no se puede encender o su ventana no aparece por CDP; --no-rocket lo omite);
//   6. cerrar la ventana y comprobar que no quedan procesos (ni AdminOps ni WebView2).
// Pantalla despierta (Q1): mientras corre, un PowerShell hijo mantiene el equipo y la pantalla encendidos
// (SetThreadExecutionState) y se mata al terminar. Antes de cada captura o clic se mira si la sesión está
// bloqueada (LogonUI): espera hasta 2 min y, si sigue, termina con un único fallo claro en vez de decenas.
// Son los fallos que llegaron en la 1.1.6: la capa invisible, la ventana negra
// del portable y el modo claro con el fondo negro.
//
//   node tests/exe/exe.mjs                    (el portable de release/v<versión>)
//   node tests/exe/exe.mjs --exe ruta.exe     (un .exe suelto; se copia con lhm/)
//   node tests/exe/exe.mjs --quick            (solo arranque, portal, clic, grabación y cierre)
//   node tests/exe/exe.mjs --admin            (como administrador: Windows pregunta una vez, UAC)
//   node tests/exe/exe.mjs --tecnico          (Q1: segunda pasada en modo técnico, sin UAC: lo abre elevado la
//                                              tarea programada «AdminOps - prueba del exe en modo tecnico»)
//   node tests/exe/exe.mjs --preparar-tecnico (instala esa tarea: un UAC, una vez; --quitar-tecnico la quita)
//
// Modo técnico (Q1): la tarea corre tests/exe/lanzar-tecnico.ps1, copiado a C:\ProgramData\AdminOps-prueba (solo lo
// cambian los administradores), y solo abre un AdminOps.exe dentro de la carpeta adminops-exe-* de esta prueba. La
// pasada comprueba que está elevado, recorre las mismas pantallas y secciones y falla si alguna pide «Pasar a modo
// técnico». RIESGO ACEPTADO AL INSTALARLA: mientras exista, un programa de esta cuenta sin elevar puede ponerse como
// AdminOps.exe en %TEMP%\adminops-exe-* y abrirse elevado sin UAC (no hay forma de comprobar un .exe sin firmar que
// cambia en cada build); y durante la pasada, el AdminOps elevado tiene abierto el puerto de depuración en localhost.
// Por eso es opcional y solo para el equipo de compilación. El clic de verdad se salta (Windows no deja que un proceso sin elevar haga clic en uno elevado) y el cierre
// lo comprueba la tarea (un proceso sin elevar no ve la ruta de los elevados). Capturas en tests/exe/out-tecnico.
//
// Solo consulta: no pulsa nada que cambie el equipo. El .exe de release pide
// administrador; la prueba lo abre sin pedirlo (`__COMPAT_LAYER=RunAsInvoker`,
// solo para este proceso), así no se queda esperando en la ventana de UAC y
// puede correr en cada build sin nadie delante. Lo que necesita administrador
// sale en la app como «requiere administrador», que no es un fallo.
import { spawn, execFileSync } from "node:child_process";
import { createServer } from "node:http";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const args = process.argv.slice(2);
const tech = args.includes("--tecnico");
const TECH_TASK = "AdminOps - prueba del exe en modo tecnico";
const techDir = join(process.env.LOCALAPPDATA ?? tmpdir(), "AdminOps-prueba");
const techTaskReady = () => {
  try {
    execFileSync("schtasks", ["/query", "/tn", TECH_TASK], { stdio: "ignore", windowsHide: true });
    return true;
  } catch {
    return false;
  }
};
if (args.includes("--preparar-tecnico") || args.includes("--quitar-tecnico")) {
  const remove = args.includes("--quitar-tecnico");
  const here = join(root, "tests", "exe");
  const list = ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", join(here, "preparar-tecnico.ps1"), "-Origen", join(here, "lanzar-tecnico.ps1"), "-Usuario", `${process.env.USERDOMAIN}\\${process.env.USERNAME}`, ...(remove ? ["-Quitar"] : [])];
  const quoted = list.map((a) => `'${a.replace(/'/g, "''")}'`).join(",");
  if (!remove) {
    console.log("OJO: mientras la tarea exista, cualquier programa de esta cuenta puede abrir como administrador, sin aviso de");
    console.log("Windows, un archivo llamado AdminOps.exe puesto en %TEMP%\\adminops-exe-*. Instálala solo en tu equipo de compilación.");
  }
  console.log("Windows va a preguntar una vez (UAC).");
  try {
    execFileSync("powershell", ["-NoProfile", "-Command", `Start-Process powershell -Verb RunAs -Wait -WindowStyle Hidden -ArgumentList ${quoted}`], { stdio: "inherit" });
  } catch {
    console.error("No se aceptó el aviso de Windows: no cambió nada.");
    process.exit(1);
  }
  const ready = techTaskReady();
  if (remove) console.log(ready ? "✗ La tarea sigue instalada." : "✓ Tarea de modo técnico quitada.");
  else console.log(ready ? `✓ Tarea «${TECH_TASK}» lista: la build ya prueba también el modo técnico.` : "✗ La tarea no quedó instalada.");
  process.exit(ready === remove ? 1 : 0);
}
// Sin la tarea no se puede abrir elevado sin UAC: código 3, que la build cuenta como «sin probar», no como fallo.
if (tech && !techTaskReady()) {
  console.log(`Modo técnico: sin probar (falta la tarea; se instala una vez con «node tests/exe/exe.mjs --preparar-tecnico»).`);
  process.exit(3);
}
const out = join(root, "tests", "exe", tech ? "out-tecnico" : "out");
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
const opt = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
const quick = args.includes("--quick");
const asAdmin = args.includes("--admin");
const version = JSON.parse(readFileSync(join(root, "package.json"), "utf8")).version;
const failures = [];
const fail = (what, detail) => failures.push(`${what}${detail ? `: ${detail}` : ""}`);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (s) => console.log(s);

// ── 0. Pantalla despierta y sesión desbloqueada (Q1) ───────────────────────
// Un PowerShell hijo llama a SetThreadExecutionState(ES_CONTINUOUS | ES_SYSTEM_REQUIRED | ES_DISPLAY_REQUIRED)
// y se queda vivo (el estado vale mientras viva su hilo) hasta que la prueba lo mata al terminar, también si falla.
let awake = null;
function keepAwake() {
  const ps = [
    "Add-Type -Namespace W -Name P -MemberDefinition '[DllImport(\"kernel32.dll\")] public static extern uint SetThreadExecutionState(uint f);'",
    "while ($true) { [W.P]::SetThreadExecutionState([uint32]2147483651) | Out-Null; Start-Sleep -Seconds 20 }",
  ].join("\n");
  try {
    awake = spawn("powershell", ["-NoProfile", "-NonInteractive", "-Command", ps], { stdio: "ignore", windowsHide: true });
    awake.on("error", () => (awake = null));
  } catch {
    awake = null;
    console.log("⚠ No se pudo mantener la pantalla despierta: si el equipo se bloquea, la prueba lo dirá.");
  }
}
function stopAwake() {
  try {
    awake?.kill();
  } catch {
    /* ya terminó */
  }
  awake = null;
}
process.on("exit", stopAwake);

// ¿Está la sesión bloqueada? LogonUI.exe vivo en la sesión de esta prueba (rápido: tasklist, con 1,5 s de caché).
let mySession = null;
let lockCache = { at: 0, locked: false };
const csvRows = (text) => text.split(/\r?\n/).map((l) => l.match(/"([^"]*)"/g)?.map((x) => x.slice(1, -1))).filter((f) => f && f.length >= 4);
function lockedNow() {
  if (Date.now() - lockCache.at < 1500) return lockCache.locked;
  let locked = false;
  try {
    mySession ??= csvRows(execFileSync("tasklist", ["/FI", `PID eq ${process.pid}`, "/FO", "CSV", "/NH"], { encoding: "utf8", windowsHide: true }))[0]?.[3] ?? "";
    if (mySession) {
      const rows = csvRows(execFileSync("tasklist", ["/FI", "IMAGENAME eq LogonUI.exe", "/FO", "CSV", "/NH"], { encoding: "utf8", windowsHide: true }));
      locked = rows.some((f) => /^logonui/i.test(f[0]) && f[3] === mySession);
    }
  } catch {
    /* sin tasklist: no se puede saber, se sigue como si no */
  }
  lockCache = { at: Date.now(), locked };
  return locked;
}
// La ventana de delante es de LogonUI (más lento: solo cuando una captura ha fallado).
function foregroundIsLogon() {
  const ps = `Add-Type @'
using System; using System.Runtime.InteropServices;
public class F { [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
[DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid); }
'@
$h = [F]::GetForegroundWindow(); $o = 0; [F]::GetWindowThreadProcessId($h, [ref]$o) | Out-Null
if ($o -ne 0) { (Get-Process -Id $o -ErrorAction SilentlyContinue).ProcessName }`;
  try {
    return /^logonui$/i.test(execFileSync("powershell", ["-NoProfile", "-Command", ps], { encoding: "utf8", windowsHide: true }).trim());
  } catch {
    return false;
  }
}
// Un único fallo claro y se termina (en vez de decenas de fallos de captura).
async function abortScreen(reason) {
  fail("pantalla", reason);
  await finish();
}
// Espera hasta 2 min a que se desbloquee (o a que `ok()` diga que ya pinta). Si no, termina la prueba.
async function waitScreen(why, ok = async () => !lockedNow()) {
  const t0 = Date.now();
  let shown = 0;
  while (Date.now() - t0 < 120000) {
    if (await ok()) {
      if (shown) log(`${why.ok}: sigue la prueba.`);
      return;
    }
    if (!shown || Date.now() - shown >= 30000) {
      log(`${why.wait}: esperando… (${Math.round((Date.now() - t0) / 1000)} s)`);
      shown = Date.now();
    }
    await sleep(2000);
  }
  await abortScreen(why.abort);
}
const LOCKED = { wait: "Pantalla bloqueada", ok: "Pantalla desbloqueada", abort: "La pantalla estaba bloqueada; repite la prueba" };
// Antes de cada captura o clic.
async function screenReady() {
  if (lockedNow()) await waitScreen(LOCKED);
}
// Captura con la pantalla comprobada. `critical`: si la ventana no pinta (pantalla apagada o bloqueada), espera y
// reintenta hasta 2 min; si sigue sin pintar, termina con un único fallo. Devuelve si se hizo la captura.
async function shot(target, path, { critical = false, timeout = 10000 } = {}) {
  await screenReady();
  try {
    await target.screenshot({ path, timeout });
    return true;
  } catch {
    if (!critical) return false;
  }
  const locked = lockedNow() || foregroundIsLogon();
  const why = locked ? LOCKED : { wait: "La ventana no pinta (¿pantalla apagada?)", ok: "La ventana vuelve a pintar", abort: "La pantalla estaba apagada o la ventana no pintaba; repite la prueba" };
  let painted = false;
  await waitScreen(why, async () => {
    if (locked && lockedNow()) return false;
    painted = await target.screenshot({ path, timeout: 5000 }).then(() => true, () => false);
    return painted;
  });
  return painted;
}

// ── 1. Preparar una carpeta portable limpia ────────────────────────────────
const work = mkdtempSync(join(tmpdir(), "adminops-exe-"));
let exe;
const given = opt("--exe");
if (given) {
  exe = join(work, "AdminOps.exe");
  cpSync(given, exe);
  const lhm = join(root, "src-tauri", "resources", "lhm");
  if (existsSync(lhm)) cpSync(lhm, join(work, "lhm"), { recursive: true });
  writeFileSync(join(work, "AdminOps.portable"), "Prueba sobre el programa compilado.\n");
} else {
  const zip = join(root, "release", `v${version}`, `AdminOps-${version}-portable.zip`);
  if (!existsSync(zip)) {
    console.error(`No está ${zip}. Compila la versión o pasa --exe <ruta>.`);
    process.exit(2);
  }
  // El tar de Windows: el de Git (si la prueba se lanza desde Git Bash) toma «F:» por un servidor remoto.
  execFileSync(join(process.env.SystemRoot ?? "C:\\Windows", "System32", "tar.exe"), ["-xf", zip, "-C", work]);
  const inner = readdirSync(work).find((d) => statSync(join(work, d)).isDirectory());
  exe = join(work, inner, "AdminOps.exe");
}
const dataDir = join(dirname(exe), "AdminOps-data");
mkdirSync(dataDir, { recursive: true });
// Ajustes vacíos (todo por defecto): sin ellos, el portable «vacío» se trae los
// datos de AdminOps instalado en este equipo (storage::migrate_if_needed), con
// sus portales y ajustes como «Al cerrar, minimizar», y la prueba deja de ser limpia.
// «onboarded»: sin él sale el asistente de inicio, que tapa la ventana y deja el portal escondido.
// «rocketTools»: la barra de la prueba lleva el teclado y la impresora, cuyos paneles solo leen. «netOff»: sin
// salir a Internet (velocidad e IP pública apagadas), así la prueba no depende de la red ni gasta datos.
// «checkUpdates» apagado: al recompilar una versión ya publicada, la app ve la suya distinta de la de
// GitHub y abre «revisada disponible», que tapa Correo y tumba la prueba del portal.
const ROCKET_TEST_TOOLS = ["rec", "clip", "speed", "note", "mon", "fix", "card", "help", "teams", "mail", "app", "keyboard", "printer"];
writeFileSync(join(dataDir, "settings.json"), JSON.stringify({ onboarded: true, rocket: "off", rocketTools: ROCKET_TEST_TOOLS, netOff: ["speedtest", "publicip"], checkUpdates: false }));

// ── 2. Portal de prueba: una página con sesión (cookie) y un contador ──────
let visits = 0;
const portal = createServer((req, res) => {
  if (req.url === "/favicon.ico") return res.writeHead(404).end();
  visits++;
  const cookie = req.headers.cookie ?? "";
  const session = /sesion=(\w+)/.exec(cookie)?.[1];
  const headers = { "content-type": "text/html; charset=utf-8" };
  if (!session) headers["set-cookie"] = `sesion=${Math.random().toString(36).slice(2, 10)}; Path=/; Max-Age=3600`;
  res.writeHead(200, headers).end(`<!doctype html><title>Portal de prueba</title>
<body style="font:16px system-ui;padding:2rem"><h1 id="estado">${session ? "Sesión: " + session : "Sin sesión"}</h1>
<p>Página del portal de prueba de AdminOps.</p></body>`);
});
await new Promise((r) => portal.listen(0, "127.0.0.1", r));
const portalUrl = `http://127.0.0.1:${portal.address().port}/`;
writeFileSync(join(dataDir, "portals.json"), JSON.stringify([{ id: "prueba", name: "Portal de prueba", url: portalUrl, extraDomains: [], kind: "mail" }], null, 2));

// ── 3. Arrancar el .exe con el puerto de depuración de WebView2 ────────────
const conf = JSON.parse(readFileSync(join(root, "src-tauri", "tauri.conf.json"), "utf8"));
const baseArgs = conf.app?.windows?.[0]?.additionalBrowserArgs ?? "";
const cdpPort = 9300 + Math.floor(Math.random() * 500);
const webviewData = join(work, "webview2");
const env = { ...process.env, WEBVIEW2_USER_DATA_FOLDER: webviewData, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `${baseArgs} --remote-debugging-port=${cdpPort}`.trim() };
// Sin --admin: se abre sin pedir administrador (desde la 1.5.2 ya es lo normal; esto queda por las versiones de antes).
if (!asAdmin) env.__COMPAT_LAYER = "RunAsInvoker";
// La prueba no deja el cohete al cerrar ni pone su arranque con Windows en el equipo de quien compila.
env.ADMINOPS_NO_ROCKET_BEHIND = "1";

keepAwake();
const started = Date.now();
let elevatedLaunch = false;
let pid = await launch();
// Q1: un pedido a la tarea de modo técnico (lanzar-tecnico.ps1) y su respuesta (null si no contesta a tiempo).
async function askTech(request, timeoutMs) {
  mkdirSync(techDir, { recursive: true });
  const answer = join(techDir, "respuesta.txt");
  rmSync(answer, { force: true });
  writeFileSync(join(techDir, "pedido.json"), JSON.stringify(request));
  try {
    execFileSync("schtasks", ["/run", "/tn", TECH_TASK], { stdio: "ignore", windowsHide: true });
  } catch {
    return "error no se pudo lanzar la tarea";
  }
  for (let t = 0; t < timeoutMs; t += 250) {
    if (existsSync(answer)) {
      await sleep(150);
      return readFileSync(answer, "utf8").trim();
    }
    await sleep(250);
  }
  return null;
}
async function launchTech() {
  elevatedLaunch = true;
  // La tarea pone ella misma la carpeta de WebView2 (work\webview2, la misma que webviewData) y los argumentos del
  // navegador: solo se le pasa el puerto.
  if (baseArgs !== "--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection") fail("modo técnico", "additionalBrowserArgs cambió en tauri.conf.json: actualiza tests/exe/lanzar-tecnico.ps1 y repite --preparar-tecnico");
  const r = await askTech({ accion: "abrir", carpeta: work, exe, puerto: cdpPort }, 20000);
  const m = /^pid (\d+)$/.exec(r ?? "");
  if (!m) {
    console.error(`La tarea de modo técnico no abrió el .exe (${r ?? "no contestó en 20 s"}).`);
    stopAwake();
    process.exit(1);
  }
  return Number(m[1]);
}
async function launch() {
  if (tech) return launchTech();
  if (asAdmin) return launchElevated();
  try {
    const child = spawn(exe, [], { env, detached: true, stdio: "ignore" });
    await new Promise((ok, ko) => {
      child.once("spawn", ok);
      child.once("error", ko);
    });
    child.unref();
    return child.pid;
  } catch (e) {
    console.error(`No se pudo abrir el .exe sin pedir administrador (${e.code ?? e.message}). Para probarlo como administrador: --admin.`);
    process.exit(1);
  }
}
function launchElevated() {
  log("Como administrador: Windows va a preguntar (UAC).");
  elevatedLaunch = true;
  const ps = `$env:WEBVIEW2_USER_DATA_FOLDER='${webviewData}'; $env:WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS='${env.WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS}'; (Start-Process -FilePath '${exe}' -PassThru).Id | Out-File -Encoding ascii '${join(work, "pid.txt")}'`;
  execFileSync("powershell", ["-NoProfile", "-Command", `Start-Process powershell -Verb RunAs -Wait -WindowStyle Hidden -ArgumentList '-NoProfile','-Command',"${ps.replace(/"/g, '`"')}"`]);
  return Number(readFileSync(join(work, "pid.txt"), "utf8").trim());
}

// Si algo revienta a medias, se cierra igual el programa y cuenta como fallo.
process.on("uncaughtException", async (e) => {
  fail("prueba", `se cortó: ${String(e?.message ?? e).split(/\r?\n/)[0]}`);
  await finish();
});

let browser;
for (let i = 0; i < 60 && !browser; i++) {
  try {
    browser = await chromium.connectOverCDP(`http://127.0.0.1:${cdpPort}`, { timeout: 2000 });
  } catch {
    await sleep(500);
  }
}
if (!browser) {
  fail("arranque", "la ventana de AdminOps no abrió su WebView2 en 30 s");
  await finish();
}
const findMain = () => browser.contexts().flatMap((c) => c.pages()).find((p) => /tauri\.localhost|^tauri:/.test(p.url()));
let page;
for (let i = 0; i < 40 && !page; i++) {
  page = findMain();
  if (!page) await sleep(250);
}
if (!page) {
  fail("arranque", "no aparece la página de AdminOps");
  await finish();
}
const errors = [];
page.on("pageerror", (e) => errors.push(`[excepción] ${e.message}`));
page.on("console", (m) => m.type() === "error" && errors.push(`[consola] ${m.text().split("\n")[0].slice(0, 300)}`));
try {
  await page.waitForSelector("main", { timeout: 15000 });
  const ms = Date.now() - started;
  log(`Arranque: ${(ms / 1000).toFixed(1)} s hasta pintar.`);
  // Para la prueba de rapidez (tests/perf/budget.mjs); con UAC por medio no vale.
  if (!elevatedLaunch) writeFileSync(join(out, "startup.json"), JSON.stringify({ ms }));
} catch {
  fail("arranque", "no pintó en 15 s");
}
if (!(await shot(page, join(out, "00-arranque.png"), { critical: true }))) fail("arranque", "la captura no termina en 10 s (la ventana no pinta)");

// Sin administrador, AdminOps tiene que haber abierto con la interfaz de usuario (sin Clientes ni Diagnóstico).
if (!tech) {
  const mode = await page.evaluate(() => JSON.parse(localStorage.getItem("adminops.prefs") ?? "{}").mode).catch(() => null);
  const admin = await page.evaluate(() => window.__TAURI_INTERNALS__.invoke("is_admin")).catch(() => null);
  if (admin === false && mode !== "user") fail("modo usuario", `sin administrador la interfaz quedó en «${mode}», no en la de usuario`);
  else if (admin === false) log("Modo usuario: sin administrador abre con la interfaz de usuario.");
}
// Que no salgan las novedades ni el recorrido encima de todo.
await page.evaluate((v) => {
  localStorage.setItem("adminops-seen-version", v);
  // Sin administrador AdminOps enseña la interfaz de usuario; la prueba recorre la de técnico.
  sessionStorage.setItem("adminops.interfazCompleta", "1");
}, version);
// Las novedades ya se abrieron al arrancar (versión «nueva» en un perfil limpio):
// se recarga para empezar sin ellas encima, que tapan los portales.
await page.reload({ waitUntil: "domcontentloaded" });
await page.waitForSelector("main", { timeout: 15000 }).catch(() => fail("arranque", "no volvió a pintar tras recargar"));
await sleep(500);
if (tech) {
  const admin = await page.evaluate(() => window.__TAURI_INTERNALS__.invoke("is_admin")).catch(() => null);
  if (admin !== true) fail("modo técnico", "el programa no se abrió como administrador");
  else log("Modo técnico: abierto como administrador por la tarea programada (sin UAC).");
}

// ── 4. Todas las pantallas, en los dos temas ───────────────────────────────
function pages() {
  const src = readFileSync(join(root, "src", "components", "Sidebar.tsx"), "utf8");
  const block = src.slice(src.indexOf("export type PageId"), src.indexOf(";", src.indexOf("export type PageId")));
  return [...block.matchAll(/"([a-z]+)"/g)].map((m) => m[1]);
}
// Pantallas que viven como pestaña de otra (PAGE_ALIAS en Sidebar.tsx): «vault» se ve dentro de «data».
const alias = (() => {
  const src = readFileSync(join(root, "src", "components", "Sidebar.tsx"), "utf8");
  const start = src.indexOf("export const PAGE_ALIAS");
  const block = src.slice(start, src.indexOf("};", start));
  return Object.fromEntries([...block.matchAll(/^\s*([a-z]+):\s*\["([a-z]+)"/gm)].map((m) => [m[1], m[2]]));
})();
// Las secciones (pestañas) de cada pantalla, de src/lib/sections.ts. Las que dependen de algo apagado
// (`...(WEB_TICKETS ? [...] : [])`) no se leen: no empiezan la línea con «{ id:».
function sections() {
  const src = readFileSync(join(root, "src", "lib", "sections.ts"), "utf8");
  const start = src.indexOf("export const SECTIONS");
  const block = src.slice(start, src.indexOf("\n};", start));
  const map = {};
  let current = null;
  for (const line of block.split(/\r?\n/)) {
    const pageMatch = /^ {2}([a-z]+): \[/.exec(line);
    if (pageMatch) current = map[pageMatch[1]] = [];
    const item = /^\s*\{ id: "([a-z0-9-]+)", label: "([^"]+)"/.exec(line);
    if (item && current) current.push({ id: item[1], label: item[2] });
  }
  return map;
}
const go = (id, focus = null) => page.evaluate(([p, f]) => window.dispatchEvent(new CustomEvent("adminops:navigate", { detail: { page: p, focus: f } })), [id, focus]);
// Solo las que se ven: las pantallas y secciones que siguen abiertas por detrás (ocultas) tienen sus propias pestañas.
const selectedTabs = () =>
  page.evaluate(() =>
    [...document.querySelectorAll('[role="tab"][aria-selected="true"]')]
      .filter((t) => t.checkVisibility())
      .map((t) => t.textContent.trim())
      .join(" › "),
  );
const shown = () =>
  page.evaluate(() => {
    const el = [...document.querySelectorAll("[data-page]")].find((e) => !e.hidden);
    const text = el?.innerText ?? "";
    const bg = getComputedStyle(document.body).backgroundColor;
    // Un botón que pide pasar a modo técnico (NeedsAdmin, ui.tsx…): en la pasada de modo técnico es un fallo.
    const asksTech = [...(el?.querySelectorAll("button") ?? [])].some((b) => b.checkVisibility() && /Pasar a modo técnico/.test(b.textContent ?? ""));
    return { id: el?.getAttribute("data-page") ?? "", empty: text.trim().length < 20, crashed: /Algo falló|Something went wrong/.test(text), bg, theme: document.documentElement.dataset.theme, asksTech };
  });
const luminance = (rgb) => {
  const [r, g, b] = (rgb.match(/\d+/g) ?? ["0", "0", "0"]).map(Number);
  return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
};

if (!quick) {
  for (const theme of ["light", "dark"]) {
    await page.evaluate((t) => localStorage.setItem("adminops.theme", t), theme);
    await page.reload({ waitUntil: "domcontentloaded" });
    await page.waitForSelector("main", { timeout: 15000 }).catch(() => fail(`tema ${theme}`, "no volvió a pintar al recargar"));
    const secs = sections();
    let visited = 0;
    for (const p of pages()) {
      if (["tickets", "mail", "teams"].includes(p)) continue; // portales: se prueban aparte
      // Sin secciones, la pantalla tal cual; con ellas, cada sección (la primera es la que abre la pantalla).
      const stops = secs[p]?.length ? secs[p].map((x) => x.id) : [null];
      let prevTabs = null;
      for (const section of stops) {
        const where = section ? `${theme} › ${p} › ${section}` : `${theme} › ${p}`;
        const before = errors.length;
        await go(p, section);
        await sleep(section ? 700 : 900);
        const s = await shown();
        if (!(await shot(page, join(out, `${theme}-${p}${section ? `-${section}` : ""}.png`), { critical: true }))) fail(where, "la captura no termina en 10 s (la ventana no pinta)");
        visited++;
        const lum = luminance(s.bg);
        const fresh = errors.slice(before);
        if (s.id !== (alias[p] ?? p)) fail(where, `se ve «${s.id}»`);
        if (s.empty) fail(where, "vacía");
        if (s.crashed) fail(where, "«Algo falló»");
        if (tech && s.asksTech) fail(where, "pide «Pasar a modo técnico» estando ya en modo técnico");
        if (s.theme !== theme) fail(where, `el tema aplicado es «${s.theme}»`);
        if (theme === "light" && lum < 0.5) fail(where, `fondo oscuro en modo claro (${s.bg})`);
        if (fresh.length) fail(where, fresh.slice(0, 3).join(" · "));
        // Ir a otra sección tiene que cambiar la pestaña elegida (si la pantalla tiene pestañas).
        if (section) {
          const tabs = await selectedTabs();
          if (prevTabs !== null && tabs && tabs === prevTabs) fail(where, `no cambió de sección (sigue en «${tabs}»)`);
          prevTabs = tabs;
        }
      }
    }
    log(`Pantallas y secciones (tema ${theme}): ${visited}.`);
  }
}

// ── 5. Portal: carga, se oculta y conserva la sesión ───────────────────────
const portalPage = async () => {
  for (let i = 0; i < 40; i++) {
    const p = browser.contexts().flatMap((c) => c.pages()).find((x) => x.url().startsWith(portalUrl));
    if (p) return p;
    await sleep(250);
  }
  return null;
};
// Tickets está apagado (src/lib/features.ts): los portales se prueban con el de Correo, que es el mismo mecanismo.
await go("mail");
let pp = await portalPage();
if (!pp) {
  fail("portal", "Correo no abrió el portal de prueba en 10 s (ver portal-sin-abrir.png)");
  await shot(page, join(out, "portal-sin-abrir.png"));
}
else {
  await pp.waitForSelector("#estado", { timeout: 10000 }).catch(() => fail("portal", "el portal no terminó de cargar («Abriendo…» colgado)"));
  await shot(page, join(out, "portal.png"));
  // Que el portal no tape nada fuera de Correo lo comprueba el clic de verdad
  // del paso 6: document.visibilityState no sirve, porque al ocultar la vista
  // nativa la página de dentro sigue diciendo «visible».
  const loads = visits;
  await go("settings");
  await sleep(800);
  await go("mail");
  await sleep(800);
  pp = await portalPage();
  if (!pp) fail("portal", "al volver a Correo el portal ya no está");
  else {
    // Al volver no se recarga: se enseña la misma vista, viva.
    if (visits !== loads) fail("portal", `se recargó al volver a Correo (${visits - loads} cargas de más)`);
    // Y la sesión (la cookie) sobrevive: al recargar, el portal reconoce al usuario.
    await pp.reload({ waitUntil: "domcontentloaded" }).catch(() => {});
    const again = await pp.textContent("#estado").catch(() => "");
    if (!/Sesión/.test(again)) fail("portal", `perdió la sesión: al recargar dice «${again}»`);
  }
}

// ── 6. ¿Se puede pulsar? Un clic de ratón de verdad tras el portal ─────────
// En modo técnico no: Windows no deja que un proceso sin elevar (esta prueba) haga clic en uno elevado (UIPI).
if (tech) log("¿Se puede pulsar?: no se prueba en modo técnico (la pasada normal ya lo comprueba).");
else {
await go("settings");
await sleep(800);
const target = await page.evaluate(() => {
  const b = document.createElement("button");
  b.id = "prueba-clic";
  b.textContent = "Prueba de clic";
  Object.assign(b.style, { position: "fixed", left: "50%", top: "50%", width: "160px", height: "48px", zIndex: "2147483647" });
  b.onclick = () => (b.dataset.pulsado = "1");
  document.body.appendChild(b);
  const r = b.getBoundingClientRect();
  return { x: window.screenX + r.left + r.width / 2, y: window.screenY + r.top + r.height / 2, dpr: window.devicePixelRatio };
});
// El portal escucha también: si el clic le llega a él, es que sigue encima (el fallo de la 1.1.6).
const portalNow = await portalPage();
await portalNow?.evaluate(() => document.addEventListener("mousedown", () => (window.__clicado = true), true)).catch(() => {});
const clickAt = () => realClick(Math.round(target.x * target.dpr), Math.round(target.y * target.dpr));
const pressed = () => page.evaluate(() => document.getElementById("prueba-clic")?.dataset.pulsado === "1");
await screenReady();
let under = clickAt();
await sleep(700);
let clicked = await pressed();
const portalGot = async () => (await portalNow?.evaluate(() => !!window.__clicado).catch(() => false)) ?? false;
if (!clicked && !(await portalGot())) {
  // A veces Windows se queda el primer clic para activar la ventana: uno más.
  await screenReady();
  under = clickAt();
  await sleep(700);
  clicked = await pressed();
}
if (!clicked) {
  if (await portalGot()) fail("¿se puede pulsar?", "el clic en Ajustes se lo llevó el portal: sigue encima aunque no se vea");
  else if (under.pid !== pid) fail("¿se puede pulsar?", `el clic cayó en otro programa (pid ${under.pid}, clase «${under.cls}»): AdminOps no estaba delante; repite sin tocar nada`);
  else fail("¿se puede pulsar?", `el clic no llegó a la página (bajo el ratón: «${under.cls}» de AdminOps)`);
}
await page.evaluate(() => document.getElementById("prueba-clic")?.remove());
}

// ── 7. Grabar el fallo: 5 s del monitor principal, sin clics ni micrófono ──
{
  const invoke = (cmd, a) => page.evaluate(([c, x]) => window.__TAURI_INTERNALS__.invoke(c, x), [cmd, a]);
  try {
    await invoke("faultrec_start", { monitor: null, opts: { input: false, mic: false } });
    await sleep(5000);
    const rec = await invoke("faultrec_stop", {});
    if (!rec || rec.secs < 3) fail("grabación", `el vídeo dura ${rec?.secs ?? 0} s (se esperaban unos 5)`);
    else if (!(rec.bytes > 0)) fail("grabación", "el vídeo se guardó vacío");
    else log(`Grabación: ${Number(rec.secs).toFixed(1)} s, ${Math.round(rec.bytes / 1024)} KB.`);
    if (rec?.id) await invoke("faultrec_delete", { id: rec.id }).catch((e) => fail("grabación", `no se pudo borrar: ${e?.message ?? e}`));
  } catch (e) {
    fail("grabación", String(e?.message ?? e).split(/\r?\n/)[0]);
    await invoke("faultrec_stop", {}).catch(() => {});
  }
  await sleep(800);
}

function realClick(x, y) {
  // Proceso consciente de los PPP para que las coordenadas sean píxeles reales.
  const ps = `Add-Type @'
using System; using System.Runtime.InteropServices;
public class C { [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
[DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
[DllImport("user32.dll")] public static extern void mouse_event(uint f, int x, int y, int d, IntPtr e);
[StructLayout(LayoutKind.Sequential)] public struct P { public int X; public int Y; }
[DllImport("user32.dll")] public static extern IntPtr WindowFromPoint(P p);
[DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
[DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetClassName(IntPtr h, System.Text.StringBuilder s, int n);
[DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
[DllImport("user32.dll")] public static extern IntPtr GetAncestor(IntPtr h, uint f);
[DllImport("user32.dll")] public static extern void keybd_event(byte k, byte s, uint f, IntPtr e);
[DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int c); }
'@
[C]::SetProcessDPIAware() | Out-Null
$w = (Get-Process -Id ${pid} -ErrorAction SilentlyContinue).MainWindowHandle
# Windows solo deja traer una ventana al frente a quien acaba de usar el teclado: se pulsa Alt antes.
if ($w -and $w -ne [IntPtr]::Zero) { [C]::keybd_event(0x12,0,0,[IntPtr]::Zero); [C]::keybd_event(0x12,0,2,[IntPtr]::Zero); [C]::ShowWindow($w, 9) | Out-Null; [C]::SetForegroundWindow($w) | Out-Null; Start-Sleep -Milliseconds 400 }
[C]::SetCursorPos(${x}, ${y}) | Out-Null; Start-Sleep -Milliseconds 150
$p = New-Object C+P; $p.X = ${x}; $p.Y = ${y}
$h = [C]::WindowFromPoint($p); $r = [C]::GetAncestor($h, 2); $o = 0; [C]::GetWindowThreadProcessId($r, [ref]$o) | Out-Null
$sb = New-Object System.Text.StringBuilder 256; [C]::GetClassName($h, $sb, 256) | Out-Null
# Solo si debajo está AdminOps: si la persona está usando el equipo, el clic no cae en su ventana.
if ($o -eq ${pid}) { [C]::mouse_event(2,0,0,0,[IntPtr]::Zero); [C]::mouse_event(4,0,0,0,[IntPtr]::Zero) }
"$o|$($sb.ToString())"`;
  const [p, cls] = execFileSync("powershell", ["-NoProfile", "-Command", ps], { encoding: "utf8" }).trim().split("|");
  return { pid: Number(p), cls: cls ?? "" };
}

// ── 7b. La barra de uso rápido (ventana «rocket») ─────────────────────────────
// El cohete es otra ventana de WebView2 (rocket.rs, etiqueta «rocket»). Comparte la carpeta de datos y los
// argumentos del navegador con la principal, así que el mismo puerto de depuración la expone como una página más;
// se reconoce por `window.__ADMINOPS_ROCKET__` (su script de inicio). La prueba lo enciende en modo escritorio
// (la prueba arranca con `rocket: "off"`), y al terminar lo apaga. Si no se puede encender o su página no aparece
// por CDP, se avisa y se salta: no rompe la build.
await rocketBarCheck();

async function rocketBarCheck() {
  if (args.includes("--no-rocket")) return log("Cohete: omitido (--no-rocket).");
  const invoke = (cmd, a) => page.evaluate(([c, x]) => window.__TAURI_INTERNALS__.invoke(c, x), [cmd, a]);
  const skip = (why) => log(`⚠ Cohete: no se probó la barra (${why}).`);
  try {
    await invoke("rocket_set_mode", { mode: "desktop" });
  } catch (e) {
    return skip(`no se pudo encender el cohete: ${String(e?.message ?? e).split(/\r?\n/)[0]}`);
  }
  try {
    let rk = null;
    for (let i = 0; i < 60 && !rk; i++) {
      for (const p of browser.contexts().flatMap((c) => c.pages())) {
        if (await p.evaluate(() => window.__ADMINOPS_ROCKET__ === true).catch(() => false)) rk = p;
      }
      if (!rk) await sleep(250);
    }
    if (!rk) return skip("la ventana del cohete no aparece por el puerto de depuración (CDP) en 15 s");
    await rk.waitForSelector("#root *", { timeout: 15000 }).catch(() => {});

    // Saca la barra (si estaba escondida, el cohete la abre al tocarlo) y la mantiene abierta con el ratón encima.
    const ensureOpen = async () => {
      for (let i = 0; i < 4; i++) {
        if (await rk.$(".rkb-col .rkb-tools")) return true;
        const opener = await rk.$(".rkb-tab, .rkb-bubble, [aria-label='Sacar la barra de AdminOps']");
        await opener?.click({ timeout: 3000 }).catch(() => {});
        await rk.waitForSelector(".rkb-col .rkb-tools", { timeout: 2500 }).catch(() => {});
      }
      return !!(await rk.$(".rkb-col .rkb-tools"));
    };
    if (!(await ensureOpen())) {
      fail("cohete", "la barra no se abre (ver cohete-cerrado.png)");
      await shot(rk, join(out, "cohete-cerrado.png"));
      return;
    }

    // Cada herramienta que debe verse tiene su botón: las de fábrica de este equipo (con o sin administrador).
    const src = readFileSync(join(root, "src", "lib", "api", "rocketbar.ts"), "utf8");
    const labelOf = Object.fromEntries([...src.slice(src.indexOf("export const TOOL_LABEL")).matchAll(/^\s+([a-z]+): "([^"]+)"/gm)].map((m) => [m[1], m[2]]));
    // Los ajustes de la prueba fijan la barra (rocketTools): esos son los botones esperados.
    const expected = ROCKET_TEST_TOOLS.filter((t) => labelOf[t]);
    const labels = await rk.$$eval(".rkb-tools .rkb-btn", (bs) => bs.map((b) => b.getAttribute("aria-label") ?? ""));
    if (!labels.length) fail("cohete", "la barra no tiene ningún botón de herramienta");
    for (const t of expected) if (!labels.includes(labelOf[t])) fail("cohete", `falta el botón de «${labelOf[t]}»`);
    for (const l of labels) if (!l.trim()) fail("cohete", "hay un botón de la barra sin aria-label");
    log(`Cohete: ${labels.length} botones (${expected.length} esperados).`);

    // Cada panel: se abre, cabe dentro de la ventana y Esc lo cierra.
    const fits = () =>
      rk.evaluate(() => {
        const el = document.querySelector(".rk-panel");
        if (!el) return null;
        const r = el.getBoundingClientRect();
        const w = document.documentElement.clientWidth;
        const h = document.documentElement.clientHeight;
        return { ok: r.width > 0 && r.height > 0 && r.left >= -0.5 && r.top >= -0.5 && r.right <= w + 0.5 && r.bottom <= h + 0.5, box: [r.left, r.top, r.right, r.bottom].map(Math.round).join(","), win: `${w}x${h}` };
      });
    for (const tool of ["keyboard", "printer"]) {
      const label = labelOf[tool];
      if (!labels.includes(label)) continue; // ya se dio por fallo arriba si debía estar
      await ensureOpen();
      await rk.click(`.rkb-tools [aria-label="${label}"]`, { timeout: 4000 }).catch((e) => fail("cohete", `no se pudo pulsar «${label}»: ${String(e.message).split("\n")[0]}`));
      const opened = await rk.waitForSelector(".rk-panel", { timeout: 10000 }).then(() => true, () => false);
      if (!opened) {
        fail("cohete", `«${label}» no abrió su panel`);
        await shot(rk, join(out, `cohete-${tool}-sin-panel.png`));
        continue;
      }
      // La ventana crece a su ancho de panel de forma asíncrona: se espera a que quepa (hasta 3 s).
      let f = await fits();
      for (let i = 0; i < 12 && f && !f.ok; i++) {
        await sleep(250);
        f = await fits();
      }
      await shot(rk, join(out, `cohete-${tool}.png`));
      if (!f?.ok) fail("cohete", `el panel de «${label}» no cabe en la ventana (panel ${f?.box}, ventana ${f?.win})`);
      await rk.keyboard.press("Escape");
      const closed = await rk.waitForSelector(".rk-panel", { state: "detached", timeout: 3000 }).then(() => true, () => false);
      if (!closed) fail("cohete", `Esc no cerró el panel de «${label}»`);
    }
  } catch (e) {
    fail("cohete", String(e?.message ?? e).split(/\r?\n/)[0]);
  } finally {
    await invoke("rocket_set_mode", { mode: "off" }).catch(() => {});
    await sleep(800);
  }
}

await finish();

// ── 7. Cerrar y comprobar que no queda nada ────────────────────────────────
async function finish() {
  stopAwake();
  // Modo técnico: se le pide a AdminOps que se cierre (taskkill sin elevar no puede con él) y la tarea mira lo que queda.
  // (try: si el arranque falló antes de declarar `page`, ni existe)
  try {
    if (tech) await Promise.race([page?.evaluate(() => window.__TAURI_INTERNALS__.invoke("quit_app")).catch(() => {}), sleep(3000)]);
  } catch {
    /* sin página */
  }
  try {
    await browser?.close();
  } catch {
    /* ya cerrado */
  }
  if (tech) {
    const r = await askTech({ accion: "cerrar", carpeta: work }, 30000);
    const m = /^quedaban (\d+) (\d+)$/.exec(r ?? "");
    if (!m) fail("cierre", `la tarea de modo técnico no pudo comprobarlo (${r ?? "no contestó en 30 s"})`);
    else {
      if (m[1] !== "0") fail("cierre", `quedaron ${m[1]} procesos de AdminOps abiertos 10 s después de cerrar`);
      if (m[2] !== "0") fail("cierre", `quedaron ${m[2]} procesos de WebView2 abiertos 10 s después de cerrar`);
    }
  } else if (pid) {
    try {
      execFileSync("taskkill", ["/PID", String(pid)], { stdio: "ignore" });
    } catch {
      /* sin ventana o ya cerrado */
    }
    let alive = true;
    for (let i = 0; i < 20 && alive; i++) {
      await sleep(500);
      alive = execFileSync("tasklist", ["/FI", `PID eq ${pid}`, "/NH"], { encoding: "utf8" }).includes(String(pid));
    }
    if (alive) {
      fail("cierre", "la ventana no se cerró en 10 s");
      execFileSync("taskkill", ["/F", "/T", "/PID", String(pid)], { stdio: "ignore" });
    }
    // WebView2 cierra sus procesos poco a poco (los de los portales tardan más):
    // se espera hasta 10 s antes de dar por hecho que se quedaron colgados.
    const count = () => execFileSync("powershell", ["-NoProfile", "-Command", `@(Get-CimInstance Win32_Process -Filter "Name='msedgewebview2.exe'" | Where-Object CommandLine -like '*${work.replace(/'/g, "''")}*').Count`], { encoding: "utf8" }).trim();
    let left = count();
    for (let i = 0; i < 10 && left !== "0"; i++) {
      await sleep(1000);
      left = count();
    }
    if (left !== "0") fail("cierre", `quedaron ${left} procesos de WebView2 abiertos 10 s después de cerrar`);
    // Ni el programa ni ninguna ventana suya (el contador de la grabación, la capa de la zona…).
    const mine = `Get-CimInstance Win32_Process -Filter "Name='AdminOps.exe'" | Where-Object ExecutablePath -like '${work.replace(/'/g, "''")}*'`;
    const ours = execFileSync("powershell", ["-NoProfile", "-Command", `@(${mine}).Count`], { encoding: "utf8" }).trim();
    if (ours !== "0") {
      fail("cierre", `quedaron ${ours} procesos de AdminOps abiertos`);
      execFileSync("powershell", ["-NoProfile", "-Command", `${mine} | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }`], { stdio: "ignore" });
    }
  }
  portal.close();
  log(`Portal de prueba: ${visits} visitas.`);
  try {
    rmSync(work, { recursive: true, force: true });
  } catch {
    /* algún archivo aún en uso; se queda en %TEMP% */
  }
  log(failures.length ? `\n✗ ${failures.length} fallos:\n  ${failures.join("\n  ")}` : "\n✓ Todo bien. Capturas en tests/exe/out.");
  process.exit(failures.length ? 1 : 0);
}
