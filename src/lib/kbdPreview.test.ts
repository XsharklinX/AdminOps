import { describe, expect, it } from "vitest";
import { KBD_PREVIEW, kbdPreview } from "./kbdPreview";

describe("vista previa del teclado", () => {
  it("el español de referencia y lo desconocido no llevan fila", () => {
    expect(kbdPreview("0000040A")).toBeNull();
    expect(kbdPreview("DEADBEEF")).toBeNull();
    expect(kbdPreview(null)).toBeNull();
  });

  it("no distingue mayúsculas en el KLID", () => {
    expect(kbdPreview("0000080a")).toEqual(KBD_PREVIEW["0000080A"]);
  });

  it("hay entre 8 y 10 teclados y cada uno enseña al menos la @", () => {
    const all = Object.entries(KBD_PREVIEW);
    expect(all.length).toBeGreaterThanOrEqual(8);
    expect(all.length).toBeLessThanOrEqual(10);
    for (const [klid, hints] of all) {
      expect(klid).toMatch(/^[0-9A-F]{8}$/);
      expect(hints.some((h) => h.ch === "@")).toBe(true);
      for (const h of hints) expect(h.how.length).toBeGreaterThan(0);
    }
  });
});
