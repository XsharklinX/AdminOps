// «Equipos de la red»: de todo lo que encuentra el escaneo, los ordenadores; recordados por su tarjeta de red
// (aunque el router les cambie la dirección o estén apagados) y con el mejor camino para conectarse a cada uno.
import type { LanDevice } from "./api";

/** Un equipo recordado de una red. Se guarda por su tarjeta de red (MAC). */
export interface KnownPc {
  mac: string;
  ip: string;
  name: string;
  alias: string;
  os: string;
  maker: string;
  laptop: boolean;
  /** Milisegundos epoch de la última vez que respondió. */
  lastSeen: number;
}

export interface NetPc extends KnownPc {
  online: boolean;
  thisPc: boolean;
  ports: number[];
  ms: number | null;
}

/** Cuánto se recuerda un equipo que ya no aparece. */
export const FORGET_AFTER_MS = 90 * 24 * 3600 * 1000;

/** ¿Es un ordenador? (lo demás, impresoras, móviles, teles…, se queda en Red › Dispositivos). */
export const isComputer = (d: Pick<LanDevice, "kind" | "thisPc">) => d.thisPc || d.kind === "pc" || d.kind === "laptop";

const maker = (d: LanDevice) => [d.manufacturer || d.vendor, d.model].map((x) => x.trim()).filter(Boolean).join(" ");

/** El nombre de red, sin el sufijo del dominio o del router («PC-CAJA-02.lan» → «PC-CAJA-02»). */
export const shortName = (name: string) => (/^[\d.]+$/.test(name) || name.includes(":") ? name : name.split(".")[0]);

/**
 * Junta lo recordado con lo que acaba de encontrar el escaneo. Los que responden van primero (este equipo, el primero);
 * los que no, quedan como apagados hasta que pasan `FORGET_AFTER_MS` sin verse. Sin MAC no se puede recordar: se enseña
 * solo mientras responde.
 */
export function mergePcs(known: KnownPc[], found: LanDevice[], now: number): NetPc[] {
  const live = new Map<string, NetPc>();
  for (const d of found.filter(isComputer)) {
    const key = d.mac || `ip-${d.ip}`;
    const before = known.find((k) => k.mac && k.mac === d.mac);
    live.set(key, {
      mac: d.mac,
      ip: d.ip,
      name: shortName(d.name || d.netbios || before?.name || ""),
      alias: d.alias || before?.alias || "",
      os: d.os || before?.os || "",
      maker: maker(d) || before?.maker || "",
      laptop: d.kind === "laptop",
      lastSeen: now,
      online: true,
      thisPc: d.thisPc,
      ports: d.ports,
      ms: d.ms,
    });
  }
  const off: NetPc[] = known
    .filter((k) => k.mac && !live.has(k.mac) && now - k.lastSeen < FORGET_AFTER_MS)
    .map((k) => ({ ...k, online: false, thisPc: false, ports: [], ms: null }));
  const title = (p: NetPc) => pcTitle(p).toLowerCase();
  return [...[...live.values()].sort((a, b) => Number(b.thisPc) - Number(a.thisPc) || title(a).localeCompare(title(b), "es")), ...off.sort((a, b) => b.lastSeen - a.lastSeen)];
}

/** Lo que se guarda de una lista: solo los que tienen tarjeta de red. */
export const toKnown = (pcs: NetPc[]): KnownPc[] => pcs.filter((p) => p.mac).map(({ mac, ip, name, alias, os, maker: m, laptop, lastSeen }) => ({ mac, ip, name, alias, os, maker: m, laptop, lastSeen }));

/** Cómo se le llama en pantalla: el apodo, su nombre de red o, a falta de los dos, su dirección. */
export const pcTitle = (p: Pick<NetPc, "alias" | "name" | "ip">) => p.alias.trim() || p.name || p.ip;

/** A qué se le habla para administrarlo: su nombre (Windows lo prefiere para identificarse) o su dirección. */
export const pcHost = (p: Pick<NetPc, "name" | "ip">) => p.name || p.ip;

/** La tarjeta de red a medias: sirve para reconocerla sin enseñarla entera. */
export function maskMac(mac: string): string {
  const parts = mac.split(/[:-]/).filter(Boolean);
  return parts.length === 6 ? `${parts.slice(0, 3).join(":").toUpperCase()}:··:··:··` : mac;
}

/** «hoy», «1 día», «41 días»: los días que lleva encendido sin reiniciar (Windows los da con decimales). */
export function daysText(days: number): string {
  const d = Math.floor(days);
  return d <= 0 ? "hoy" : d === 1 ? "1 día" : `${d} días`;
}

/** «Windows 11 Pro», sin el «Microsoft» de delante. */
export const osText = (os: string) => os.replace(/^Microsoft\s+/i, "").trim();

export function seenText(lastSeen: number, now: number, online: boolean): string {
  if (online) return "ahora";
  const days = Math.floor((now - lastSeen) / 86_400_000);
  if (days <= 0) return "hoy";
  if (days === 1) return "ayer";
  return `hace ${days} días`;
}

export interface ConnectWay {
  id: string;
  label: string;
  note: string;
  recommended: boolean;
  /** No se puede usar ahora, y por qué lo dice `note`. */
  off: boolean;
}

/**
 * Los caminos para conectarse a un equipo, el mejor primero. Escritorio remoto si allí está encendido (puerto 3389);
 * después los programas de asistencia que este equipo tiene instalados y, siempre, la Asistencia remota de Windows.
 */
export function connectWays(pc: Pick<NetPc, "ports" | "online" | "thisPc">, tools: { id: string; name: string; installed: boolean }[]): ConnectWay[] {
  const rdp = pc.ports.includes(3389);
  const ways: ConnectWay[] = [
    { id: "rdp", label: "Escritorio remoto", note: rdp ? "Encendido en ese equipo" : "Apagado en ese equipo: actívalo allí con «Dejar este equipo listo»", recommended: rdp, off: !rdp },
    ...tools.filter((t) => t.installed).map((t) => ({ id: t.id, label: t.name, note: "Instalado aquí: se abre para escribir el número del otro equipo", recommended: false, off: false })),
    { id: "msra", label: "Asistencia remota de Windows", note: "La persona acepta en su pantalla", recommended: false, off: false },
  ];
  // Sin Escritorio remoto, el primer camino que sí se puede usar es el recomendado.
  if (!rdp) {
    const first = ways.find((w) => !w.off);
    if (first) first.recommended = true;
  }
  return [...ways.filter((w) => !w.off), ...ways.filter((w) => w.off)];
}

/** «3 impresoras, 5 móviles y 2 más»: lo que encontró el escaneo y no son ordenadores. */
export function othersText(found: Pick<LanDevice, "kind" | "thisPc">[]): string {
  const rest = found.filter((d) => !isComputer(d));
  if (!rest.length) return "";
  const n = (kind: string) => rest.filter((d) => d.kind === kind).length;
  const parts: string[] = [];
  const add = (count: number, one: string, many: string) => {
    if (count) parts.push(count === 1 ? `1 ${one}` : `${count} ${many}`);
  };
  add(n("printer"), "impresora", "impresoras");
  add(n("phone") + n("tablet"), "móvil o tableta", "móviles y tabletas");
  add(n("router") + n("network"), "equipo de red", "equipos de red");
  const named = n("printer") + n("phone") + n("tablet") + n("router") + n("network");
  add(rest.length - named, parts.length ? "más" : "dispositivo", parts.length ? "más" : "dispositivos");
  return parts.length > 1 ? `${parts.slice(0, -1).join(", ")} y ${parts[parts.length - 1]}` : parts[0];
}
