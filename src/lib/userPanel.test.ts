import { describe, expect, it } from "vitest";
import { SYMPTOMS } from "./symptoms";
import { compact, machineDataText, needsAdmin, speedLine, USER_FIXES, USER_PANEL_DEFAULT, USER_SYMPTOMS, USER_TOOLS, visibleFixes, visibleTools } from "./userPanel";

describe("el Panel del modo usuario", () => {
  it("de fábrica enseña todas las herramientas y todos los arreglos", () => {
    expect(visibleTools(USER_PANEL_DEFAULT).map((t) => t.id)).toEqual(["rec", "clip", "speed", "note", "help", "teams", "mail"]);
    expect(visibleFixes(USER_PANEL_DEFAULT).map((f) => f.id)).toEqual(["space", "dns", "explorer", "printer"]);
  });

  it("lo que elige el técnico manda, y lo que esta versión no conoce se salta", () => {
    const cfg = { ...USER_PANEL_DEFAULT, tools: ["clip", "inventada", "rec"] as never, fixes: ["printer"] as never };
    expect(visibleTools(cfg).map((t) => t.id)).toEqual(["clip", "rec"]);
    expect(visibleFixes(cfg).map((f) => f.id)).toEqual(["printer"]);
    expect(visibleTools({ ...USER_PANEL_DEFAULT, tools: [] })).toEqual([]);
  });

  it("guardar todo marcado es volver a lo de fábrica", () => {
    const all = USER_TOOLS.map((t) => t.id);
    expect(compact(all, all)).toBeNull();
    expect(compact(all.slice(1), all)).toEqual(all.slice(1));
    expect(compact([], all)).toEqual([]);
  });

  it("los arreglos rápidos dicen lo que le pasa a la persona, sin palabras de técnico en el título", () => {
    for (const f of USER_FIXES) {
      expect(f.title, f.id).not.toMatch(/DNS|cach[eé]|Explorador|spooler|temporales/i);
      expect(f.hint.length, f.id).toBeLessThanOrEqual(64);
    }
    // Todos menos la impresora ejecutan una acción del registro.
    expect(USER_FIXES.filter((f) => !f.action).map((f) => f.id)).toEqual(["printer"]);
  });

  it("los seis problemas comunes existen en Solucionar problemas, con el mismo nombre", () => {
    expect(USER_SYMPTOMS).toHaveLength(6);
    for (const y of USER_SYMPTOMS) {
      if (y.id === "space") continue;
      expect(SYMPTOMS.find((s) => s.id === y.id)?.title, y.id).toBe(y.title);
    }
  });

  it("la velocidad se dice en una línea", () => {
    expect(speedLine({ downloadMbps: 93.6, uploadMbps: 20.94, latencyMs: 11.7 })).toBe("94 Mb de bajada · 21 de subida · 12 ms");
    expect(speedLine({ downloadMbps: 4.26, uploadMbps: 0.8, latencyMs: 80 })).toBe("4,3 Mb de bajada · 0,8 de subida · 80 ms");
  });

  it("los datos del equipo se copian sin las líneas vacías", () => {
    expect(
      machineDataText([
        ["Nombre", "PC-CONTA-03"],
        ["Dirección en la red", ""],
        ["Windows", "11 Pro"],
      ]),
    ).toBe("Nombre: PC-CONTA-03\nWindows: 11 Pro");
  });

  it("reconoce el aviso de «necesita administrador» que manda el programa", () => {
    expect(needsAdmin("Este programa necesita administrador para instalarse: pídeselo a tu técnico.")).toBe(true);
    expect(needsAdmin("No hay conexión a internet.")).toBe(false);
  });
});
