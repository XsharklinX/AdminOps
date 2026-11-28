import { describe, expect, it } from "vitest";
import { batchText, etaSeconds, etaText, sumBatch } from "./planRun";

describe("tiempos de los arreglos", () => {
  it("entiende los textos del catálogo", () => {
    expect(etaSeconds("al momento")).toBe(1);
    expect(etaSeconds("unos 30 s")).toBe(30);
    expect(etaSeconds("unos 2 min")).toBe(120);
    expect(etaSeconds("5–20 min")).toBe(750);
    expect(etaSeconds("1-5 min")).toBe(180);
    expect(etaSeconds("unos minutos")).toBe(180);
    expect(etaSeconds("")).toBe(30);
    expect(etaSeconds("cuando toque")).toBe(30);
  });

  it("lo dice en voz humana", () => {
    expect(etaText(3)).toBe("al momento");
    expect(etaText(42)).toBe("unos 40 s");
    expect(etaText(170)).toBe("unos 3 min");
    expect(etaText(7200)).toBe("más de una hora");
  });
});

describe("suma de varios arreglos", () => {
  const info = {
    a: { eta: "unos 30 s", closes: "cierra las carpetas abiertas", reboot: false },
    b: { eta: "unos 2 min", closes: "cierra las carpetas abiertas", reboot: false },
    c: { eta: "al momento", closes: null, reboot: true },
  };

  it("suma el tiempo, junta lo que cierran sin repetir y avisa del reinicio", () => {
    const b = sumBatch(["a", "b", "c"], info);
    expect(b.seconds).toBe(151);
    expect(b.closes).toEqual(["cierra las carpetas abiertas"]);
    expect(b.reboot).toBe(true);
    expect(batchText(b)).toBe("unos 3 min · cierra las carpetas abiertas · reinicia");
  });

  it("un arreglo que el catálogo no conoce cuenta medio minuto", () => {
    expect(sumBatch(["x"], info).seconds).toBe(30);
  });
});
