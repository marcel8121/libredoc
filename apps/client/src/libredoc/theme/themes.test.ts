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

/** Prueft, dass Text und gefuellte Knoepfe eines Farbschemas lesbar sind. */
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

describe("Farbschemata: Kontrast (WCAG AA 4,5:1)", () => {
  for (const p of THEMES) {
    it(`${p.id} ohne eigene Akzentfarbe`, () => {
      const c = check(p.id, null);
      expect(c.lightText).toBeGreaterThanOrEqual(AA);
      expect(c.darkText).toBeGreaterThanOrEqual(AA);
      expect(c.lightFilled).toBeGreaterThanOrEqual(AA);
      expect(c.darkFilled).toBeGreaterThanOrEqual(AA);
    });
  }

  // Auch extreme eigene Farben bleiben lesbar (Gelb, Weiss, Schwarz, sehr dunkles Blau, Neon)
  for (const accent of ["#ffff00", "#ffffff", "#000000", "#000033", "#00ff00", "#f0f0f0", "#ff00ff"]) {
    for (const preset of ["standard", "sepia", "nord", "midnight"]) {
      it(`eigene Akzentfarbe ${accent} im Schema ${preset}`, () => {
        const c = check(preset, accent);
        expect(c.lightText).toBeGreaterThanOrEqual(AA);
        expect(c.darkText).toBeGreaterThanOrEqual(AA);
        expect(c.lightFilled).toBeGreaterThanOrEqual(AA);
        expect(c.darkFilled).toBeGreaterThanOrEqual(AA);
      });
    }
  }
});

describe("Farbschemata: Grundlagen", () => {
  it("kennt zehn Schemata mit eindeutigen Kennungen", () => {
    expect(THEMES).toHaveLength(10);
    expect(new Set(THEMES.map((p) => p.id)).size).toBe(10);
  });

  it("unbekannte Kennung faellt auf Standard zurueck", () => {
    expect(getThemePreset("gibt-es-nicht").id).toBe("standard");
    expect(getThemePreset(null).id).toBe("standard");
  });

  it("Standard laesst die Farben des Kerns unveraendert", () => {
    expect(resolvePrimary(getThemePreset("standard"), null)).toBeNull();
    expect((buildThemeOverride("standard", null) as any).colors).toEqual({});
  });

  it("ungueltige Akzentfarben werden ignoriert", () => {
    expect(resolvePrimary(getThemePreset("standard"), "red; background:url(x)")).toBeNull();
    expect(normalizeHex("javascript:alert(1)")).toBeNull();
    expect(normalizeHex("#12")).toBeNull();
    expect(normalizeHex("ABC")).toBe("#aabbcc");
  });
});
