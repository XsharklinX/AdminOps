import { describe, expect, it } from "vitest";
import { checkCombo, comboFromEvent, effectiveKeys, FACTORY_KEYS, withKey } from "./barKeys";

const ev = (code: string, mods: Partial<{ ctrlKey: boolean; altKey: boolean; shiftKey: boolean; metaKey: boolean }> = {}) => ({
  code,
  ctrlKey: false,
  altKey: false,
  shiftKey: false,
  metaKey: false,
  ...mods,
});

describe("atajos de la barra", () => {
  it("lee la combinación por la tecla, no por lo que escribe", () => {
    expect(comboFromEvent(ev("KeyK", { ctrlKey: true, shiftKey: true }))).toEqual({ text: "Ctrl+Mayús+K" });
    expect(comboFromEvent(ev("Digit7", { ctrlKey: true, altKey: true, shiftKey: true }))).toEqual({ text: "Ctrl+Alt+Mayús+7" });
    expect(comboFromEvent(ev("F9", { altKey: true }))).toEqual({ text: "Alt+F9" });
  });

  it("solo modificadores: sigue esperando; teclas que no valen: avisa", () => {
    expect(comboFromEvent(ev("ControlLeft", { ctrlKey: true }))).toBeNull();
    expect(comboFromEvent(ev("ShiftRight", { shiftKey: true }))).toBeNull();
    expect(comboFromEvent(ev("Space", { ctrlKey: true }))).toHaveProperty("error");
    expect(comboFromEvent(ev("Numpad1", { ctrlKey: true }))).toHaveProperty("error");
  });

  it("nunca Ctrl+Alt con letra o número sin Mayús (AltGr)", () => {
    expect(checkCombo("Ctrl+Alt+G")).toContain("AltGr");
    expect(checkCombo("Ctrl+Alt+5")).toContain("AltGr");
    expect(checkCombo("Ctrl+Alt+Mayús+G")).toBeNull();
    expect(checkCombo("Ctrl+Alt+F5")).toBeNull();
  });

  it("una letra suelta con un solo modificador no vale", () => {
    expect(checkCombo("Ctrl+C")).not.toBeNull();
    expect(checkCombo("Mayús+K")).not.toBeNull();
    expect(checkCombo("Ctrl+Mayús+K")).toBeNull();
    expect(checkCombo("Alt+F4")).not.toBeNull();
  });

  it("lo de fábrica no se guarda", () => {
    expect(withKey({}, "bar", "Ctrl+Mayús+K")).toEqual({ bar: "Ctrl+Mayús+K" });
    expect(withKey({ bar: "Ctrl+Mayús+K", "2": "Alt+F2" }, "bar", FACTORY_KEYS.bar)).toEqual({ "2": "Alt+F2" });
    expect(effectiveKeys({ bar: "Ctrl+Mayús+K" }).bar).toBe("Ctrl+Mayús+K");
    expect(effectiveKeys(undefined)["3"]).toBe("Ctrl+Alt+Mayús+3");
  });
});
