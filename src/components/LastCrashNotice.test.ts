import { describe, expect, it } from "vitest";
import { crashDetail, crashMessage } from "./LastCrashNotice";

const at = (y: number, mo: number, d: number, h: number, mi: number) => new Date(y, mo, d, h, mi);
const secs = (d: Date) => Math.floor(d.getTime() / 1000);

describe("cierre de golpe explicado", () => {
  const now = at(2026, 10, 28, 15, 0);
  it("dice la pantalla y la hora", () => {
    const c = { version: "1.5.4", when: secs(at(2026, 10, 28, 10, 12)), page: "Discos", panic: false };
    expect(crashMessage(c, now)).toMatch(/^La última vez AdminOps se cerró de golpe en Discos \(hoy 10:12\)\.$/);
  });
  it("sin pantalla conocida no inventa nada, y ayer se llama ayer", () => {
    const c = { version: "1.5.4", when: secs(at(2026, 10, 27, 23, 5)), page: "  ", panic: false };
    expect(crashMessage(c, now)).toMatch(/^La última vez AdminOps se cerró de golpe \(ayer 23:05\)\.$/);
  });
  it("el detalle copiado no lleva rutas de usuario ni correos", () => {
    const c = { version: "1.5.4", when: secs(at(2026, 10, 28, 10, 12)), page: "Discos", panic: true };
    const t = crashDetail(c, "Fallo interno: panicked at C:\\Users\\ana\\x.rs con ana@empresa.com", now);
    expect(t).toMatch(/^Hora: hoy 10:12\n/);
    expect(t).not.toMatch(/ana/);
  });
});
