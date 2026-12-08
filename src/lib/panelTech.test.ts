import { describe, expect, it } from "vitest";
import type { JournalEntry, Risk } from "./api";
import type { BoardRow } from "./pcLink";
import { activityRows, culprits, officeRows, programName, TECH_TOOLS, toggleTechTool, visibleTechTools } from "./panelTech";

const GB = 1024 ** 3;
const base = { memoryTotal: 8 * GB, netRxPerSec: 0, netTxPerSec: 0, topProcesses: [] as { pid: number; name: string; cpu: number; memory: number }[] };

describe("quién causa cada medidor", () => {
  it("con todo tranquilo lo dice y no ofrece nada", () => {
    const c = culprits(base, { available: 100 * GB, total: 237 * GB });
    expect(c.cpu).toEqual({ text: "Nada lo carga ahora" });
    expect(c.mem).toEqual({ text: "Ningún programa destaca" });
    expect(c.disk).toEqual({ text: "Espacio de sobra" });
    expect(c.net).toEqual({ text: "Sin tráfico apreciable" });
  });

  it("un programa del usuario se ofrece cerrar; lo de Windows se manda a Procesos", () => {
    const c = culprits(
      { ...base, topProcesses: [{ pid: 7, name: "chrome.exe", cpu: 3, memory: 3.1 * GB }, { pid: 9, name: "MsMpEng.exe", cpu: 42, memory: 0.2 * GB }] },
      null,
    );
    expect(c.mem.text).toBe("chrome · 3.1 GB");
    expect(c.mem.close).toEqual({ pid: 7, name: "chrome.exe" });
    expect(c.cpu.text).toBe("MsMpEng · 42 %");
    expect(c.cpu.close).toBeUndefined();
    expect(c.cpu.go).toEqual({ page: "processes", label: "Ver" });
    expect(c.disk).toBeNull();
  });

  it("poco espacio lleva a liberar, y el tráfico a la red", () => {
    const c = culprits({ ...base, netRxPerSec: 400 * 1024, netTxPerSec: 200 * 1024 }, { available: 6 * GB, total: 237 * GB });
    expect(c.disk).toEqual({ text: "Queda poco espacio", go: { page: "space", label: "Liberar" } });
    expect(c.net.go?.page).toBe("network");
  });

  it("el nombre sale sin .exe", () => {
    expect(programName("Teams.EXE")).toBe("Teams");
    expect(programName("System")).toBe("System");
  });
});

describe("las herramientas del Panel", () => {
  it("sin elegir salen todas, y lo desconocido se salta", () => {
    expect(visibleTechTools(null)).toEqual([...TECH_TOOLS]);
    expect(visibleTechTools(["clip", "ya-no-existe", "clip", "temp"])).toEqual(["clip", "temp"]);
    expect(visibleTechTools([])).toEqual([]);
  });

  it("marcar y desmarcar guarda en el orden de fábrica, y con todas vuelve a «de fábrica»", () => {
    const without = toggleTechTool(null, "dns")!;
    expect(without).not.toContain("dns");
    expect(without).toHaveLength(TECH_TOOLS.length - 1);
    expect(toggleTechTool(without, "dns")).toBeNull();
    expect(toggleTechTool(["sfc"], "temp")).toEqual(["temp", "sfc"]);
  });
});

const entry = (p: Partial<JournalEntry>): JournalEntry => ({ id: 1, timestamp: 1, op: "run", tweakId: "cleanup.user-temp", title: "Limpiar temporales", ok: true, message: "Liberados 4,2 GB", reverted: false, undoable: false, ...p });
const CATALOG: Record<string, { closes: string | null; reboot: boolean; risk: Risk }> = {
  "cleanup.user-temp": { closes: null, reboot: false, risk: "low" },
  "repair.explorer": { closes: "El Explorador", reboot: false, risk: "low" },
  "perf.x": { closes: null, reboot: false, risk: "low" },
  "cleanup.recycle-bin": { closes: null, reboot: false, risk: "medium" },
};

