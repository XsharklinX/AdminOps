// Saca de los archivos de Ajustes cada fila (<Row title sub>) y cada tarjeta (<Card title>) con su pestaña, para el
// buscador de Ajustes. Así los textos de la pantalla son la única fuente: nada de copiarlos a mano a otra lista.
//
// Esta función la usan el script `scripts/gen-settings-rows.mjs` (que escribe `rows.generated.ts`) y la prueba que
// comprueba que ese archivo está al día. Sin importaciones: la ejecuta Node directamente.
//
// Solo se leen títulos escritos como texto (`title="…"` o una plantilla); un título que se calcula con una condición
// se queda fuera del archivo generado y lo cubre el índice a mano de `catalog.ts`.

/** Los archivos que se leen, desde `src/`. */
export const SOURCES = [
  "pages/SettingsPage.tsx",
  "pages/settings/General.tsx",
  "pages/settings/Appearance.tsx",
  "pages/settings/DataCare.tsx",
  "pages/settings/Portals.tsx",
  "pages/settings/Reports.tsx",
  "pages/settings/LockSettings.tsx",
  "pages/settings/DataEncryption.tsx",
  "pages/settings/Outbound.tsx",
  "pages/settings/NavEditor.tsx",
  "pages/settings/ShortcutEditor.tsx",
  "pages/settings/About.tsx",
  "pages/settings/UserPanelCard.tsx",
  "pages/settings/AutoBackup.tsx",
  "pages/settings/DataSafety.tsx",
  "pages/settings/AlertRules.tsx",
  "pages/settings/VisitTypesEditor.tsx",
  "pages/settings/ReportLayoutEditor.tsx",
  "components/CompanyConfig.tsx",
  "components/PerfPanel.tsx",
];

/** Pestaña de cada archivo; si cambia según la función, un mapa de función → pestaña. */
const TAB_OF_FILE: Record<string, string | Record<string, string>> = {
  "SettingsPage.tsx": { NavTabsCard: "navigation" },
  "General.tsx": { StartWindow: "start", BarShortcuts: "start", TrayFixes: "start", TechOnOpen: "start", Autostart: "start", UserBar: "start", RocketKeep: "start", RocketStartup: "start", AlertSettings: "alerts", DataSettings: "data", WhereStored: "data", SystemChanges: "security", DomainCard: "portals" },
  "Appearance.tsx": "appearance",
  // «Datos de AdminOps» está en Datos y copias; «Actualizaciones», en Acerca de.
  "DataCare.tsx": "data",
  "Portals.tsx": "portals",
  "Reports.tsx": "reports",
  "LockSettings.tsx": "security",
  "DataEncryption.tsx": "security",
  "Outbound.tsx": "security",
  "NavEditor.tsx": "navigation",
  "ShortcutEditor.tsx": "navigation",
  "About.tsx": { About: "about", ModeCard: "start", ErrorLogCard: "about" },
  "AutoBackup.tsx": "data",
  "DataSafety.tsx": "data",
  "AlertRules.tsx": "alerts",
  "VisitTypesEditor.tsx": "reports",
  "ReportLayoutEditor.tsx": "reports",
  "CompanyConfig.tsx": "data",
  "PerfPanel.tsx": "about",
};

/** Filas pintadas por una pieza dentro de la tarjeta de otra función. */
const CARD_OF_FN: Record<string, string> = {
  TechOnOpen: "Al abrir AdminOps",
  Autostart: "Al abrir AdminOps",
  TrayFixes: "La ventana",
  BarShortcuts: "La barra de uso rápido",
  UserBar: "La barra de uso rápido",
  RocketKeep: "La barra de uso rápido",
  RocketStartup: "La barra de uso rápido",
};

export type RowTuple = readonly [section: string, card: string, title: string, sub: string];

