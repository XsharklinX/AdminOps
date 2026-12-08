// Enlace entre AdminOps (`link.rs`): el técnico administra otro equipo de su red que también tiene AdminOps, sin
// entrar en su pantalla. Aquí, lo que la interfaz necesita: los comandos y cómo se cuenta cada resultado.
import { invoke } from "./api";

export interface PcLink {
  id: string;
  name: string;
  /** managed: lo administro yo · controller: me administra él. */
  role: "managed" | "controller";
  since: number;
  lastIp: string;
  /** Última vez que contestó por el enlace (ms). */
  seen: number;
  /** Se le conoce la dirección física: se puede encender por la red. */
  canWake: boolean;
}

export interface PendingPair {
  token: string;
  name: string;
  code: string;
}

export interface LinkStatus {
  accept: boolean;
  listening: boolean;
  elevated: boolean;
  port: number;
  links: PcLink[];
  pending: PendingPair | null;
}

/** Lo que un equipo enlazado cuenta de sí mismo. */
export interface RemoteStatus {
  name: string;
  version: string;
  elevated: boolean;
  /** Quién atiende allí: la app, la barra o el servicio del equipo. */
  host?: "app" | "bar" | "service";
  user?: string;
  os?: string;
  drive?: string;
  freeBytes?: number;
  totalBytes?: number;
  memUsed?: number;
  uptimeSecs?: number;
  rebootPending?: boolean;
  antivirus?: { state: "ok" | "bad" | "unknown"; text: string };
  /** La persona de ese equipo pidió ayuda y aún no la has visto. */
  help?: { id: string; when: number; user: string; text: string } | null;
}

/** El enlace del equipo (una tarea del sistema que lo atiende siempre). */
export interface ServiceState {
  wanted: boolean;
  answering: boolean;
  /** Se puede poner o quitar desde aquí: instalado y con administrador. */
  can: boolean;
  portable: boolean;
  /** Este equipo confía en un técnico (enlace de la empresa): sin eso, el enlace del equipo no se puede enlazar. */
  trusted: boolean;
}

/** Algo hecho en un equipo por el enlace (historial del técnico). */
export interface HistoryEntry {
  when: number;
  what: string;
  ok: boolean;
  detail: string;
}

/** Un equipo enlazado, como está ahora (el tablero). */
export interface BoardRow {
  id: string;
  name: string;
  ip: string;
  /** ok, o por qué no responde: off · moved · blocked · closed · unlinked · error. */
  state: string;
  why: string;
  status: RemoteStatus | null;
  seen: number;
  canWake: boolean;
  watched: boolean;
  checked: number;
  last: HistoryEntry | null;
}

/** Algo que hizo el técnico en este equipo (lo ve la persona en su Panel). */
export interface DoneEntry {
  when: number;
  who: string;
  what: string;
  detail: string;
  ok: boolean;
}

export interface HelpState {
  linked: boolean;
  help: { id: string; when: number; user: string; text: string } | null;
  seen: boolean;
}

export interface ReviewFinding {
  severity: "bad" | "warn" | "info";
  area: string;
  title: string;
  detail: string | null;
  proof: { when: string; what: string }[];
}

/** La revisión completa de un equipo enlazado. */
export interface RemoteReview {
  timestamp: number;
  findings: ReviewFinding[];
  security: number | null;
  unchecked: number;
  admin: boolean;
}

export interface CleanResult {
  freed: number;
  parts: { id: string; freed: number; note: string }[];
}

export interface RemoteTweak {
  id: string;
  name: string;
  description: string;
  status: string;
  needsAdmin: boolean;
  supported: boolean;
  reboot: boolean;
}

export type LinkAction =
  | { do: "status" }
  | { do: "clean"; parts: string[] }
  | { do: "apps" }
  | { do: "install"; id: string }
  | { do: "tweaks" }
  | { do: "tweak"; id: string; on: boolean }
  | { do: "notice"; text: string }
  | { do: "restart"; minutes: number }
  | { do: "restart-cancel" }
  | { do: "review" }
  | { do: "help-seen"; id: string };

