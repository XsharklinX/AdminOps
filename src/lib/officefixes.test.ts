import { describe, expect, it } from "vitest";
import { validRoot } from "../components/BrokenShortcutsCard";
import { changes, userForAll } from "../components/printers/PrintPrefs";
import type { PrintPref } from "./api";

describe("accesos directos rotos: el sitio nuevo", () => {
  it("vale \\\\servidor\\carpeta o una letra, como en Rust (shortcutfix::valid_root)", () => {
    for (const ok of ["\\\\srv-nuevo\\conta", "\\\\srv-nuevo\\conta\\2026\\", "Z:", "z:\\Datos"]) expect(validRoot(ok), ok).toBe(true);
    for (const bad of ["\\\\srv-nuevo", "srv-nuevo", "Z:\\a:b", "\\\\srv\\c*", "", "ZZ:"]) expect(validRoot(bad), bad).toBe(false);
  });
});

describe("preferencias de impresión: lo que cambia", () => {
  const p: PrintPref = {
    name: "RICOH",
    remote: false,
    paper: "ISOA4",
    duplex: "TwoSidedLongEdge",
    color: "Color",
    allPaper: "ISOA4",
    allDuplex: "TwoSidedLongEdge",
    allColor: "Color",
    papers: ["NorthAmericaLetter", "ISOA4"],
    duplexes: ["OneSided", "TwoSidedLongEdge"],
    colors: ["Color", "Monochrome"],
  };

  it("dice «A4 → Carta», «Doble → Una» y «Color → Blanco y negro»", () => {
    const d = changes(p, { paper: "NorthAmericaLetter", duplex: "OneSided", color: "Monochrome" });
    expect(d.map((x) => `${x.label}: ${x.from} → ${x.to}`)).toEqual(["Papel: A4 → Carta", "Caras: Doble cara (borde largo) → Una cara", "Color: Color → Blanco y negro"]);
  });

  it("lo que no se toca o ya está igual no sale", () => {
    expect(changes(p, { paper: "", duplex: "TwoSidedLongEdge", color: "" })).toEqual([]);
  });

  it("lo de este usuario se puede poner para todos aunque él ya lo tenga", () => {
    expect(userForAll(p)).toEqual({ paper: "", duplex: "", color: "" });
    const mine = { ...p, paper: "NorthAmericaLetter", color: "Monochrome", allColor: "Color" };
    expect(userForAll(mine)).toEqual({ paper: "NorthAmericaLetter", duplex: "", color: "Monochrome" });
    // Un papel que AdminOps no sabe poner (A5) no se ofrece.
    expect(userForAll({ ...p, paper: "ISOA5" }).paper).toBe("");
  });
});
