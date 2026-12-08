import { describe, expect, it } from "vitest";
import { elapsedText, lastJob, type LinkJob } from "./linkJobs";
import { agoText, boardOrder, hostText, reviewHeadline, reviewText, rowAlerts, statusFacts, type BoardRow, type RemoteReview, type RemoteStatus } from "./pcLink";

const GB = 1024 ** 3;
const status = (o: Partial<RemoteStatus> = {}): RemoteStatus => ({
  name: "PC-CAJA-02",
  version: "1.6.1",
  elevated: true,
  host: "app",
  user: "OFICINA\\marta",
  os: "Windows 11 Pro",
  freeBytes: 120 * GB,
  totalBytes: 475 * GB,
  memUsed: 48,
  uptimeSecs: 3 * 86_400,
  rebootPending: false,
  antivirus: { state: "ok", text: "Microsoft Defender" },
  help: null,
  ...o,
});
const row = (o: Partial<BoardRow> = {}): BoardRow => ({ id: "a".repeat(32), name: "PC-CAJA-02", ip: "192.168.1.7", state: "ok", why: "", status: status(), seen: 0, canWake: true, watched: false, checked: 0, last: null, ...o });

describe("tablero de enlazados", () => {
  it("cuenta cuánto hace de algo", () => {
    const now = 1_000_000_000_000;
    expect(agoText(0, now)).toBe("nunca");
    expect(agoText(now - 20_000, now)).toBe("ahora");
    expect(agoText(now - 5 * 60_000, now)).toBe("hace 5 min");
    expect(agoText(now - 3 * 3_600_000, now)).toBe("hace 3 h");
    expect(agoText(now - 86_400_000, now)).toBe("hace 1 día");
    expect(agoText(now - 4 * 86_400_000, now)).toBe("hace 4 días");
  });

  it("lee el estado con los colores de siempre", () => {
    const f = Object.fromEntries(statusFacts(status()).map((x) => [x.id, x]));
    expect(f.user.value).toBe("marta");
    expect(f.free).toMatchObject({ value: "120 GB", tone: "ok" });
    expect(f.uptime.value).toBe("3 días");
    expect(f.av).toMatchObject({ value: "al día", tone: "ok" });
    const low = Object.fromEntries(statusFacts(status({ freeBytes: 3 * GB, uptimeSecs: 40 * 86_400, antivirus: { state: "bad", text: "" }, user: "" })).map((x) => [x.id, x]));
    expect(low.free.tone).toBe("bad");
    expect(low.uptime.tone).toBe("warn");
    expect(low.av).toMatchObject({ value: "sin proteger", tone: "bad" });
    expect(low.user.value).toBe("nadie");
  });

  it("un equipo viejo que solo dice su nombre no inventa datos", () => {
    const f = Object.fromEntries(statusFacts({ name: "PC", version: "1.6.1", elevated: false }).map((x) => [x.id, x]));
    expect(f.free.value).toBe("—");
    expect(f.uptime.value).toBe("—");
    expect(f.mem.value).toBe("—");
    expect(f.av.tone).toBe("mute");
  });

  it("saca lo que pide atención, lo grave primero", () => {
    expect(rowAlerts(row())).toEqual([]);
    const a = rowAlerts(row({ status: status({ freeBytes: 2 * GB, rebootPending: true, help: { id: "1", when: Date.now(), user: "marta", text: "no imprime" } }) }));
    expect(a[0]).toMatchObject({ tone: "bad", text: "disco casi lleno" });
    expect(a.map((x) => x.text)).toContain("reinicio pendiente");
    expect(a.some((x) => x.text.startsWith("pide ayuda"))).toBe(true);
    expect(rowAlerts(row({ state: "off", status: null }))).toEqual([{ tone: "mute", text: "apagado o fuera de la red" }]);
    expect(rowAlerts(row({ state: "unlinked", status: null }))[0].tone).toBe("warn");
  });

  it("ordena: lo que pide atención, lo que va bien, lo que no responde", () => {
    const rows = [row({ id: "1", name: "Zeta" }), row({ id: "2", name: "Apagado", state: "off", status: null }), row({ id: "3", name: "Lleno", status: status({ freeBytes: GB }) }), row({ id: "4", name: "Alfa" })];
    expect(boardOrder(rows).map((r) => r.name)).toEqual(["Lleno", "Alfa", "Zeta", "Apagado"]);
  });

  it("dice quién atiende el enlace en el otro equipo", () => {
    expect(hostText({ host: "service", elevated: true })).toContain("siempre");
    expect(hostText({ host: "bar", elevated: false })).toContain("la barra de uso rápido, sin administrador");
    expect(hostText({ host: "app", elevated: true })).toBe("lo atiende AdminOps, como administrador");
  });

  it("resume una revisión y la deja lista para el informe", () => {
    const r: RemoteReview = {
      timestamp: 1_700_000_000,
      security: 80,
      unchecked: 0,
      admin: true,
      findings: [
        { severity: "bad", area: "Disco", title: "El disco C: está casi lleno", detail: "Quedan 3 GB", proof: [] },
        { severity: "warn", area: "Windows", title: "Lleva 40 días sin reiniciar", detail: null, proof: [] },
        { severity: "info", area: "Drivers", title: "Todo al día", detail: null, proof: [] },
      ],
    };
    expect(reviewHeadline(r)).toEqual({ text: "1 problema y 1 aviso por atender", tone: "bad" });
    expect(reviewHeadline({ ...r, findings: [r.findings[2]] })).toEqual({ text: "Sin nada que atender", tone: "ok" });
    const text = reviewText("PC-CAJA-02", r);
    expect(text).toContain("Seguridad: 80/100");
    expect(text).toContain("- [PROBLEMA] Disco: El disco C: está casi lleno. Quedan 3 GB");
    expect(text.split("\n").length).toBe(5);
  });
});

describe("lo que está en marcha en los enlazados", () => {
  const job = (o: Partial<LinkJob>): LinkJob => ({ id: "j", pc: "pc1", pcName: "PC", kind: "install", key: "zoom", label: "", step: "", started: 0, state: "ok", text: "", ended: 0, ...o });
  it("encuentra el último trabajo de su tipo en ese equipo", () => {
    const list = [job({ id: "1" }), job({ id: "2", key: "vlc" }), job({ id: "3", pc: "pc2" }), job({ id: "4", kind: "clean", key: "" })];
    expect(lastJob(list, "pc1", "install")?.id).toBe("2");
    expect(lastJob(list, "pc1", "install", "zoom")?.id).toBe("1");
    expect(lastJob(list, "pc1", "review")).toBeNull();
  });
  it("cuenta lo que lleva", () => {
    expect(elapsedText(40_000)).toBe("40 s");
    expect(elapsedText(150_000)).toBe("2 min");
  });
});