export const linkApi = {
  status: () => invoke<LinkStatus>("link_status"),
  setAccept: (on: boolean) => invoke<LinkStatus>("link_set_accept", { on }),
  pair: (ip: string) => invoke<PcLink>("link_pair", { ip }),
  pairCancel: () => invoke<void>("link_pair_cancel"),
  pairAnswer: (token: string, accept: boolean) => invoke<void>("link_pair_answer", { token, accept }),
  remove: (id: string, role: PcLink["role"], ip?: string) => invoke<LinkStatus>("link_remove", { id, role, ip: ip ?? null }),
  /** Con `job`, lo que tarda va contando por dónde va (evento `link://progress`). */
  call: <T>(id: string, ip: string, action: LinkAction, job?: string) => invoke<T>("link_call", { id, ip, action, job: job ?? null }),
  /** El tablero de enlazados. `refresh`: les pregunta ahora y busca por la red a los que cambiaron de dirección. */
  board: (refresh: boolean) => invoke<BoardRow[]>("link_board", { refresh }),
  history: (id: string) => invoke<HistoryEntry[]>("link_history", { id }),
  /** «Avisarme cuando vuelva». */
  watch: (id: string, on: boolean) => invoke<void>("link_watch", { id, on }),
  wake: (id: string) => invoke<void>("link_wake", { id }),
  doneLog: () => invoke<DoneEntry[]>("link_done_log"),
  helpState: () => invoke<HelpState>("link_help_state"),
  helpAsk: (text: string) => invoke<HelpState>("link_help_ask", { text }),
  helpCancel: () => invoke<HelpState>("link_help_cancel"),
  /** ¿La red de este equipo está marcada como «Pública»? (así no entra el enlace) */
  netCheck: () => invoke<boolean>("link_net_check"),
  netPrivate: () => invoke<void>("link_net_private"),
  /** El enlace del equipo: lo atiende Windows siempre, sin que nadie tenga AdminOps abierto. */
  serviceState: () => invoke<ServiceState>("link_service_state"),
  serviceSet: (on: boolean) => invoke<ServiceState>("link_service_set", { on }),
  /** El enlace de la empresa: en qué técnico confía este equipo para enlazarse sin código. */
  trustState: () => invoke<{ name: string; mark: string } | null>("link_trust_state"),
  trustClear: () => invoke<void>("link_trust_clear"),
  /** La huella de la llave de este equipo como técnico. */
  techMark: () => invoke<string>("link_tech_mark"),
  /** Abre el diálogo de Windows para elegir el archivo. Devuelve cómo quedó allí, o "" si no se eligió ninguno. */
  sendFile: (id: string, ip: string) => invoke<string>("link_send_file", { id, ip }),
};

const base = (name: string) => name.trim().split(".")[0].toLowerCase();

/**
 * El enlace de un equipo de la lista, si lo administro. Por su nombre de red; si no coincide ninguno (la red no
 * siempre da el nombre entero), por la última dirección donde respondió. Si el router le dio esa dirección a otro
 * equipo, no pasa nada: ese otro no tiene la clave y no obedece.
 */
export function linkFor(pc: { name: string; ip: string }, links: PcLink[]): PcLink | null {
  const mine = links.filter((l) => l.role === "managed");
  const byName = pc.name ? mine.find((l) => base(l.name) === base(pc.name)) : undefined;
  return byName ?? mine.find((l) => l.lastIp === pc.ip) ?? null;
}

export const CLEAN_PARTS: { id: string; label: string; hint: string; admin?: boolean; on: boolean }[] = [
  { id: "temp", label: "Archivos temporales", hint: "Los de más de un día. Lo que esté en uso se salta.", on: true },
  { id: "browser", label: "Caché de los navegadores", hint: "Chrome, Edge, Brave y Firefox que estén cerrados. No toca contraseñas ni sesiones.", on: true },
  { id: "recycle", label: "Papelera", hint: "Solo lo que lleva más de 30 días.", on: true },
  { id: "thumbs", label: "Miniaturas", hint: "Windows las vuelve a crear cuando hacen falta.", on: false },
  { id: "update", label: "Restos de actualizaciones de Windows", hint: "Descargas ya instaladas.", admin: true, on: false },
];

/** «1,4 GB», «340 MB», «nada»: lo liberado, como se dice. */
export function freedText(bytes: number): string {
  const mb = bytes / 1_048_576;
  if (mb < 1) return "nada";
  if (mb < 1000) return `${Math.round(mb).toLocaleString("es")} MB`;
  return `${(mb / 1024).toLocaleString("es", { maximumFractionDigits: 1 })} GB`;
}

