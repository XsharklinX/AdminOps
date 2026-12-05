import { describe, expect, it } from "vitest";
import { mapPartOf, mergeFreeable, type FreeRow } from "./spaceFill";

const cand = (key: string, size: number, tweak: string | null = null): FreeRow => ({ key, name: key, detail: "", size, tweak, count: 0, partial: false, measured: true });
const fr = (key: string, size: number, safe = true) => ({ key, name: key, detail: "", size, safe });

describe("Espacio: una sola lista de lo que se puede liberar", () => {
  it("cada cosa sale una vez: Descargas, la papelera y Windows.old vienen de los candidatos", () => {
    const rows = mergeFreeable(
      [cand("old-downloads", 37e9), cand("windows-old", 21e9, "cleanup.windows-old"), cand("recycle-bin", 1.2e9, "cleanup.recycle-bin")],
      [fr("windows-old", 20.6e9, false), fr("downloads", 38e9, false), fr("recycle-bin", 1.1e9, false), fr("windows-temp", 2e9), fr("hibernation", 8e9, false)],
    );
    expect(rows.map((r) => r.key)).toEqual(["old-downloads", "windows-old", "hibernation", "windows-temp", "recycle-bin"]);
    // La cifra de Windows.old es la de su fila, no la de la otra lista.
    expect(rows.find((r) => r.key === "windows-old")?.size).toBe(21e9);
    expect(rows.find((r) => r.key === "windows-temp")?.tweak).toBe("cleanup.windows-temp");
    expect(rows.find((r) => r.key === "hibernation")?.tweak).toBeNull();
  });

  it("lo vacío no sale y cada fila sabe su parte del mapa", () => {
    expect(mergeFreeable([], [fr("user-temp", 0)])).toEqual([]);
    expect(mapPartOf("old-installers")).toBe("Descargas");
    expect(mapPartOf("windows-temp")).toBe("Windows");
    expect(mapPartOf("otra")).toBeNull();
  });
});
