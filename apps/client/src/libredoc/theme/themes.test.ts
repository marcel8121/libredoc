import { describe, expect, it } from "vitest";
import { contrastRatio, normalizeHex } from "@/libredoc/colors/color-utils";
import {
  DEFAULT_DARK_BODY,
  THEMES,
  buildThemeOverride,
  getThemePreset,
  resolvePrimary,
} from "./themes";

const BLUE_DEFAULT = ["#e7f3ff", "#d0e4ff", "#a1c6fa", "#6ea6f6", "#458bf2", "#2b7af1", "#0b60d8", "#1b72f2", "#0056c1", "#004aac"];
const AA = 4.5;

function check(presetId: string, accent: string | null) {
  const preset = getThemePreset(presetId);
  const o = buildThemeOverride(presetId, accent) as any;
  const primary: string[] = (o.colors?.blue as any) ?? BLUE_DEFAULT;
  const lightBg = preset.white ?? "#ffffff";
  const darkBg = ((preset.dark as any) ?? [])[7] ?? DEFAULT_DARK_BODY;
  const shade = o.primaryShade ?? { light: 6, dark: 8 };
  return {
    lightText: contrastRatio(primary[6], lightBg),
    darkText: contrastRatio(primary[4], darkBg),
    lightFilled: contrastRatio(primary[shade.light], "#ffffff"),
    darkFilled: contrastRatio(primary[shade.dark], "#ffffff"),
  };
}

describe("colour schemes: contrast (WCAG AA 4.5:1)", () => {
  for (const p of THEMES) {
    it(`${p.id} without its own accent colour`, () => {
      const c = check(p.id, null);
      expect(c.lightText).toBeGreaterThanOrEqual(AA);
      expect(c.darkText).toBeGreaterThanOrEqual(AA);
      expect(c.lightFilled).toBeGreaterThanOrEqual(AA);
      expect(c.darkFilled).toBeGreaterThanOrEqual(AA);
    });
  }

  for (const accent of ["#ffff00", "#ffffff", "#000000", "#000033", "#00ff00", "#f0f0f0", "#ff00ff"]) {
    for (const preset of ["standard", "sepia", "nord", "midnight"]) {
      it(`own accent colour ${accent} in scheme ${preset}`, () => {
        const c = check(preset, accent);
        expect(c.lightText).toBeGreaterThanOrEqual(AA);
        expect(c.darkText).toBeGreaterThanOrEqual(AA);
        expect(c.lightFilled).toBeGreaterThanOrEqual(AA);
        expect(c.darkFilled).toBeGreaterThanOrEqual(AA);
      });
    }
  }
});

describe("colour schemes: basics", () => {
  it("knows ten schemes with unique identifiers", () => {
    expect(THEMES).toHaveLength(10);
    expect(new Set(THEMES.map((p) => p.id)).size).toBe(10);
  });

  it("unknown identifier falls back to default", () => {
    expect(getThemePreset("gibt-es-nicht").id).toBe("standard");
    expect(getThemePreset(null).id).toBe("standard");
  });

  it("default leaves the core colours unchanged", () => {
    expect(resolvePrimary(getThemePreset("standard"), null)).toBeNull();
    expect((buildThemeOverride("standard", null) as any).colors).toEqual({});
  });

  it("invalid accent colours are ignored", () => {
    expect(resolvePrimary(getThemePreset("standard"), "red; background:url(x)")).toBeNull();
    expect(normalizeHex("javascript:alert(1)")).toBeNull();
    expect(normalizeHex("#12")).toBeNull();
    expect(normalizeHex("ABC")).toBe("#aabbcc");
  });
});
