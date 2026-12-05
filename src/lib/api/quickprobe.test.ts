import { describe, expect, it } from "vitest";
import { pingText, shareHost } from "./quickprobe";

describe("Ctrl+K con una IP o una ruta de red", () => {
  it("el servidor de una ruta", () => {
    expect(shareHost("\\\\servidor\\conta\\2026")).toBe("servidor");
    expect(shareHost("\\\\192.168.1.10")).toBe("192.168.1.10");
  });

  it("lo que dice el ping", () => {
    expect(pingText({ ip: "192.168.1.50", ms: 3 })).toBe("Responde en 3 ms (192.168.1.50)");
    expect(pingText({ ip: "192.168.1.50", ms: null })).toContain("No responde");
  });
});
