import { describe, expect, it, vi } from "vitest";

vi.mock("@tauri-apps/api/event", () => ({ listen: vi.fn(() => Promise.resolve(() => {})) }));
import { techModeText } from "./TopBar";

const redirected = { name: "ana.mendez", sid: "S-1-5-21-1", redirected: true, ownName: "admin.soporte" };
const same = { name: "admin.soporte", sid: "S-1-5-21-2", redirected: false, ownName: "admin.soporte" };

describe("pastilla del modo técnico", () => {
  it("nunca lleva nombres de cuenta", () => {
    for (const u of [redirected, same, null]) {
      for (const rec of [false, true]) {
        const { label } = techModeText(u, rec);
        expect(label).not.toMatch(/ana\.mendez|admin\.soporte/);
      }
    }
    expect(techModeText(redirected, false).label).toBe("Modo técnico · otra cuenta");
    expect(techModeText(same, false).label).toBe("Modo técnico");
  });

  it("al pasar el ratón salen, pero no mientras se graba", () => {
    expect(techModeText(redirected, false).title).toContain("ana.mendez");
    expect(techModeText(redirected, false).title).toContain("admin.soporte");
    expect(techModeText(redirected, true).title).not.toMatch(/ana\.mendez|admin\.soporte/);
    expect(techModeText(same, true).title).not.toContain("admin.soporte");
  });
});
