import { describe, expect, it } from "vitest";
import { noteLines, percentOf, shortNotes } from "./UpdateDialog";

describe("UpdateDialog", () => {
  it("convierte las notas de GitHub en líneas legibles", () => {
    const md = "# AdminOps 1.4.1\n\n## Español\n- **Actualizar** sin salir\nTexto con `código` y [enlace](https://x)\n";
    expect(noteLines(md)).toEqual([
      { kind: "h", text: "AdminOps 1.4.1" },
      { kind: "h", text: "Español" },
      { kind: "li", text: "Actualizar sin salir" },
      { kind: "p", text: "Texto con código y enlace" },
    ]);
  });
  it("resume las novedades en dos líneas, sin títulos", () => {
    const md = "# AdminOps 1.5.4\n\n## Español\n- Actualizar al cerrar\n- Vuelta automática\n- Tercera\n";
    expect(shortNotes(md)).toEqual(["Actualizar al cerrar", "Vuelta automática"]);
    expect(shortNotes("# Solo título")).toEqual([]);
    expect(shortNotes("")).toEqual([]);
    expect(shortNotes(`- ${"a".repeat(200)}`)[0]).toHaveLength(138);
  });
  it("lee el porcentaje de la descarga", () => {
    expect(percentOf("Descargando la versión 1.4.2… 42 %")).toBe(42);
    expect(percentOf("Guardando la versión 1.4.1 por si hay que volver…")).toBeNull();
    expect(percentOf(null)).toBeNull();
  });
});
