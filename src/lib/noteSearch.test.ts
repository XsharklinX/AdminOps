import { describe, expect, it } from "vitest";
import type { Note } from "./api/notebook";
import { fold, matchNote } from "./noteSearch";

const img = "img:" + "a".repeat(64) + ".png";
const note = (over: Partial<Note> = {}): Note => ({ id: "1", title: "Windows Update en contabilidad", text: "Falla al instalar", created: 0, updated: 0, pinned: false, images: [img], ...over });
const words = [
  { t: "Error", x: 0.1, y: 0.1, w: 0.1, h: 0.05 },
  { t: "de", x: 0.21, y: 0.1, w: 0.03, h: 0.05 },
  { t: "instalación:", x: 0.25, y: 0.1, w: 0.2, h: 0.05 },
  { t: "0x80070643", x: 0.46, y: 0.1, w: 0.2, h: 0.05 },
  { t: "Puerto", x: 0.1, y: 0.3, w: 0.1, h: 0.05 },
  { t: "9100", x: 0.21, y: 0.3, w: 0.08, h: 0.05 },
];
const withOcr = note({ imageText: [{ image: img, text: "Error de instalación: 0x80070643\nPuerto 9100", words }] });

describe("buscar en las notas", () => {
  it("encuentra lo que solo está dentro de una captura, con su trozo y su zona", () => {
    expect(matchNote(note(), "0x80070643")).toBeNull();
    const m = matchNote(withOcr, "0X80070643");
    expect(m?.inText).toBe(false);
    expect(m?.image?.snippet[1]).toBe("0x80070643");
    expect(m?.image?.snippet[0]).toBe("Error de instalación: ");
    expect(m?.image?.boxes.map((b) => b.t)).toEqual(["0x80070643"]);
  });

  it("une las líneas de la captura y marca cada palabra de lo buscado", () => {
    const m = matchNote(withOcr, "puerto 9100");
    expect(m?.image?.boxes.map((b) => b.t)).toEqual(["Puerto", "9100"]);
    // Sin tildes también: «instalacion» encuentra «instalación».
    expect(matchNote(withOcr, "instalacion")?.image?.snippet[1]).toBe("instalación");
  });

  it("el título o el texto siguen contando, y una captura que ya no está en la nota no", () => {
    expect(matchNote(withOcr, "contabilidad")).toEqual({ inText: true, image: null });
    expect(matchNote({ ...withOcr, images: [] }, "9100")).toBeNull();
    expect(matchNote(withOcr, "  ")?.inText).toBe(true);
  });

  it("plegar no cambia la longitud del texto", () => {
    const s = "Configuración de impresión ñandú";
    expect(fold(s).length).toBe(s.length);
  });
});