/** Lo que se le cuenta al técnico al acabar una limpieza. */
export function cleanSummary(r: CleanResult): string {
  return r.freed < 1_048_576 ? "No había nada que liberar: ya estaba limpio." : `Liberados ${freedText(r.freed)}.`;
}

/** ¿Se puede cambiar ese ajuste en el otro equipo tal como está abierto AdminOps allí? Si no, por qué. */
export function tweakBlocked(t: Pick<RemoteTweak, "supported" | "needsAdmin">, elevatedThere: boolean): string {
  if (!t.supported) return "Ese Windows no lo admite";
  if (t.needsAdmin && !elevatedThere) return "Necesita AdminOps como administrador en ese equipo";
  return "";
}

/** «2 de 5 MB», para la barra del archivo. */
export function fileProgress(sent: number, total: number): { pct: number; text: string } {
  if (!total) return { pct: 0, text: "Preparando…" };
  const mb = (n: number) => (n / 1_048_576).toLocaleString("es", { maximumFractionDigits: 1 });
  return { pct: Math.min(100, (sent / total) * 100), text: `${mb(sent)} de ${mb(total)} MB` };
}

/** «hace 3 min», «hace 4 días», «ahora»: cuánto hace de algo. */
export function agoText(when: number, now = Date.now()): string {
  const s = Math.max(0, Math.round((now - when) / 1000));
  if (!when) return "nunca";
  if (s < 90) return "ahora";
  if (s < 3600) return `hace ${Math.round(s / 60)} min`;
  if (s < 86_400) return `hace ${Math.round(s / 3600)} h`;
  const d = Math.round(s / 86_400);
  return `hace ${d} ${d === 1 ? "día" : "días"}`;
}

/** «hoy, 10:12», «ayer, 16:40», «lun 2, 9:05». */
export function whenText(when: number, now = Date.now()): string {
  const d = new Date(when);
  const day = (t: number) => new Date(new Date(t).getFullYear(), new Date(t).getMonth(), new Date(t).getDate()).getTime();
  const days = Math.round((day(now) - day(when)) / 86_400_000);
  const hour = d.toLocaleTimeString("es", { hour: "numeric", minute: "2-digit" });
  if (days === 0) return `hoy, ${hour}`;
  if (days === 1) return `ayer, ${hour}`;
  return `${d.toLocaleDateString("es", { weekday: "short", day: "numeric", month: days > 300 ? "short" : undefined })}, ${hour}`;
}

const GB = 1024 ** 3;

export type Tone = "bad" | "warn" | "ok" | "mute";

/** Un dato del estado, con su color: lo que enseñan la tarjeta y el tablero. */
export interface Fact {
  id: "user" | "free" | "uptime" | "mem" | "av" | "app";
  label: string;
  value: string;
  tone: Tone;
}

/** Los datos de un equipo enlazado, como se leen. Los mismos umbrales que el resto de AdminOps. */
export function statusFacts(s: RemoteStatus): Fact[] {
  const free = s.freeBytes ?? 0;
  const total = s.totalBytes ?? 0;
  const freeTone: Tone = !total ? "mute" : free < 5 * GB || free / total < 0.05 ? "bad" : free < 15 * GB || free / total < 0.1 ? "warn" : "ok";
  const days = Math.floor((s.uptimeSecs ?? 0) / 86_400);
  const mem = s.memUsed ?? 0;
  const av = s.antivirus?.state ?? "unknown";
  return [
    { id: "user", label: "Sesión", value: s.user ? (s.user.split(/[\\/]/).pop() ?? s.user) : "nadie", tone: "ok" },
    { id: "free", label: "Espacio libre", value: total ? `${Math.round(free / GB).toLocaleString("es")} GB` : "—", tone: freeTone },
    { id: "uptime", label: "Sin reiniciar", value: s.uptimeSecs == null ? "—" : days === 0 ? "hoy" : `${days} ${days === 1 ? "día" : "días"}`, tone: days >= 30 || s.rebootPending ? "warn" : "ok" },
    { id: "mem", label: "Memoria", value: s.memUsed == null ? "—" : `${mem} %`, tone: mem >= 90 ? "warn" : "ok" },
    { id: "av", label: "Antivirus", value: av === "ok" ? "al día" : av === "bad" ? "sin proteger" : "—", tone: av === "bad" ? "bad" : av === "ok" ? "ok" : "mute" },
    { id: "app", label: "AdminOps", value: s.version, tone: "ok" },
  ];
}

