// La búsqueda de soluciones con frases de usuario, sinónimos y una falta por palabra.
import { describe, expect, it } from "vitest";
import { solutionMatches, synonymsOf } from "./solutionSearch";
import { BUILTIN_SOLUTIONS, SOLUTION_SAY } from "./solutionsCatalog";

/** Las soluciones de AdminOps que encuentra la búsqueda, sin el prefijo del id. */
const find = (q: string) => BUILTIN_SOLUTIONS.filter((s) => solutionMatches(s, q, SOLUTION_SAY[s.id])).map((s) => s.id.replace("adminops:", ""));

describe("frases de usuario", () => {
  it.each([
    ["no me sale el internet", "sin-internet"],
    ["no imprime", "impresora-no-imprime"],
    ["va lentísimo", "equipo-lento"],
    ["no me oyen", "sin-sonido"],
    ["la pantalla se ve negra", "pantalla-negra-sesion"],
    ["no reconoce el pendrive", "usb-no-reconocido"],
    ["no puedo copiar y pegar", "copiar-pegar"],
    ["outlook me pide la clave", "outlook-pide-contrasena"],
    ["outlook se queda en procesando", "outlook-no-abre"],
    ["teams se queda en blanco", "teams-en-blanco"],
    ["los archivos no suben a la nube", "onedrive-no-sincroniza"],
    ["excel se cierra solo", "word-excel-se-cierra"],
    ["sale la pantalla azul", "pantallazo-azul"],
    ["el ordenador no arranca", "no-arranca-windows"],
  ])("«%s» encuentra %s", (q, id) => {
    expect(find(q)).toContain(id);
  });

  it("la búsqueda de siempre sigue valiendo (título, texto y etiquetas)", () => {
    expect(find("dns")).toContain("sin-internet");
    expect(find("spooler")).toContain("impresora-no-imprime");
    expect(find("bluetooth")).toContain("bluetooth-no-encuentra");
  });

  it("sin texto valen todas, y con algo que no existe, ninguna", () => {
    expect(find("")).toHaveLength(BUILTIN_SOLUTIONS.length);
    expect(find("   ")).toHaveLength(BUILTIN_SOLUTIONS.length);
    expect(find("xyzqw")).toEqual([]);
  });

  it("las 25 más usadas llevan de 3 a 6 frases (las demás, las que tengan)", () => {
    const withSay = Object.values(SOLUTION_SAY);
    expect(withSay.length).toBeGreaterThanOrEqual(25);
    for (const [id, say] of Object.entries(SOLUTION_SAY)) {
      expect(say.length, id).toBeLessThanOrEqual(6);
      expect(say.length, id).toBeGreaterThanOrEqual(2);
    }
  });
});

describe("sin tildes ni mayúsculas, con sinónimos", () => {
  it("tildes y mayúsculas no cuentan", () => {
    expect(find("LENTÍSIMO")).toEqual(find("lentisimo"));
    expect(find("batería")).toContain("bateria-dura-poco");
    expect(find("BATERIA")).toContain("bateria-dura-poco");
  });

  it("internet, red y wifi son lo mismo; impresora e imprimir también; lento, lentísimo y tarda", () => {
    expect(synonymsOf("wifi")).toEqual(expect.arrayContaining(["internet", "red"]));
    expect(synonymsOf("imprimir")).toEqual(expect.arrayContaining(["impres", "imprim"]));
    expect(synonymsOf("tarda")).toContain("lent");
    expect(find("wifi")).toContain("sin-internet");
    expect(find("imprimir")).toContain("impresora-no-imprime");
    expect(find("tarda")).toContain("equipo-lento");
  });

  it("una palabra corta no se estira a otra familia", () => {
    expect(synonymsOf("red")).toContain("internet");
    expect(synonymsOf("reducir")).toEqual(["reducir"]);
  });
});

describe("una falta por palabra de 5 letras o más", () => {
  it("perdona una letra de más, de menos, cambiada o cruzada", () => {
    expect(find("impresroa")).toContain("impresora-no-imprime");
    expect(find("bluetoth")).toContain("bluetooth-no-encuentra");
    expect(find("bateriia")).toContain("bateria-dura-poco");
    expect(find("pandrive")).toContain("usb-no-reconocido");
  });

  it("no la perdona en palabras cortas ni con dos faltas", () => {
    const s = { title: "Disco lleno", problem: "p", solution: "s", tags: [] as string[] };
    expect(solutionMatches(s, "disko")).toBe(true);
    expect(solutionMatches(s, "dsko")).toBe(false);
    expect(solutionMatches(s, "dicsko")).toBe(false);
  });
});
