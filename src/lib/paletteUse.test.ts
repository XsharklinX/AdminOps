// «Lo que más usas» y «Lo último» de Ctrl+K: contador, decaimiento, orden, límite y subida con texto.
import { describe, expect, it } from "vitest";
import { boostFor, isPaletteUse, lastUsed, MAX_BOOST, MAX_ENTRIES, recordUse, topUsed, countableKey, weight, type PaletteUse } from "./paletteUse";

const DAY = 24 * 60 * 60 * 1000;
const NOW = new Date(2026, 10, 27, 10, 0, 0).getTime();
const all = () => true;

describe("qué se cuenta", () => {
  it("pantallas, acciones, herramientas, soluciones y guías sí; contactos y notas no", () => {
    for (const k of ["page:updates", "action:diag", "tool:regedit", "solution:adminops:sin-internet", "template:t1", "help:guia"]) expect(countableKey(k), k).toBe(k);
    for (const k of ["contact:123", "note:n1", "smart:pc-rdp", "error:0x80070005", `page:${"x".repeat(90)}`]) expect(countableKey(k), k).toBeNull();
  });
  it("una entrada que no se cuenta no cambia nada", () => {
    const u: PaletteUse = { "page:a": { n: 2, last: NOW } };
    expect(recordUse(u, "contact:1", NOW)).toBe(u);
  });
});

describe("el contador", () => {
  it("suma una por elección y guarda cuándo fue la última", () => {
    let u: PaletteUse = {};
    u = recordUse(u, "page:a", NOW - DAY);
    u = recordUse(u, "page:a", NOW);
    expect(u["page:a"]).toEqual({ n: 2, last: NOW });
  });
  it("no pasa de MAX_ENTRIES y conserva la recién elegida y las de más peso", () => {
    let u: PaletteUse = {};
    for (let i = 0; i < MAX_ENTRIES; i++) u = recordUse(u, `page:p${i}`, NOW - (i + 1) * DAY);
    u = recordUse(u, "page:p0", NOW - 1000);
    expect(Object.keys(u)).toHaveLength(MAX_ENTRIES);
    u = recordUse(u, "page:nueva", NOW);
    expect(Object.keys(u)).toHaveLength(MAX_ENTRIES);
    expect(u["page:nueva"]).toEqual({ n: 1, last: NOW });
    expect(u["page:p0"].n).toBe(2);
    expect(u[`page:p${MAX_ENTRIES - 1}`]).toBeUndefined();
  });
});

describe("lo que más usas", () => {
  it("ordena por usos con menos peso cuanto más antigua es la última", () => {
    const u: PaletteUse = {
      "page:vieja": { n: 20, last: NOW - 120 * DAY },
      "page:fiel": { n: 8, last: NOW - DAY },
      "page:nueva": { n: 3, last: NOW },
    };
    expect(weight(u["page:vieja"], NOW)).toBeCloseTo(20 / 16, 5);
    expect(topUsed(u, NOW, all)).toEqual(["page:fiel", "page:nueva", "page:vieja"]);
  });
  it("máximo 5, solo las permitidas y empate por la más reciente", () => {
    const u: PaletteUse = {};
    for (let i = 0; i < 8; i++) u[`page:p${i}`] = { n: 2, last: NOW - i * 1000 };
    expect(topUsed(u, NOW, all)).toHaveLength(5);
    expect(topUsed(u, NOW, all)[0]).toBe("page:p0");
    expect(topUsed(u, NOW, (k) => k !== "page:p0", 2)).toEqual(["page:p1", "page:p2"]);
    expect(topUsed({}, NOW, all)).toEqual([]);
  });
});

describe("lo último", () => {
  it("las tres últimas, la más reciente primero, saltando las que ya se enseñan", () => {
    const u: PaletteUse = { "page:a": { n: 1, last: NOW - 3000 }, "page:b": { n: 9, last: NOW - 1000 }, "page:c": { n: 1, last: NOW - 2000 }, "page:d": { n: 1, last: NOW - 4000 } };
    expect(lastUsed(u, all)).toEqual(["page:b", "page:c", "page:a"]);
    expect(lastUsed(u, all, 3, new Set(["page:b"]))).toEqual(["page:c", "page:a", "page:d"]);
  });
});

describe("con texto escrito", () => {
  it("sube un poco, nunca un punto entero (no tapa coincidencias mejores)", () => {
    const u: PaletteUse = { "page:a": { n: 1, last: NOW }, "page:b": { n: 5000, last: NOW } };
    expect(boostFor(u, "page:ninguna", NOW)).toBe(0);
    expect(boostFor(u, "page:a", NOW)).toBeGreaterThan(0);
    expect(boostFor(u, "page:b", NOW)).toBeLessThan(MAX_BOOST + 1e-9);
    expect(boostFor(u, "page:b", NOW)).toBeLessThan(1);
    expect(boostFor(u, "page:b", NOW)).toBeGreaterThan(boostFor(u, "page:a", NOW));
  });
});

describe("lo que se lee del archivo", () => {
  it("solo vale un mapa de {n, last}", () => {
    expect(isPaletteUse({})).toBe(true);
    expect(isPaletteUse({ "page:a": { n: 2, last: 5 } })).toBe(true);
    for (const bad of [null, [], "x", { "page:a": 3 }, { "page:a": { n: 0, last: 5 } }, { "page:a": { n: 1 } }]) expect(isPaletteUse(bad)).toBe(false);
  });
});
