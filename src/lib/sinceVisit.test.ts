import { describe, expect, it } from "vitest";
import type { BootEvent, ChangeView } from "./api";
import { changesFrom, readVisits, rollVisit, sinceRows, visitAgo, type Visit } from "./sinceVisit";

const GB = 1024 ** 3;
const at = (y: number, m: number, d: number, h = 10) => new Date(y, m - 1, d, h);
const visit = (day: string, when: Date, free: number | null = 60 * GB): Visit => ({ day, at: when.getTime(), free });

describe("apuntar la visita", () => {
  it("la primera vez no hay anterior", () => {
    const v = rollVisit(null, at(2026, 12, 7), 50 * GB);
    expect(v.prev).toBeNull();
    expect(v.last).toMatchObject({ day: "2026-12-07", free: 50 * GB });
  });

  it("el mismo día no mueve nada, y otro día la última pasa a ser la anterior", () => {
    const first = rollVisit(null, at(2026, 11, 14), 60 * GB);
    expect(rollVisit(first, at(2026, 11, 14, 18), 10 * GB)).toBe(first);
    const back = rollVisit(first, at(2026, 12, 7), 48 * GB);
    expect(back.prev).toEqual(first.last);
    expect(back.last.day).toBe("2026-12-07");
    // Abrirlo otra vez ese día no pierde la anterior.
    expect(rollVisit(back, at(2026, 12, 7, 17), 48 * GB)).toBe(back);
  });

  it("si no se sabía el espacio libre, se completa el mismo día; con el reloj hacia atrás se empieza de cero", () => {
    const blind = rollVisit(null, at(2026, 12, 7), null);
    expect(rollVisit(blind, at(2026, 12, 7, 11), 40 * GB).last.free).toBe(40 * GB);
    expect(rollVisit(blind, at(2026, 12, 1), 40 * GB).prev).toBeNull();
  });

  it("lo guardado que no se entiende se ignora", () => {
    expect(readVisits(null)).toBeNull();
    expect(readVisits("{")).toBeNull();
    expect(readVisits('{"last":{"day":"ayer","at":1}}')).toBeNull();
    expect(readVisits("null")).toBeNull();
    const ok = readVisits('{"last":{"day":"2026-12-07","at":5,"free":-1},"prev":{"day":"x"}}');
    expect(ok).toEqual({ last: { day: "2026-12-07", at: 5, free: null }, prev: null });
  });

  it("dice hace cuánto y desde qué día pedir los cambios", () => {
    const prev = visit("2026-11-30", at(2026, 11, 30));
    expect(visitAgo(prev, at(2026, 12, 7))).toBe("hace 7 días");
    expect(visitAgo(visit("2026-12-06", at(2026, 12, 6, 23)), at(2026, 12, 7, 0))).toBe("ayer");
    expect(changesFrom(prev)).toBe("2026-12-01");
    expect(changesFrom(visit("2026-12-31", at(2026, 12, 31)))).toBe("2027-01-01");
  });
});

const ch = (kind: ChangeView["kind"], change: ChangeView["change"], label: string): ChangeView => ({ kind, change, label, old: change === "added" ? null : "1", new: change === "removed" ? null : "2", day: "2026-12-07", fix: null });
const ev = (kind: BootEvent["kind"], when: Date): BootEvent => ({ t: Math.floor(when.getTime() / 1000), kind, code: null, name: null, hint: null });

describe("lo que ha cambiado desde la visita", () => {
  const prev = visit("2026-11-14", at(2026, 11, 14));

  it("sin cambios no hay filas", () => {
    expect(sinceRows({ prev, changes: [], events: [], free: 59 * GB })).toEqual([]);
    expect(sinceRows({ prev, changes: [], events: null, free: null })).toEqual([]);
  });

  it("los cierres cuentan solo los posteriores a la visita, y los normales no", () => {
    const rows = sinceRows({
      prev,
      changes: [],
      events: [ev("bsod", at(2026, 12, 2)), ev("unexpected", at(2026, 11, 20)), ev("unexpected", at(2026, 11, 14, 9)), ev("shutdown", at(2026, 12, 1)), ev("boot", at(2026, 12, 1))],
      free: null,
    });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ id: "crashes", text: "2 cierres inesperados", tone: "warn", go: { page: "machine", focus: "boots" } });
    expect(rows[0].detail).toContain("1 con pantallazo azul");
    expect(rows[0].detail).toContain("2 dic");
  });

  it("el disco avisa a partir de 5 GB perdidos; ganar espacio no es noticia", () => {
    expect(sinceRows({ prev, changes: [], events: [], free: 56 * GB })).toEqual([]);
    expect(sinceRows({ prev, changes: [], events: [], free: 90 * GB })).toEqual([]);
    expect(sinceRows({ prev: { ...prev, free: null }, changes: [], events: [], free: 1 * GB })).toEqual([]);
    const [row] = sinceRows({ prev, changes: [], events: [], free: 48 * GB });
    expect(row).toMatchObject({ id: "disk", text: "12.0 GB menos de espacio libre", detail: "de 60.0 GB a 48.0 GB", go: { page: "space" } });
  });

  it("programas en una fila: lo instalado delante, lo demás de detalle", () => {
    const [row] = sinceRows({
      prev,
      changes: [ch("program", "added", "AnyDesk"), ch("program", "added", "7-Zip"), ch("program", "added", "VLC"), ch("program", "removed", "Spotify"), ch("program", "changed", "Chrome"), ch("program", "changed", "Edge")],
      events: [],
      free: null,
    });
    expect(row.text).toBe("Se instalaron AnyDesk y 2 más");
    expect(row.detail).toBe("Se quitó Spotify · Se actualizaron Chrome y Edge");
    expect(row.go.page).toBe("uninstall");
  });

  it("Windows, drivers y arranque tienen su fila, y lo demás se cuenta al final", () => {
    const rows = sinceRows({
      prev,
      changes: [ch("update", "added", "KB5046617"), ch("driver", "changed", "Intel UHD Graphics"), ch("startup", "added", "Teams"), ch("startup", "removed", "Skype"), ch("service", "changed", "Cola de impresión"), ch("power", "changed", "Al cerrar la tapa")],
      events: [],
      free: null,
    });
    expect(rows.map((r) => [r.id, r.text])).toEqual([
      ["updates", "1 actualización instalada"],
      ["drivers", "Cambió 1 driver"],
      ["startup", "Teams arranca ahora con Windows"],
      ["other", "3 cambios más en servicios, arranque o energía"],
    ]);
    expect(rows.every((r) => r.tone === "mute")).toBe(true);
  });

  it("lo que pide atención va primero", () => {
    const rows = sinceRows({ prev, changes: [ch("program", "added", "AnyDesk")], events: [ev("unexpected", at(2026, 12, 1))], free: 40 * GB });
    expect(rows.map((r) => r.id)).toEqual(["crashes", "disk", "programs"]);
    expect(rows[0].detail).toBe("el 1 dic");
  });
});