/** Hasta el final de la etiqueta que empieza en `i`: respeta {…}, comillas y plantillas. */
function readTag(src: string, i: number): string {
  let depth = 0;
  for (let j = i; j < src.length; j++) {
    const c = src[j];
    if (c === '"' && depth === 0) {
      const end = src.indexOf('"', j + 1);
      if (end < 0) break;
      j = end;
    } else if (c === "{") depth++;
    else if (c === "}") depth--;
    else if (depth > 0 && (c === '"' || c === "'" || c === "`")) {
      // Un texto dentro de {…}: se salta entero (las plantillas pueden llevar ${…}).
      let k = j + 1;
      let nest = 0;
      for (; k < src.length; k++) {
        if (src[k] === "\\") k++;
        else if (c === "`" && src[k] === "$" && src[k + 1] === "{") {
          nest++;
          k++;
        } else if (c === "`" && nest > 0 && src[k] === "}") nest--;
        else if (src[k] === c && nest === 0) break;
      }
      j = k;
    } else if (c === ">" && depth === 0) return src.slice(i, j);
  }
  return src.slice(i);
}

/** El texto de un atributo si está escrito como texto (`a="…"`, `a={"…"}` o `a={`…`}`); de una plantilla, lo de antes del primer `${`. */
function attr(tag: string, name: string): string | null {
  const m = new RegExp(`\\b${name}=(?:"([^"]*)"|\\{\\s*"([^"]*)"\\s*\\}|\\{\`([^\`]*)\`\\})`).exec(tag);
  if (!m) return null;
  const v = m[1] ?? m[2] ?? (m[3] ?? "").split("${")[0];
  return v.trim().replace(/\s*·\s*$/, "").replace(/\s+/g, " ");
}

/** Las filas y tarjetas de los archivos dados (nombre de archivo → texto). */
export function extractRows(files: Record<string, string>): RowTuple[] {
  const out: RowTuple[] = [];
  const seen = new Set<string>();
  const push = (section: string, card: string, title: string, sub: string) => {
    const key = `${section}|${card}|${title}`;
    if (!title || seen.has(key)) return;
    seen.add(key);
    out.push([section, card, title, sub]);
  };
  const baseOf = (name: string) => name.split("/").pop() ?? name;
  // Por nombre de archivo (sin la carpeta): el orden no depende de cómo se pidan los archivos.
  for (const name of Object.keys(files).sort((a, b) => (baseOf(a) < baseOf(b) ? -1 : baseOf(a) > baseOf(b) ? 1 : 0))) {
    const src = files[name];
    const base = baseOf(name);
    const tabs = TAB_OF_FILE[base];
    if (!tabs) continue;
    // Dónde empieza cada función: las filas son de la última que se abrió antes.
    const fns = [...src.matchAll(/^(?:export )?function (\w+)/gm)].map((m) => ({ at: m.index ?? 0, name: m[1] }));
    const fnAt = (pos: number) => [...fns].reverse().find((f) => f.at <= pos)?.name ?? "";
    let card = "";
    let lastFn = "";
    for (const m of src.matchAll(/<(Card|Row)\b/g)) {
      const pos = m.index ?? 0;
      const fn = fnAt(pos);
      if (fn !== lastFn) {
        lastFn = fn;
        card = CARD_OF_FN[fn] ?? "";
      }
      const tab = typeof tabs === "string" ? tabs : tabs[fn];
      if (!tab) continue;
      const tag = readTag(src, pos);
      const title = attr(tag, "title");
      if (title === null) continue;
      if (m[1] === "Card") {
        card = title;
        // En DataCare, «Actualizaciones» es de Acerca de.
        push(base === "DataCare.tsx" && title === "Actualizaciones" ? "about" : tab, title, title, "");
      } else {
        push(base === "DataCare.tsx" && card === "Actualizaciones" ? "about" : tab, card, title, attr(tag, "sub") ?? "");
      }
    }
  }
  return out;
}

/** El archivo `rows.generated.ts`. */
export function renderModule(rows: RowTuple[]): string {
  const lines = rows.map((r) => `  ${JSON.stringify(r)},`);
  return [
    "// GENERADO con `node scripts/gen-settings-rows.mjs` a partir de las pantallas de Ajustes: no se edita a mano.",
    "// Lo comprueba rows.test.ts (si una fila cambia de título o de texto, esa prueba falla hasta volver a generarlo).",
    "// Cada fila: [pestaña, tarjeta, título, texto de ayuda].",
    "export const SETTING_ROWS: readonly (readonly [string, string, string, string])[] = [",
    ...lines,
    "];",
    "",
  ].join("\n");
}