/** Lo que pide atención en un equipo enlazado, lo más grave primero. Vacío: todo en orden. */
export function rowAlerts(row: BoardRow): { tone: Tone; text: string }[] {
  if (row.state !== "ok" || !row.status) return [{ tone: row.state === "unlinked" || row.state === "error" ? "warn" : "mute", text: STATE_LABEL[row.state] ?? "no responde" }];
  const s = row.status;
  const out: { tone: Tone; text: string }[] = [];
  if (s.help) out.push({ tone: "warn", text: `pide ayuda · ${agoText(s.help.when)}` });
  for (const f of statusFacts(s)) {
    if (f.tone !== "bad" && f.tone !== "warn") continue;
    if (f.id === "free") out.push({ tone: f.tone, text: f.tone === "bad" ? "disco casi lleno" : "poco espacio" });
    else if (f.id === "av") out.push({ tone: "bad", text: "antivirus sin proteger" });
    else if (f.id === "uptime") out.push({ tone: "warn", text: s.rebootPending ? "reinicio pendiente" : "mucho sin reiniciar" });
    else if (f.id === "mem") out.push({ tone: "warn", text: "memoria casi llena" });
  }
  return out.sort((a, b) => Number(b.tone === "bad") - Number(a.tone === "bad"));
}

/** Por qué no responde, en dos palabras (la frase entera viene con la fila). */
export const STATE_LABEL: Record<string, string> = {
  off: "apagado o fuera de la red",
  moved: "no aparece en la red",
  blocked: "su cortafuegos no deja pasar",
  closed: "AdminOps no atiende allí",
  unlinked: "ya no reconoce el enlace",
  error: "contestó con un error",
};

/** Orden del tablero: primero lo que pide atención, luego lo que va bien, al final lo que no responde. */
export function boardOrder(rows: BoardRow[]): BoardRow[] {
  const rank = (r: BoardRow) => {
    const a = rowAlerts(r);
    if (r.state !== "ok") return r.state === "unlinked" || r.state === "error" ? 2 : 4;
    return a.some((x) => x.tone === "bad") ? 0 : a.length ? 1 : 3;
  };
  return [...rows].sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name, "es"));
}

/** Quién atiende el enlace en el otro equipo, dicho en claro. */
export function hostText(s: Pick<RemoteStatus, "host" | "elevated">): string {
  if (s.host === "service") return "lo atiende el equipo, siempre y con permisos completos";
  const who = s.host === "bar" ? "la barra de uso rápido" : "AdminOps";
  return s.elevated ? `lo atiende ${who}, como administrador` : `lo atiende ${who}, sin administrador: lo que lo necesite te lo dirá`;
}

/** Texto de una revisión, para pegarlo en un informe. */
export function reviewText(name: string, r: RemoteReview): string {
  const tag = { bad: "PROBLEMA", warn: "AVISO", info: "NOTA" } as const;
  const lines = r.findings.map((f) => `- [${tag[f.severity]}] ${f.area}: ${f.title}${f.detail ? `. ${f.detail}` : ""}`);
  return [`Revisión de ${name} (${new Date(r.timestamp * 1000).toLocaleString("es")})`, r.security != null ? `Seguridad: ${r.security}/100` : "", ...(lines.length ? lines : ["Sin nada que atender."])].filter(Boolean).join("\n");
}

/** Titular de una revisión: «2 problemas y 1 aviso por atender». */
export function reviewHeadline(r: RemoteReview): { text: string; tone: Tone } {
  const bad = r.findings.filter((f) => f.severity === "bad").length;
  const warn = r.findings.filter((f) => f.severity === "warn").length;
  if (!bad && !warn) return { text: "Sin nada que atender", tone: "ok" };
  const parts = [bad ? `${bad} ${bad === 1 ? "problema" : "problemas"}` : "", warn ? `${warn} ${warn === 1 ? "aviso" : "avisos"}` : ""].filter(Boolean);
  return { text: `${parts.join(" y ")} por atender`, tone: bad ? "bad" : "warn" };
}
