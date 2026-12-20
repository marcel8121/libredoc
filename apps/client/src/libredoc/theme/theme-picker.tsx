// LibreDoc (AGPL-3.0). Derived from LT4-Docs (https://github.com/Lolotron4/LT4-Docs_a_Docmost-Fork, AGPL-3.0).
import { useState } from "react";
import {
  Box,
  Button,
  ColorInput,
  Group,
  SimpleGrid,
  Text,
  UnstyledButton,
} from "@mantine/core";
import { IconCheck } from "@tabler/icons-react";
import { useTranslation } from "react-i18next";
import { useSetAtom } from "jotai";
import { userAtom } from "@/features/user/atoms/current-user-atom";
import { updateUser } from "@/features/user/services/user-service";
import { normalizeHex } from "@/libredoc/colors/color-utils";
import { THEMES } from "./themes";
import { setThemeChoice, useThemeChoice } from "./theme-store";
import classes from "./theme-picker.module.css";

const ACCENT_SWATCHES = [
  "#1b72f2", "#0c8599", "#2f9e44", "#7950f2", "#e8590c",
  "#d6336c", "#f08c00", "#e03131", "#1098ad", "#495057",
];

export function ThemePicker() {
  const { t } = useTranslation();
  const choice = useThemeChoice();
  const setUser = useSetAtom(userAtom);
  const [accentDraft, setAccentDraft] = useState(choice.accent);

  const save = async (next: { libredocTheme?: string; libredocAccent?: string }) => {
    setThemeChoice({
      ...(next.libredocTheme !== undefined && { preset: next.libredocTheme }),
      ...(next.libredocAccent !== undefined && { accent: next.libredocAccent }),
    });
    try {
      const updated = await updateUser(next);
      if (updated) setUser(updated);
    } catch {
    }
  };

  const applyAccent = (value: string) => {
    const hex = normalizeHex(value);
    if (!hex) return;
    setAccentDraft(hex);
    if (hex === choice.accent) return;
    save({ libredocAccent: hex });
  };

  return (
    <Box mt="md">
      <Text size="md">{t("Color theme")}</Text>
      <Text size="sm" c="dimmed" mb="sm">
        {t("Works in light and dark mode. Saved to your account.")}
      </Text>

      <SimpleGrid cols={{ base: 2, xs: 3, sm: 5 }} spacing="sm">
        {THEMES.map((preset) => {
          const active = choice.preset === preset.id;
          return (
            <UnstyledButton
              key={preset.id}
              className={classes.card}
              data-active={active || undefined}
              aria-pressed={active}
              onClick={() => save({ libredocTheme: preset.id })}
            >
              <div className={classes.preview}>
                <div style={{ background: preset.preview.light }} />
                <div style={{ background: preset.preview.dark }} />
                <span
                  className={classes.accent}
                  style={{ background: preset.preview.accent }}
                >
                  {active && <IconCheck size={14} color="#fff" />}
                </span>
              </div>
              <Text size="sm" ta="center" mt={6} fw={active ? 600 : 400}>
                {t(preset.label)}
              </Text>
            </UnstyledButton>
          );
        })}
      </SimpleGrid>

      <Group mt="md" align="flex-end" gap="sm" wrap="wrap">
        <ColorInput
          eyeDropperButtonProps={{ "aria-label": t("Pick a color from the screen") }}
          label={t("Custom accent color")}
          description={t("Overrides the accent color of the theme.")}
          placeholder={t("Theme color")}
          format="hex"
          swatches={ACCENT_SWATCHES}
          swatchesPerRow={10}
          value={accentDraft}
          onChange={setAccentDraft}
          onChangeEnd={applyAccent}
          onBlur={() => applyAccent(accentDraft)}
          w={260}
        />
        {choice.accent && (
          <Button
            variant="default"
            onClick={() => {
              setAccentDraft("");
              save({ libredocAccent: "" });
            }}
          >
            {t("Use theme color")}
          </Button>
        )}
      </Group>
    </Box>
  );
}
