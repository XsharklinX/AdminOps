import { describe, expect, it } from "vitest";
import type { LanDevice } from "./api";
import { connectWays, daysText, FORGET_AFTER_MS, osText, isComputer, maskMac, mergePcs, othersText, pcHost, pcTitle, seenText, shortName, toKnown, type KnownPc } from "./netPcs";

const dev = (o: Partial<LanDevice>): LanDevice => ({ ip: "192.168.1.10", mac: "", name: "", vendor: "", alias: "", gateway: false, thisPc: false, privateMac: false, ms: 2, new: false, firstSeen: 0, kind: "unknown", manufacturer: "", model: "", friendly: "", os: "", services: [], ports: [], netbios: "", ...o });
const DAY = 86_400_000;
const NOW = 1_800_000_000_000;

describe("equipos de la red", () => {
  it("solo cuenta los ordenadores; lo demás se queda en Dispositivos", () => {
    expect(isComputer(dev({ kind: "pc" }))).toBe(true);
    expect(isComputer(dev({ kind: "laptop" }))).toBe(true);
    expect(isComputer(dev({ kind: "unknown", thisPc: true }))).toBe(true);
    for (const kind of ["printer", "phone", "router", "tv", "unknown"]) expect(isComputer(dev({ kind })), kind).toBe(false);
  });

  it("este equipo va primero, luego por nombre, y los apagados al final", () => {
    const known: KnownPc[] = [{ mac: "AA:AA:AA:00:00:09", ip: "192.168.1.9", name: "PC-VIEJO", alias: "", os: "Windows 10", maker: "", laptop: false, lastSeen: NOW - 3 * DAY }];
    const pcs = mergePcs(known, [dev({ kind: "pc", mac: "AA:AA:AA:00:00:02", name: "pc-zeta.lan", ip: "192.168.1.2" }), dev({ kind: "pc", mac: "AA:AA:AA:00:00:03", name: "PC-ALFA", ip: "192.168.1.3" }), dev({ kind: "laptop", mac: "AA:AA:AA:00:00:01", name: "MI-PC", thisPc: true, ip: "192.168.1.1" }), dev({ kind: "printer", mac: "BB:BB:BB:00:00:01" })], NOW);
    expect(pcs.map((p) => p.name)).toEqual(["MI-PC", "PC-ALFA", "pc-zeta", "PC-VIEJO"]);
    expect(pcs.map((p) => p.online)).toEqual([true, true, true, false]);
    expect(pcs[0].laptop).toBe(true);
  });

  it("se reconoce por su tarjeta de red aunque cambie de dirección, y conserva el apodo", () => {
    const known: KnownPc[] = [{ mac: "AA:AA:AA:00:00:07", ip: "192.168.1.7", name: "PC-CAJA-02", alias: "Caja de la entrada", os: "Windows 10 Pro", maker: "Dell OptiPlex 7010", laptop: false, lastSeen: NOW - DAY }];
    const [pc, ...rest] = mergePcs(known, [dev({ kind: "pc", mac: "AA:AA:AA:00:00:07", ip: "192.168.1.44", name: "PC-CAJA-02" })], NOW);
    expect(rest).toEqual([]);
    expect(pc).toMatchObject({ ip: "192.168.1.44", alias: "Caja de la entrada", os: "Windows 10 Pro", maker: "Dell OptiPlex 7010", online: true, lastSeen: NOW });
    expect(pcTitle(pc)).toBe("Caja de la entrada");
    expect(pcHost(pc)).toBe("PC-CAJA-02");
  });

  it("olvida a los que llevan demasiado sin aparecer y no recuerda a los que no enseñan su tarjeta", () => {
    const known: KnownPc[] = [{ mac: "AA:AA:AA:00:00:07", ip: "1.1.1.1", name: "ANTIGUO", alias: "", os: "", maker: "", laptop: false, lastSeen: NOW - FORGET_AFTER_MS - 1 }];
    const pcs = mergePcs(known, [dev({ kind: "pc", mac: "", ip: "192.168.1.60" })], NOW);
    expect(pcs.map((p) => p.ip)).toEqual(["192.168.1.60"]);
    expect(pcTitle(pcs[0])).toBe("192.168.1.60");
    expect(toKnown(pcs)).toEqual([]);
  });

  it("el nombre sale sin el sufijo del router, y una dirección se queda entera", () => {
    expect(shortName("PC-CAJA-02.lan")).toBe("PC-CAJA-02");
    expect(shortName("192.168.1.7")).toBe("192.168.1.7");
    expect(shortName("fe80::1")).toBe("fe80::1");
  });

  it("la tarjeta de red se enseña a medias", () => {
    expect(maskMac("b4:2e:99:12:34:56")).toBe("B4:2E:99:··:··:··");
    expect(maskMac("B4-2E-99-12-34-56")).toBe("B4:2E:99:··:··:··");
    expect(maskMac("")).toBe("");
  });

  it("los días sin reiniciar y el Windows se dicen en claro", () => {
    expect(daysText(0.1169565379236111)).toBe("hoy");
    expect(daysText(1.9)).toBe("1 día");
    expect(daysText(41.2)).toBe("41 días");
    expect(osText("Microsoft Windows 11 Pro")).toBe("Windows 11 Pro");
    expect(osText("Windows 10 Pro")).toBe("Windows 10 Pro");
  });

  it("dice cuándo se vio por última vez", () => {
    expect(seenText(NOW, NOW, true)).toBe("ahora");
    expect(seenText(NOW - 2 * 3_600_000, NOW, false)).toBe("hoy");
    expect(seenText(NOW - DAY - 1, NOW, false)).toBe("ayer");
    expect(seenText(NOW - 5 * DAY, NOW, false)).toBe("hace 5 días");
  });

  it("conectar: Escritorio remoto si allí está encendido; si no, el primer camino que funcione", () => {
    const tools = [
      { id: "anydesk", name: "AnyDesk", installed: true },
      { id: "rustdesk", name: "RustDesk", installed: false },
    ];
    const on = connectWays({ ports: [445, 3389], online: true, thisPc: false }, tools);
    expect(on.map((w) => w.id)).toEqual(["rdp", "anydesk", "msra"]);
    expect(on.filter((w) => w.recommended).map((w) => w.id)).toEqual(["rdp"]);
    const off = connectWays({ ports: [445], online: true, thisPc: false }, tools);
    expect(off.map((w) => w.id)).toEqual(["anydesk", "msra", "rdp"]);
    expect(off.filter((w) => w.recommended).map((w) => w.id)).toEqual(["anydesk"]);
    expect(off[2]).toMatchObject({ off: true });
    expect(connectWays({ ports: [], online: true, thisPc: false }, []).filter((w) => w.recommended).map((w) => w.id)).toEqual(["msra"]);
  });

  it("resume lo que no son ordenadores", () => {
    expect(othersText([dev({ kind: "pc" })])).toBe("");
    expect(othersText([dev({ kind: "printer" })])).toBe("1 impresora");
    expect(othersText([dev({ kind: "printer" }), dev({ kind: "printer" }), dev({ kind: "phone" }), dev({ kind: "tv" }), dev({ kind: "router" })])).toBe("2 impresoras, 1 móvil o tableta, 1 equipo de red y 1 más");
    expect(othersText([dev({ kind: "tv" }), dev({ kind: "unknown" })])).toBe("2 dispositivos");
  });
});
