import { describe, expect, it } from "vitest";
import { APP_ABOUT } from "./appAbout";
import icons from "../assets/app-icons.json";
import sizes from "../assets/app-sizes.json";
import toml from "../../src-tauri/tools/apps.toml?raw";

const ids = [...toml.matchAll(/\[\[app\]\]\s*\r?\nid = "([^"]+)"/g)].map((m) => m[1]);

describe("lo que acompaña a cada programa del catálogo", () => {
  it("todos tienen su línea de «para qué sirve», y no sobra ninguna", () => {
    expect(ids.filter((id) => !APP_ABOUT[id])).toEqual([]);
    expect(Object.keys(APP_ABOUT).filter((id) => !ids.includes(id))).toEqual([]);
  });

  it("las líneas son cortas y sin punto final: caben en la tarjeta", () => {
    const bad = Object.entries(APP_ABOUT).filter(([, text]) => text.length > 46 || text.endsWith("."));
    expect(bad).toEqual([]);
  });

  it("los iconos y los tamaños son de programas que existen (si no, hay que regenerarlos: node scripts/app-icons.mjs)", () => {
    const known = new Set(ids.map((id) => id.toLowerCase()));
    expect(Object.keys(icons).filter((id) => !known.has(id))).toEqual([]);
    expect(Object.keys(sizes).filter((id) => !known.has(id))).toEqual([]);
  });

  it("casi todo el catálogo tiene icono propio; el resto sale con su inicial", () => {
    expect(Object.keys(icons).length).toBeGreaterThanOrEqual(ids.length - 12);
  });
});
