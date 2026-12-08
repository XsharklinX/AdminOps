import { describe, expect, it } from "vitest";
import { arrange, DEFAULT_ORDER, dropOn, isOff, PANEL_BLOCKS, shift, spanOf, toggleOff } from "./panelLayout";
import { slowdown } from "./slowdown";
import { resultPage, took, withFinished } from "./activity";

describe("Panel a medida", () => {
  it("sin nada guardado sale el orden de fábrica", () => {
    expect(arrange([])).toEqual(DEFAULT_ORDER);
  });

  it("respeta el orden guardado, quita lo que no existe y cuela lo nuevo en su sitio", () => {
    // Guardado antes de que existiera «slow», y con una tarjeta que ya no está.
    const saved = ["quick", "plan", "ya-no-existe", "live", "today", "notes", "machine", "disks", "recent", "quick"];
    const order = arrange(saved);
    expect(order[0]).toBe("quick");
    // Lo guardado mantiene su orden relativo.
    expect(order.filter((b) => saved.includes(b))).toEqual(["quick", "plan", "live", "today", "notes", "machine", "disks", "recent"]);
    expect(new Set(order)).toEqual(new Set(DEFAULT_ORDER));
    expect(order).toHaveLength(DEFAULT_ORDER.length);
    // «slow» va de fábrica detrás de «quick».
    expect(order.indexOf("slow")).toBe(order.indexOf("quick") + 1);
  });

  it("cada tarjeta tiene su ancho, y uno raro vuelve al de fábrica", () => {
    expect(spanOf("plan", {})).toBe(PANEL_BLOCKS.plan.span);
    expect(spanOf("plan", { plan: 3 })).toBe(3);
    expect(spanOf("plan", { plan: 5 })).toBe(PANEL_BLOCKS.plan.span);
    expect(spanOf("quick", { plan: 6 })).toBe(PANEL_BLOCKS.quick.span);
  });

  it("mueve y suelta tarjetas", () => {
    const o = arrange([]);
    expect(shift(o, "today", -1)).toBe(o);
    expect(shift(o, "office", -1).slice(0, 2)).toEqual(["office", "today"]);
    expect(dropOn(o, "recent", "today")[0]).toBe("recent");
    const down = dropOn(o, "today", "live");
    expect(down.indexOf("today")).toBe(down.indexOf("live") + 1);
    expect(dropOn(o, "today", "today")).toBe(o);
  });

  it("una tarjeta apagada de fábrica no sale hasta que se enciende, y el ojo guarda cada una donde toca", () => {
    const none = { hidden: [] as string[] };
    expect(isOff("slow", none)).toBe(true);
    expect(isOff("live", none)).toBe(false);
    // Encender «slow» no toca las ocultas; apagarla otra vez la quita de las encendidas.
    const on = toggleOff("slow", none);
    expect(on).toEqual({ hidden: [], shown: ["slow"] });
    expect(isOff("slow", on)).toBe(false);
    expect(toggleOff("slow", on)).toEqual({ hidden: [], shown: [] });
    // Una normal va a las ocultas y vuelve.
    const hid = toggleOff("live", on);
    expect(hid).toEqual({ hidden: ["live"], shown: ["slow"] });
    expect(isOff("live", hid)).toBe(true);
    expect(toggleOff("live", hid)).toEqual({ hidden: [], shown: ["slow"] });
    // Estar en «ocultas» de una versión anterior no enciende una apagada de fábrica.
    expect(isOff("slow", { hidden: ["slow"] })).toBe(true);
  });
});

describe("qué frena el equipo", () => {
  const GB = 1024 ** 3;
  const base = { memoryTotal: 16 * GB, memoryUsed: 8 * GB, cpuTotal: 20 };
  const p = (name: string, cpu: number, gb = 0.2) => ({ pid: name.length, name, cpu, memory: gb * GB });

  it("holgado: lo dice, y no señala procesos ligeros", () => {
    const s = slowdown({ ...base, topProcesses: [p("chrome.exe", 3), p("notepad.exe", 1)] });
    expect(s.level).toBe("ok");
    expect(s.hogs).toEqual([]);
    expect(s.headline).toContain("Nada");
  });

  it("procesador alto: dice cuánto y quién, y solo ofrece cerrar lo que es del usuario", () => {
    const s = slowdown({ ...base, cpuTotal: 91, topProcesses: [p("chrome.exe", 48, 2.9), p("MsMpEng.exe", 27), p("notepad.exe", 1)] });
    expect(s.level).toBe("warn");
    expect(s.headline).toBe("Procesador al 91 %");
    expect(s.hogs.map((h) => [h.name, h.closable])).toEqual([
      ["chrome.exe", true],
      ["MsMpEng.exe", false],
    ]);
    expect(s.hogs[1].about).toContain("antivirus");
  });

  it("memoria casi llena es grave, y cuenta quien la ocupa aunque no use procesador", () => {
    const s = slowdown({ ...base, memoryUsed: 15.5 * GB, topProcesses: [p("Teams.exe", 1, 3)] });
    expect(s.level).toBe("bad");
    expect(s.headline).toBe("Memoria al 97 %");
    expect(s.hogs).toHaveLength(1);
  });
});

describe("actividad de la campana", () => {
  it("apunta lo que duró algo o se canceló, lo último primero", () => {
    let list = withFinished([], { task: "diagnostics", name: "Diagnóstico", seconds: 134, cancelled: false, at: 1 });
    list = withFinished(list, { task: "lan-scan", name: "Buscar en la red", seconds: 1, cancelled: false, at: 2 });
    expect(list).toHaveLength(1);
    list = withFinished(list, { task: "update", name: "Actualizar", seconds: 1, cancelled: true, at: 3 });
    expect(list.map((a) => a.task)).toEqual(["update", "diagnostics"]);
    expect(list[0].seen).toBe(false);
  });

  it("sabe dónde ver el resultado y decir cuánto tardó", () => {
    expect(resultPage("diagnostics")).toEqual({ page: "machine", section: "diagnostics" });
    expect(resultPage("disk-speed:E")).toEqual({ page: "space", section: "health" });
    expect(resultPage("uninstall:7zip")).toEqual({ page: "apps", section: "uninstall" });
    // «update» no es «updater-algo»: las claves exactas no casan por prefijo.
    expect(resultPage("updates-raro")).toBeNull();
    expect(resultPage("vault")).toBeNull();
    expect(took(134)).toBe("2 min 14 s");
    expect(took(48)).toBe("48 s");
  });
});
