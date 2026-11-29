import { describe, expect, it } from "vitest";

// Toda la app habla igual: ver docs/GLOSARIO.md. Se miran los textos de la interfaz (no los comentarios) y se
// avisa de los términos no admitidos. Los nombres de Windows entre «» («Este PC») están permitidos.
const SOURCES = import.meta.glob("../**/*.{ts,tsx}", { query: "?raw", import: "default", eager: true }) as Record<string, string>;
// Las notas de versiones ya publicadas no se reescriben.
const SKIP = ["lib/changelog.ts", "./changelog.ts"];

const RULES: [RegExp, string][] = [
  [/\b(en el|del|al) diario\b/i, "«el Historial», no «el diario»"],
  [/\b(ordenador|computadora)\b/i, "«equipo»"],
  [/\b(el|un|este|tu|su) PC\b/, "«equipo» (salvo nombres de Windows entre «»)"],
  [/\bhaz clic\b|\bclica\b|\bcliquea\b/i, "«pulsa»"],
  [/\btoolbar\b/i, "«la barra de uso rápido»"],
  [/\bbarras? del cohete\b/i, "«la barra de uso rápido»"],
  [/\bmodo (admin|administrador)\b/i, "«Modo técnico»"],
];

/** Quita comentarios (de línea y de bloque) y lo que va entre «», que son nombres de otros. */
function uiText(src: string): string[] {
  const noBlock = src.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, " "));
  return noBlock.split("\n").map((l) => {
    if (l.trimStart().startsWith("//")) return "";
    const k = l.search(/\s\/\/\s/);
    const before = k >= 0 ? l.slice(0, k) : "";
    const code = k >= 0 && (before.match(/"/g)?.length ?? 0) % 2 === 0 && !before.includes("`") ? before : l;
    return code.replace(/«[^»]*»/g, "«»");
  });
}

describe("glosario", () => {
  it("los textos de la interfaz usan los términos de docs/GLOSARIO.md", () => {
    const bad: string[] = [];
    for (const [path, src] of Object.entries(SOURCES)) {
      if (SKIP.some((s) => path.endsWith(s)) || /\.test\.tsx?$/.test(path)) continue;
      uiText(src).forEach((line, i) => {
        for (const [re, want] of RULES) if (re.test(line)) bad.push(`${path}:${i + 1} → ${want}: ${line.trim().slice(0, 90)}`);
      });
    }
    expect(bad).toEqual([]);
  });
});
