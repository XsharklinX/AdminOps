import { describe, expect, it } from "vitest";
import { cleanSummary, CLEAN_PARTS, fileProgress, freedText, linkFor, tweakBlocked, type PcLink } from "./pcLink";

const link = (o: Partial<PcLink>): PcLink => ({ id: "a".repeat(32), name: "PC-CAJA-02", role: "managed", since: 0, lastIp: "192.168.1.7", seen: 0, canWake: false, ...o });

describe("enlace entre equipos", () => {
  it("reconoce el equipo enlazado por su nombre, aunque cambie de dirección", () => {
    const links = [link({})];
    expect(linkFor({ name: "pc-caja-02.lan", ip: "192.168.1.90" }, links)?.name).toBe("PC-CAJA-02");
    expect(linkFor({ name: "PC-OTRO", ip: "192.168.1.90" }, links)).toBeNull();
  });

  it("si el nombre no coincide con ninguno, vale la última dirección; el nombre manda", () => {
    const links = [link({})];
    expect(linkFor({ name: "", ip: "192.168.1.7" }, links)?.id).toBe(links[0].id);
    expect(linkFor({ name: "PC-NUEVO", ip: "192.168.1.7" }, [...links, link({ id: "b".repeat(32), name: "PC-NUEVO", lastIp: "192.168.1.9" })])?.name).toBe("PC-NUEVO");
  });

  it("los enlaces de quien me administra a mí no cuentan como equipos míos", () => {
    expect(linkFor({ name: "PC-CAJA-02", ip: "192.168.1.7" }, [link({ role: "controller" })])).toBeNull();
  });

  it("lo liberado se dice en claro", () => {
    expect(freedText(0)).toBe("nada");
    expect(freedText(340 * 1_048_576)).toBe("340 MB");
    expect(freedText(1.4 * 1024 * 1_048_576)).toBe("1,4 GB");
    expect(cleanSummary({ freed: 1000, parts: [] })).toBe("No había nada que liberar: ya estaba limpio.");
    expect(cleanSummary({ freed: 512 * 1_048_576, parts: [] })).toBe("Liberados 512 MB.");
  });

  it("de fábrica solo se marca lo que nadie echa de menos", () => {
    expect(CLEAN_PARTS.filter((p) => p.on).map((p) => p.id)).toEqual(["temp", "browser", "recycle"]);
    expect(CLEAN_PARTS.filter((p) => p.admin).map((p) => p.id)).toEqual(["update"]);
  });

  it("un ajuste que pide administrador se explica en vez de fallar", () => {
    expect(tweakBlocked({ supported: true, needsAdmin: false }, false)).toBe("");
    expect(tweakBlocked({ supported: true, needsAdmin: true }, true)).toBe("");
    expect(tweakBlocked({ supported: true, needsAdmin: true }, false)).toContain("administrador");
    expect(tweakBlocked({ supported: false, needsAdmin: false }, true)).toContain("no lo admite");
  });

  it("el archivo cuenta por dónde va", () => {
    expect(fileProgress(0, 0)).toEqual({ pct: 0, text: "Preparando…" });
    expect(fileProgress(2 * 1_048_576, 5 * 1_048_576)).toEqual({ pct: 40, text: "2 de 5 MB" });
  });
});
