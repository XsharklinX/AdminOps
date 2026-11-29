import { describe, expect, it } from "vitest";
import type { RocketStatus } from "./api/rocket";
import { changeLine, changeWhen, memLevel, rocketDot, rocketGains, rocketSummary, share, shouldNudge } from "./rocket";

const NOW = new Date(2026, 10, 28, 15, 0, 0);
const status = (over: Partial<RocketStatus>): RocketStatus => ({ mode: "desktop", windowAlive: true, hiddenUntilRestart: false, gaveUp: false, lastChange: null, ...over });

describe("barra de uso rápido en la barra lateral", () => {
  it("la hora se dice como hoy, ayer o con fecha", () => {
    expect(changeWhen("2026-11-28T10:12:00", NOW)).toBe("hoy 10:12");
    expect(changeWhen("2026-11-27T23:05:00", NOW)).toBe("ayer 23:05");
    expect(changeWhen("2026-11-20T09:40:00", NOW)).toBe("20/11 09:40");
    expect(changeWhen("basura", NOW)).toBe("");
  });

  it("dice qué pasó, desde dónde y cuándo", () => {
    expect(changeLine({ at: "2026-11-28T10:12:00", from: "menu", what: "hidden" }, NOW)).toBe("Se ocultó desde su menú hoy 10:12");
    expect(changeLine({ at: "2026-11-28T10:12:00", from: "otro", what: "off" }, NOW)).toBe("Se apagó hoy 10:12");
  });

  it("verde activa, ámbar oculta, rojo si se cierra sola y gris el resto", () => {
    expect(rocketDot(status({}), NOW)).toMatchObject({ tone: "ok", active: true });
    expect(rocketDot(status({ hiddenUntilRestart: true, windowAlive: false }), NOW).tone).toBe("warn");
    expect(rocketDot(status({ gaveUp: true, windowAlive: false }), NOW)).toMatchObject({ tone: "bad", title: "La barra de uso rápido se cierra sola: mira el registro" });
    expect(rocketDot(status({ windowAlive: false }), NOW)).toMatchObject({ tone: "mute", active: false });
    expect(rocketDot(null, NOW).tone).toBe("mute");
  });

  it("apagada: el título dice cuándo y desde dónde", () => {
    const d = rocketDot(status({ mode: "off", windowAlive: false, lastChange: { at: "2026-11-28T10:12:00", from: "menu", what: "off" } }), NOW);
    expect(d).toMatchObject({ tone: "mute", active: false });
    expect(d.title).toContain("Se apagó desde su menú hoy 10:12");
  });
});

const base = { ramFreed: 0, ramUsedBefore: 0, ramUsedAfter: 0, ramTotal: 0, trimmed: 0, standby: false, tempFreed: 0, tempFiles: 0, tempSkipped: 0, dns: true, ms: 2300, apps: [], folders: [] };
const MB = 1024 * 1024;

describe("rocketSummary", () => {
  it("cuenta memoria y temporales", () => {
    const s = rocketSummary({ ...base, ramFreed: 1200 * MB, tempFreed: 340 * MB, tempFiles: 812 });
    expect(s.line).toBe("1.2 GB de memoria liberados y 340.0 MB de temporales borrados");
    expect(s.sub).toBe("Sin cerrar nada · 2 s");
  });

  it("no presume de unos pocos MB de memoria", () => {
    const s = rocketSummary({ ...base, ramFreed: 20 * MB });
    expect(s.line).toBe("El equipo ya estaba ligero");
  });

  it("temporales pequeños se cuentan por número y los abiertos se dicen", () => {
    const s = rocketSummary({ ...base, tempFreed: 2000, tempFiles: 1, tempSkipped: 3, ms: 400 });
    expect(s.line).toBe("1 temporal borrado");
    expect(s.sub).toBe("Sin cerrar nada · 1 s · 3 en uso, se quedan");
  });
});

describe("rocketGains", () => {
  it("memoria libre antes y después, en %", () => {
    const g = rocketGains({ ...base, ramTotal: 1000 * MB, ramUsedBefore: 620 * MB, ramUsedAfter: 480 * MB, tempFreed: 340 * MB });
    expect(g.free).toEqual([38, 52]);
    expect(g.space).toBe("340.0 MB");
  });

  it("sin total de memoria no inventa porcentajes", () => {
    const g = rocketGains(base);
    expect(g.free).toBeNull();
    expect(g.space).toBe("nada que borrar");
  });
});

describe("la burbuja avisa", () => {
  it("colores del anillo", () => {
    expect(memLevel(60)).toBe("ok");
    expect(memLevel(80)).toBe("warn");
    expect(memLevel(92)).toBe("bad");
  });

  it("late tras dos minutos altos", () => {
    expect(shouldNudge(null, 1e9)).toBe(false);
    expect(shouldNudge(0, 119_000)).toBe(false);
    expect(shouldNudge(0, 120_000)).toBe(true);
  });

  it("barras del desglose", () => {
    expect(share(640, 640)).toBe(100);
    expect(share(1, 640)).toBe(4);
    expect(share(5, 0)).toBe(0);
  });
});
