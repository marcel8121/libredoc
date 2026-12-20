// LibreDoc (AGPL-3.0). Derived from LT4-Docs (https://github.com/Lolotron4/LT4-Docs_a_Docmost-Fork, AGPL-3.0).
import type { MantineColorsTuple, MantineThemeOverride } from "@mantine/core";
import { buildAccentTuple, filledShade, normalizeHex } from "@/libredoc/colors/color-utils";

export interface ThemePreset {
  id: string;
  label: string;
  preview: { accent: string; light: string; dark: string };
  accent?: string;
  primary?: MantineColorsTuple;
  gray?: MantineColorsTuple;
  dark?: MantineColorsTuple;
  white?: string;
}

const t = (c: string[]) => c as unknown as MantineColorsTuple;

export const DEFAULT_DARK_BODY = "#242424";

export const THEMES: ThemePreset[] = [
  {
    id: "standard",
    label: "Standard",
    preview: { accent: "#1b72f2", light: "#ffffff", dark: "#242424" },
  },
  { id: "ocean", label: "Ocean", preview: { accent: "#0c8599", light: "#ffffff", dark: "#242424" }, accent: "#0c8599" },
  { id: "forest", label: "Forest", preview: { accent: "#2f9e44", light: "#ffffff", dark: "#242424" }, accent: "#2f9e44" },
  { id: "lavender", label: "Lavender", preview: { accent: "#7950f2", light: "#ffffff", dark: "#242424" }, accent: "#7950f2" },
  { id: "sunset", label: "Sunset", preview: { accent: "#e8590c", light: "#ffffff", dark: "#242424" }, accent: "#e8590c" },
  { id: "cherry", label: "Cherry blossom", preview: { accent: "#d6336c", light: "#ffffff", dark: "#242424" }, accent: "#d6336c" },
  {
    id: "sepia",
    label: "Sepia",
    preview: { accent: "#a0662c", light: "#fbf6ec", dark: "#2b2621" },
    accent: "#a0662c",
    white: "#fbf6ec",
    gray: t([
      "#f6efe2", "#efe6d5", "#e6dbc6", "#dacdb4", "#c9b99c",
      "#ab9a7d", "#8a7a60", "#5a4d3a", "#40362a", "#2b241c",
    ]),
    dark: t([
      "#e2d8c8", "#c9bdab", "#9a8e7c", "#7a6e5e", "#51483d",
      "#453d34", "#38322b", "#2b2621", "#24201c", "#191613",
    ]),
  },
  {
    id: "nord",
    label: "Nord",
    preview: { accent: "#5e81ac", light: "#f8f9fb", dark: "#2e3440" },
    accent: "#5e81ac",
    white: "#f8f9fb",
    gray: t([
      "#f2f4f8", "#eceff4", "#e5e9f0", "#d8dee9", "#c7cfdc",
      "#a3adbf", "#7b879c", "#4c566a", "#3b4252", "#2e3440",
    ]),
    dark: t([
      "#e5e9f0", "#c8cfdb", "#929db2", "#6f7b91", "#4c566a",
      "#434c5e", "#3b4252", "#2e3440", "#292e39", "#20242c",
    ]),
  },
  {
    id: "midnight",
    label: "Midnight",
    preview: { accent: "#5c6cf0", light: "#ffffff", dark: "#121a33" },
    accent: "#5c6cf0",
    dark: t([
      "#d5dbee", "#b6bfdc", "#8090b5", "#5d6a94", "#36406a",
      "#2a3358", "#1c2442", "#121a33", "#0e1529", "#0a0f1f",
    ]),
  },
  {
    id: "graphite",
    label: "Graphite",
    preview: { accent: "#334155", light: "#ffffff", dark: "#1e2329" },
    primary: t([
      "#f8fafc", "#f1f5f9", "#e2e8f0", "#cbd5e1", "#94a3b8",
      "#64748b", "#475569", "#334155", "#1e293b", "#0f172a",
    ]),
    dark: t([
      "#d3d7dc", "#b9bec5", "#868c95", "#6a7079", "#454a52",
      "#3a3f46", "#2c3137", "#1e2329", "#191d22", "#111417",
    ]),
  },
];

export const THEME_IDS = THEMES.map((p) => p.id);
export const DEFAULT_THEME = "standard";

export function getThemePreset(id: string | null | undefined): ThemePreset {
  return THEMES.find((p) => p.id === id) ?? THEMES[0];
}

export function resolvePrimary(
  preset: ThemePreset,
  accent?: string | null,
): MantineColorsTuple | null {
  const lightBg = preset.white ?? "#ffffff";
  const darkBg = ((preset.dark as unknown as string[]) ?? [])[7] ?? DEFAULT_DARK_BODY;
  const custom = normalizeHex(accent);
  if (custom) return buildAccentTuple(custom, lightBg, darkBg);
  if (preset.primary) return preset.primary;
  if (preset.accent) return buildAccentTuple(preset.accent, lightBg, darkBg);
  return null;
}

export function buildThemeOverride(
  presetId: string | null | undefined,
  accent: string | null | undefined,
): MantineThemeOverride {
  const preset = getThemePreset(presetId);
  const colors: Record<string, MantineColorsTuple> = {};
  const primary = resolvePrimary(preset, accent);

  if (primary) colors.blue = primary;
  if (preset.gray) colors.gray = preset.gray;
  if (preset.dark) colors.dark = preset.dark;

  const override: MantineThemeOverride = { colors };
  if (preset.white) override.white = preset.white;
  if (primary) {
    override.primaryShade = {
      light: filledShade(primary as unknown as string[], 6) as any,
      dark: filledShade(primary as unknown as string[], 5) as any,
    };
  }
  return override;
}
