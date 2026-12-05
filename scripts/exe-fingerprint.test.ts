import { describe, expect, it } from "vitest";
// @ts-expect-error módulo .mjs sin tipos
import { fingerprint } from "./exe-fingerprint.mjs";

describe("huella del programa", () => {
  it("no depende del tipo de instalador y coincide con la de Rust (installer/src/fingerprint.rs)", () => {
    const nss = fingerprint(Buffer.from("MZ..__TAURI_BUNDLE_TYPE_VAR_NSS..fin"));
    expect(fingerprint(Buffer.from("MZ..__TAURI_BUNDLE_TYPE_VAR_UNK..fin"))).toBe(nss);
    // El mismo vector que appcare::tests::exe_fingerprint_ignores_the_installer_kind.
    expect(nss).toBe("989150d7fef559fd1bd059de69f3e837e450eea7affe926eab08b23a5f9ad2db");
    expect(fingerprint(Buffer.from("MZ otro programa"))).not.toBe(nss);
  });
});
