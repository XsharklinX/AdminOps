import { useEffect, useSyncExternalStore } from "react";
import { invoke } from "../lib/api";

/**
 * El icono de un programa, por su nombre (y su id de winget si es del catálogo):
 * 1. el icono real, si el programa está instalado en este equipo;
 * 2. el del juego de iconos que va dentro de AdminOps (se ve sin internet);
 * 3. su inicial en un cuadro de color.
 */

/** Juego de iconos del catálogo: una imagen, o [color de marca, trazo de 24×24]. Lo genera `scripts/app-icons.mjs`. */
type Bundled = Record<string, string | [string, string]>;

let bundled: Bundled | null = null;
/** Iconos reales ya pedidos, por nombre. `null`: ese programa no está instalado (o no dio icono). */
const real = new Map<string, string | null>();
const waiting = new Set<string>();
let flushing = false;
let version = 0;
const listeners = new Set<() => void>();

const changed = () => {
  version++;
  listeners.forEach((l) => l());
};
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};
const snapshot = () => version;

let bundledAsked = false;
function loadBundled() {
  if (bundledAsked) return;
  bundledAsked = true;
  import("../assets/app-icons.json")
    .then((m) => {
      bundled = m.default as unknown as Bundled;
      changed();
    })
    .catch(() => {});
}

/** De cuántos en cuántos se piden: la pantalla se va llenando en vez de esperar a los 190. */
const BATCH = 40;

async function flush() {
  if (flushing) return;
  flushing = true;
  // Un respiro para juntar todos los iconos de la pantalla en pocas peticiones.
  await new Promise((r) => setTimeout(r, 30));
  while (waiting.size) {
    const keys = [...waiting].slice(0, BATCH);
    keys.forEach((k) => waiting.delete(k));
    const none = () => ({}) as Record<string, string>;
    // Las apps de Windows se piden por su paquete; el resto, por su nombre.
    const packages = keys
      .filter((k) => k.startsWith(APPX))
      .map((k) => k.slice(APPX.length));
    const names = keys.filter((k) => !k.startsWith(APPX));
    const [byName, byPackage] = await Promise.all([
      names.length
        ? invoke<Record<string, string>>("program_icons", { names }).catch(none)
        : none(),
      packages.length
        ? invoke<Record<string, string>>("appx_icons", { packages }).catch(none)
        : none(),
    ]);
    for (const n of names) real.set(n, byName[n] ?? null);
    for (const p of packages) real.set(APPX + p, byPackage[p] ?? null);
    changed();
  }
  flushing = false;
}

/** Prefijo de la clave de una app de Windows (se busca por paquete, no por nombre). */
const APPX = "appx:";

function ask(key: string) {
  if (!key || key === APPX || real.has(key) || waiting.has(key)) return;
  waiting.add(key);
  void flush();
}

/** Tras instalar o desinstalar: lo que no tenía icono puede tenerlo ya, y al revés. */
export function forgetProgramIcons() {
  real.clear();
  changed();
}

/** Negro o blanco, lo que se lea mejor sobre el color de la marca. */
function inkOn(hex: string): string {
  const n = parseInt(hex, 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  return r * 0.299 + g * 0.587 + b * 0.114 > 160 ? "#10151b" : "#ffffff";
}

/** Un tono fijo por nombre, para que la inicial de cada programa sea siempre del mismo color. */
function hueOf(name: string): number {
  let h = 0;
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) % 360;
  return h;
}

export function AppIcon({
  name,
  id,
  pkg,
  size = 18,
  className = "",
}: {
  name: string;
  /** Id de winget, si es un programa del catálogo. */
  id?: string;
  /** Nombre del paquete, si es una app de Windows (`Microsoft.BingNews`). */
  pkg?: string;
  size?: number;
  className?: string;
}) {
  useSyncExternalStore(subscribe, snapshot);
  const key = pkg ? APPX + pkg : name;
  useEffect(() => {
    if (id) loadBundled();
    ask(key);
  }, [key, id]);
  const box = { width: size, height: size };
  const round = { borderRadius: Math.max(3, Math.round(size * 0.22)) };
  const own = real.get(key);
  if (own)
    return (
      <img
        src={own}
        alt=""
        aria-hidden
        width={size}
        height={size}
        style={box}
        className={`shrink-0 ${className}`}
      />
    );
  const pack = id ? bundled?.[id.toLowerCase()] : undefined;
  if (typeof pack === "string")
    return (
      <img
        src={pack}
        alt=""
        aria-hidden
        width={size}
        height={size}
        style={box}
        className={`shrink-0 ${className}`}
      />
    );
  if (pack) {
    const [hex, path] = pack;
    return (
      <span
        aria-hidden
        style={{ ...box, ...round, background: `#${hex}` }}
        className={`flex shrink-0 items-center justify-center ${className}`}
      >
        <svg
          viewBox="0 0 24 24"
          width={size * 0.64}
          height={size * 0.64}
          fill={inkOn(hex)}
        >
          <path d={path} />
        </svg>
      </span>
    );
  }
  const hue = hueOf(name);
  return (
    <span
      aria-hidden
      style={{
        ...box,
        ...round,
        background: `hsl(${hue} 42% 30%)`,
        color: `hsl(${hue} 70% 88%)`,
        fontSize: Math.max(9, Math.round(size * 0.52)),
      }}
      className={`flex shrink-0 items-center justify-center font-semibold leading-none ${className}`}
    >
      {name.trim().charAt(0).toUpperCase() || "?"}
    </span>
  );
}
