import { describe, expect, it } from "vitest";
import { modeFor } from "./prefs";

describe("el modo de la interfaz va con los permisos", () => {
  it("sin administrador es la de usuario, diga lo que diga lo guardado", () => {
    expect(modeFor("admin", false)).toBe("user");
    expect(modeFor("user", false)).toBe("user");
  });

  it("con administrador es la de técnico", () => {
    expect(modeFor("user", true)).toBe("admin");
    expect(modeFor("admin", true)).toBe("admin");
  });

  it("mientras no se sabe, vale lo último guardado (y de fábrica, la de técnico)", () => {
    expect(modeFor("user", null)).toBe("user");
    expect(modeFor("admin", null)).toBe("admin");
    expect(modeFor(undefined, null)).toBe("admin");
    expect(modeFor("otra-cosa", null)).toBe("admin");
  });

  it("la prueba del .exe recorre la de técnico sin administrador", () => {
    expect(modeFor("user", false, true)).toBe("admin");
  });
});
