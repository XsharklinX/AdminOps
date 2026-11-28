import { describe, expect, it } from "vitest";
import { speedProgress } from "./rocketSpeed";

const live = (phase: string, progress: number) => ({ phase, mbps: 0, progress, latencyMs: null });

describe("speedProgress", () => {
  it("sin medir no hay progreso", () => {
    expect(speedProgress({ running: false, live: null, result: null })).toBe(0);
    expect(speedProgress({ running: true, live: null, result: null })).toBe(0);
  });

  it("cada fase pesa un tercio", () => {
    expect(speedProgress({ running: true, live: live("latency", 0.5), result: null })).toBeCloseTo(1 / 6);
    expect(speedProgress({ running: true, live: live("download", 0.5), result: null })).toBeCloseTo(0.5);
    expect(speedProgress({ running: true, live: live("upload", 1), result: null })).toBe(1);
  });

  it("la fase de metadatos no cuenta y un valor fuera de rango se recorta", () => {
    expect(speedProgress({ running: true, live: live("meta", 0), result: null })).toBe(0);
    expect(speedProgress({ running: true, live: live("download", 7), result: null })).toBeCloseTo(2 / 3);
  });
});
