// Escribe src/pages/settings/rows.generated.ts: las filas y tarjetas de Ajustes (título, texto de ayuda, tarjeta y
// pestaña) leídas de las propias pantallas, para el buscador de Ajustes.
//
//   node scripts/gen-settings-rows.mjs
//
// Hay que volver a ejecutarlo cuando se añade o se renombra una fila de Ajustes; la prueba
// src/pages/settings/rows.test.ts avisa si se olvida. Node lee el .ts directamente (sin compilar).
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { extractRows, renderModule, SOURCES } from "../src/pages/settings/rowsExtract.ts";

const src = (p) => fileURLToPath(new URL(`../src/${p}`, import.meta.url));
const files = Object.fromEntries(SOURCES.map((p) => [p, readFileSync(src(p), "utf8")]));
const rows = extractRows(files);
writeFileSync(src("pages/settings/rows.generated.ts"), renderModule(rows), "utf8");
console.log(`${rows.length} filas y tarjetas escritas en src/pages/settings/rows.generated.ts`);
