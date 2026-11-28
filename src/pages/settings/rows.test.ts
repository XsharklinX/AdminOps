import { describe, expect, it } from "vitest";
import { SECTIONS } from "./catalog";
import { SETTING_ROWS } from "./rows.generated";
import { extractRows, SOURCES } from "./rowsExtract";

const raw = import.meta.glob<string>(["../SettingsPage.tsx", "./*.tsx", "../../components/CompanyConfig.tsx", "../../components/PerfPanel.tsx"], {
  query: "?raw",
  import: "default",
  eager: true,
});
const files = Object.fromEntries(Object.entries(raw).map(([k, v]) => [k.split("/").pop() as string, v]));

describe("filas de Ajustes para el buscador", () => {
  it("rows.generated.ts está al día con las pantallas (si falla: node scripts/gen-settings-rows.mjs)", () => {
    expect(JSON.parse(JSON.stringify(SETTING_ROWS))).toEqual(JSON.parse(JSON.stringify(extractRows(files))));
  });

  it("lee todos los archivos de la lista y encuentra filas de verdad", () => {
    for (const p of SOURCES) expect(files[p.split("/").pop() as string], p).toBeTypeOf("string");
    expect(SETTING_ROWS.length).toBeGreaterThan(60);
    expect(SETTING_ROWS.filter((r) => r[3]).length).toBeGreaterThan(30);
  });

  it("cada fila apunta a una pestaña que existe y tiene tarjeta y título", () => {
    const ids = new Set<string>(SECTIONS.map((s) => s.id));
    for (const [section, card, title] of SETTING_ROWS) {
      expect(ids.has(section), `${section} · ${title}`).toBe(true);
      expect(card, title).not.toBe("");
      expect(title.length, card).toBeGreaterThan(2);
    }
  });

  it("la lectura sabe de filas escritas en varias líneas y de plantillas", () => {
    const rows = extractRows({
      "General.tsx": `export function StartWindow() { return (<Card title="Una tarjeta">
        <Row
          title="Fila larga"
          sub={\`Texto \${x ? "a" : "b"} y más\`}
        >
          <Toggle onChange={(v) => set(v)} />
        </Row>
        <Row title={cond ? "uno" : "otro"} sub="no se lee"><b /></Row>
      </Card>); }`,
    });
    expect(rows).toEqual([
      ["start", "Una tarjeta", "Una tarjeta", ""],
      ["start", "Una tarjeta", "Fila larga", "Texto"],
    ]);
  });
});
