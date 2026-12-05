import { describe, expect, it } from "vitest";
import type { JournalEntry } from "./api";
import { planUndo, sinceTime, todayStart } from "./undoSince";

const e = (id: number, timestamp: number, over: Partial<JournalEntry> = {}): JournalEntry => ({ id, timestamp, op: "apply", tweakId: `t${id}`, title: `Cambio ${id}`, ok: true, message: null, reverted: false, undoable: true, ...over });

describe("deshacer lo de hoy", () => {
  it("lo de hoy, del más reciente al más antiguo, y aparte lo que no tiene vuelta atrás", () => {
    const list = [
      e(1, 100), // ayer
      e(2, 1000),
      e(3, 1200, { op: "run", undoable: false, title: "Desinstalar WildTangent Games" }),
      e(4, 1100),
      e(5, 1300, { reverted: true }),
      e(6, 1400, { ok: false }),
      e(7, 1500, { op: "revert" }),
      e(8, 1600, { op: "restorePoint", undoable: false }),
      e(9, 1100), // misma hora que 4: el de id mayor va antes
    ];
    const p = planUndo(list, 900);
    expect(p.undo.map((x) => x.id)).toEqual([9, 4, 2]);
    expect(p.cannot.map((x) => x.id)).toEqual([3]);
  });

  it("nada que deshacer", () => {
    expect(planUndo([], 0)).toEqual({ undo: [], cannot: [] });
  });

  it("la hora de inicio: hoy a medianoche o una hora de hoy que ya pasó", () => {
    const now = new Date(2026, 11, 5, 10, 30);
    expect(todayStart(now)).toBe(new Date(2026, 11, 5).getTime() / 1000);
    expect(sinceTime("9:05", now)).toBe(new Date(2026, 11, 5, 9, 5).getTime() / 1000);
    expect(sinceTime("11:00", now)).toBeNull();
    expect(sinceTime("25:00", now)).toBeNull();
    expect(sinceTime("nueve", now)).toBeNull();
  });
});