describe("la actividad reciente", () => {
  it("lo ejecutado se puede repetir (solo la más reciente) y dice lo que consiguió", () => {
    const rows = activityRows([entry({ id: 2 }), entry({ id: 1 })], CATALOG);
    expect(rows[0]).toMatchObject({ result: "Liberados 4,2 GB", canRepeat: true, canUndo: false });
    expect(rows[1].canRepeat).toBe(false);
  });

  it("lo que cierra programas, lo que falló y lo que no es del catálogo no se repite", () => {
    expect(activityRows([entry({ tweakId: "repair.explorer" })], CATALOG)[0].canRepeat).toBe(false);
    expect(activityRows([entry({ ok: false })], CATALOG)[0].canRepeat).toBe(false);
    expect(activityRows([entry({ tweakId: null })], CATALOG)[0].canRepeat).toBe(false);
    expect(activityRows([entry({ tweakId: "otro" })], CATALOG)[0].canRepeat).toBe(false);
  });

  it("lo que su pantalla pide confirmar (riesgo medio o alto) no se repite con un clic", () => {
    expect(activityRows([entry({ tweakId: "cleanup.recycle-bin" })], CATALOG)[0].canRepeat).toBe(false);
  });

  it("un cambio aplicado se puede deshacer una vez", () => {
    const applied = entry({ op: "apply", tweakId: "perf.x", undoable: true, message: null });
    expect(activityRows([applied], CATALOG)[0]).toMatchObject({ canUndo: true, canRepeat: false, result: null });
    expect(activityRows([{ ...applied, reverted: true }], CATALOG)[0].canUndo).toBe(false);
    expect(activityRows([{ ...applied, ok: false }], CATALOG)[0].canUndo).toBe(false);
  });
});

const status = (p: object) => ({ version: "1.6.2", elevated: true, freeBytes: 100 * GB, totalBytes: 237 * GB, memUsed: 40, uptimeSecs: 3600, antivirus: { state: "ok", text: "" }, help: null, ...p });
const row = (p: Partial<BoardRow>): BoardRow => ({ id: "a", name: "PC-A", ip: "10.0.0.2", state: "ok", why: "", status: null, seen: 0, canWake: false, watched: false, checked: 0, last: null, ...p });

describe("los equipos de la oficina", () => {
  it("lo que no responde pide atención y se puede encender si se sabe cómo", () => {
    const r = officeRows([row({ state: "off", canWake: true }), row({ id: "b", name: "PC-B", state: "closed" })]);
    expect(r.fine).toBe(0);
    expect(r.attention.map((a) => [a.row.name, a.wake, a.text])).toEqual([
      ["PC-A", true, "apagado o fuera de la red"],
      ["PC-B", false, "AdminOps no atiende allí"],
    ]);
  });

  it("quien pide ayuda sale con lo que escribió", () => {
    const r = officeRows([row({ status: status({ help: { id: "h", when: Date.now(), user: "", text: "No imprime" } }) as never })]);
    expect(r.attention).toHaveLength(1);
    expect(r.attention[0].help).toBe("No imprime");
    expect(r.attention[0].text).toContain("pide ayuda");
  });

  it("los que van bien solo se cuentan, y lo grave va primero", () => {
    const r = officeRows([
      row({ id: "ok", name: "PC-BIEN", status: status({}) as never }),
      row({ id: "full", name: "PC-LLENO", status: status({ freeBytes: 2 * GB }) as never }),
      row({ id: "off", name: "PC-APAGADO", state: "off" }),
    ]);
    expect(r.fine).toBe(1);
    expect(r.attention.map((a) => [a.row.name, a.tone])).toEqual([
      ["PC-LLENO", "bad"],
      ["PC-APAGADO", "mute"],
    ]);
  });
});
