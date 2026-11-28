// Avisos de notas que se repiten: las opciones del editor y el texto de la tarjeta.
import { describe, expect, it } from "vitest";
import { fmtReminder, repeatOptions } from "./notebook";

// Lunes 10 de noviembre de 2025, 9:00 (hora local).
const MONDAY = new Date(2025, 10, 10, 9, 0, 0).getTime();
const NOW = new Date(2025, 10, 10, 8, 0, 0);

describe("repetir un aviso", () => {
  it("ofrece una vez, cada día, cada <día de la semana del aviso> y cada mes", () => {
    const o = repeatOptions(MONDAY);
    expect(o.map((x) => x.value)).toEqual([null, "daily", "weekly", "monthly"]);
    expect(o.map((x) => x.label)).toEqual(["Una vez", "Cada día", "Cada lunes", "Cada mes"]);
    expect(repeatOptions(MONDAY + 2 * 86_400_000)[2].label).toBe("Cada miércoles");
  });

  it("la tarjeta dice «cada lunes 9:00»", () => {
    expect(fmtReminder(MONDAY, "weekly", NOW)).toBe("cada lunes 9:00");
    expect(fmtReminder(MONDAY, "daily", NOW)).toBe("cada día 9:00");
    expect(fmtReminder(MONDAY, "monthly", NOW)).toBe("el día 10 de cada mes 9:00");
  });

  it("sin repetición se queda como siempre", () => {
    expect(fmtReminder(MONDAY, null, NOW)).toBe("hoy 09:00");
    expect(fmtReminder(MONDAY, undefined, NOW)).toBe("hoy 09:00");
  });
});
