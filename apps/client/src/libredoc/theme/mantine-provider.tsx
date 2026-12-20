// LibreDoc (AGPL-3.0). Derived from LT4-Docs (https://github.com/Lolotron4/LT4-Docs_a_Docmost-Fork, AGPL-3.0).
import { ReactNode, useEffect, useMemo } from "react";
import { useAtomValue } from "jotai";
import { userAtom } from "@/features/user/atoms/current-user-atom";
import {
  CSSVariablesResolver,
  MantineProvider,
  MantineThemeOverride,
  mergeThemeOverrides,
} from "@mantine/core";
import { buildThemeOverride } from "./themes";
import { setThemeChoice, useThemeChoice } from "./theme-store";

interface Props {
  theme: MantineThemeOverride;
  cssVariablesResolver: CSSVariablesResolver;
  children: ReactNode;
}

const LIGHT_CONTRAST: Record<string, string> = {
  "--mantine-color-lime-light-color": "#41640a",
  "--mantine-color-yellow-light-color": "#7a5600",
  "--mantine-color-cyan-light-color": "#0b6272",
  "--mantine-color-teal-light-color": "#076650",
  "--mantine-color-pink-light-color": "var(--mantine-color-pink-8)",
  "--mantine-color-grape-light-color": "var(--mantine-color-grape-8)",
  "--mantine-color-violet-light-color": "var(--mantine-color-violet-7)",
  "--mantine-color-indigo-light-color": "var(--mantine-color-indigo-8)",
  "--mantine-color-gray-outline": "var(--mantine-color-gray-7)",
};
const DARK_CONTRAST: Record<string, string> = {
  "--mantine-color-dimmed": "#a6a6a6",
};

export function withContrast(resolver: CSSVariablesResolver): CSSVariablesResolver {
  return (t) => {
    const base = resolver(t);
    return {
      variables: base.variables,
      light: { ...base.light, ...LIGHT_CONTRAST },
      dark: { ...base.dark, ...DARK_CONTRAST },
    };
  };
}

export function LibredocMantineProvider({
  theme,
  cssVariablesResolver,
  children,
}: Props) {
  const { preset, accent } = useThemeChoice();
  const user = useAtomValue(userAtom);
  const serverTheme = user?.settings?.preferences?.libredocTheme;
  const serverAccent = user?.settings?.preferences?.libredocAccent;

  useEffect(() => {
    if (serverTheme === undefined && serverAccent === undefined) return;
    setThemeChoice({
      ...(serverTheme !== undefined && { preset: serverTheme }),
      ...(serverAccent !== undefined && { accent: serverAccent }),
    });
  }, [serverTheme, serverAccent]);
  const resolver = useMemo(() => withContrast(cssVariablesResolver), [cssVariablesResolver]);
  const merged = useMemo(
    () => mergeThemeOverrides(theme, buildThemeOverride(preset, accent)),
    [theme, preset, accent],
  );

  return (
    <MantineProvider theme={merged} cssVariablesResolver={resolver}>
      {children}
    </MantineProvider>
  );
}
