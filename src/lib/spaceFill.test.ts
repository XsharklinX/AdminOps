import { describe, expect, it } from "vitest";
import { orderCleanups, pickedSize } from "./spaceFill";

describe("qué está llenando el disco", () => {
  it("suma solo lo marcado", () => {
    const items = [
      { path: "a", size: 100 },
      { path: "b", size: 50 },
      { path: "c", size: 7 },
    ];
    expect(pickedSize(items, new Set(["a", "c"]))).toBe(107);
    expect(pickedSize(items, new Set())).toBe(0);
    expect(pickedSize([], new Set(["a"]))).toBe(0);
  });

  it("deja la papelera para el final", () => {
    const keys = orderCleanups([{ key: "recycle-bin" }, { key: "otro" }, { key: "teams-cache" }, { key: "windows-old" }]).map((c) => c.key);
    expect(keys).toEqual(["teams-cache", "windows-old", "recycle-bin", "otro"]);
  });
});
