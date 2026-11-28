import { describe, expect, it } from "vitest";
import { queueOrder, summarizeBatch, summaryText } from "./uninstallQueue";

describe("cola de desinstalación", () => {
  it("los silenciosos van primero y se respeta el orden elegido", () => {
    const list = [
      { id: "a", silent: false },
      { id: "b", silent: true },
      { id: "c", silent: false },
      { id: "d", silent: true },
    ];
    expect(queueOrder(list).map((p) => p.id)).toEqual(["b", "d", "a", "c"]);
  });

  it("el resumen cuenta hechos, fallos, sin hacer y los que piden reiniciar", () => {
    const s = summarizeBatch(
      {
        a: { st: "ok", msg: "", reboot: true },
        b: { st: "ok", msg: "" },
        c: { st: "error", msg: "código 1603" },
        d: { st: "skipped", msg: "" },
        e: { st: "running", msg: "" },
      },
      ["a", "b", "c", "d", "e", "f"],
    );
    expect(s).toEqual({ ok: 2, failed: 1, skipped: 1, reboot: 1 });
    expect(summaryText(s)).toBe("Hecho: 2 · Falló: 1 · Sin hacer: 1 · Pide reiniciar el equipo: 1");
  });

  it("sin fallos ni reinicios solo dice lo hecho", () => {
    expect(summaryText({ ok: 3, failed: 0, skipped: 0, reboot: 0 })).toBe("Hecho: 3");
    expect(summaryText({ ok: 0, failed: 0, skipped: 0, reboot: 2 })).toBe("Hecho: 0 · Piden reiniciar el equipo: 2");
  });
});
