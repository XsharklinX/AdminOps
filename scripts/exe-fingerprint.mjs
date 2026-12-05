// La huella de un adminops.exe sin el tipo de instalador que Tauri escribe dentro («__TAURI_BUNDLE_TYPE_VAR_» y tres
// letras: NSS, UNK…). Es lo mismo que installer/src/fingerprint.rs, que usan el instalador y la app: si cambia uno,
// cambia el otro (las pruebas de los dos lados comparan el mismo vector).
//
//   node scripts/exe-fingerprint.mjs <ruta del .exe>   escribe la huella
//
// package-release.ps1 la pone en SHA256SUMS.txt («# huella-programa …»): así la app sabe si la versión publicada
// con su mismo número es otro programa (una versión revisada) y la ofrece.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const MARK = Buffer.from("__TAURI_BUNDLE_TYPE_VAR_");
const KIND_LEN = 3;

export function fingerprint(bytes) {
  const data = Buffer.from(bytes);
  let from = 0;
  for (;;) {
    const pos = data.indexOf(MARK, from);
    if (pos < 0) break;
    const at = pos + MARK.length;
    data.fill("?".charCodeAt(0), at, Math.min(at + KIND_LEN, data.length));
    from = at;
  }
  return createHash("sha256").update(data).digest("hex");
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const file = process.argv[2];
  if (!file) {
    console.error("Uso: node scripts/exe-fingerprint.mjs <ruta del .exe>");
    process.exit(2);
  }
  console.log(fingerprint(readFileSync(file)));
}
