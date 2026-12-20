// LibreDoc (AGPL-3.0). Derived from LT4-Docs (https://github.com/Lolotron4/LT4-Docs_a_Docmost-Fork, AGPL-3.0).
import { useEffect, useMemo } from "react";
import { ActionIcon, Group, Menu, Paper, Select, Text, Tooltip } from "@mantine/core";
import {
  IconPlayerPauseFilled,
  IconPlayerPlayFilled,
  IconPlayerStopFilled,
  IconPlayerTrackNextFilled,
  IconPlayerTrackPrevFilled,
  IconVolume,
} from "@tabler/icons-react";
import { useTranslation } from "react-i18next";
import { readAloud, useReadAloud, useVoices } from "./speech";
import classes from "./read-aloud.module.css";

export const READ_ALOUD_RATES = [0.5, 0.75, 0.9, 1, 1.15, 1.3, 1.5, 2];

const langName = (lang: string, locale: string) => {
  try {
    const dn = new (Intl as any).DisplayNames([locale], { type: "language" });
    return dn.of(lang.replace("_", "-")) || lang;
  } catch {
    return lang;
  }
};

export function VoiceSelect({ size = "xs", w = 230 }: { size?: "xs" | "sm"; w?: number }) {
  const { t, i18n } = useTranslation();
  const voices = useVoices();
  const state = useReadAloud();
  const locale = i18n.resolvedLanguage || "de-DE";
  const data = useMemo(() => {
    const groups = new Map<string, { value: string; label: string }[]>();
    for (const v of voices) {
      const g = langName(v.lang, locale);
      if (!groups.has(g)) groups.set(g, []);
      groups.get(g)!.push({ value: v.voiceURI, label: v.name });
    }
    const ui = langName(locale, locale);
    return [...groups.entries()]
      .sort(([a], [b]) => (a === ui ? -1 : b === ui ? 1 : a.localeCompare(b, locale)))
      .map(([group, items]) => ({ group, items }));
  }, [voices, locale]);
  return (
    <Select
      size={size}
      w={w}
      searchable
      clearable
      placeholder={t("Automatic voice")}
      aria-label={t("Voice")}
      data={data}
      value={state.voiceURI && voices.some((v) => v.voiceURI === state.voiceURI) ? state.voiceURI : null}
      onChange={(v) => readAloud.setVoice(v)}
      nothingFoundMessage={t("No voices found")}
      comboboxProps={{ withinPortal: true, zIndex: 400 }}
      maxDropdownHeight={300}
    />
  );
}

export default function ReadAloudBar() {
  const { t } = useTranslation();
  const s = useReadAloud();

  useEffect(() => {
    if (s.status === "idle") return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") readAloud.stop();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [s.status]);
  useEffect(() => () => readAloud.stop(), []);

  if (s.status === "idle") return null;

  return (
    <Paper className={classes.bar} shadow="lg" radius="xl" withBorder role="region" aria-label={t("Read aloud")}>
      <Group gap={4} wrap="nowrap">
        <IconVolume size={18} className={classes.barIcon} />
        <Tooltip label={t("Previous sentence")} withArrow>
          <ActionIcon variant="subtle" color="gray" onClick={() => readAloud.jump(-1)} aria-label={t("Previous sentence")}>
            <IconPlayerTrackPrevFilled size={16} />
          </ActionIcon>
        </Tooltip>
        <Tooltip label={s.status === "playing" ? t("Pause") : t("Continue")} withArrow>
          <ActionIcon
            variant="filled"
            radius="xl"
            size="lg"
            onClick={() => readAloud.toggle()}
            aria-label={s.status === "playing" ? t("Pause") : t("Continue")}
          >
            {s.status === "playing" ? <IconPlayerPauseFilled size={18} /> : <IconPlayerPlayFilled size={18} />}
          </ActionIcon>
        </Tooltip>
        <Tooltip label={t("Next sentence")} withArrow>
          <ActionIcon variant="subtle" color="gray" onClick={() => readAloud.jump(1)} aria-label={t("Next sentence")}>
            <IconPlayerTrackNextFilled size={16} />
          </ActionIcon>
        </Tooltip>
        <Tooltip label={t("Stop reading")} withArrow>
          <ActionIcon variant="subtle" color="gray" onClick={() => readAloud.stop()} aria-label={t("Stop reading")}>
            <IconPlayerStopFilled size={16} />
          </ActionIcon>
        </Tooltip>
        <Text size="xs" c="dimmed" className={classes.counter}>
          {s.index + 1} / {s.total}
        </Text>
        <Menu position="top" withinPortal zIndex={400}>
          <Menu.Target>
            <Tooltip label={t("Speed")} withArrow>
              <ActionIcon variant="subtle" color="gray" w="auto" px={6} aria-label={t("Speed")}>
                <Text size="xs" fw={600}>
                  {String(s.rate).replace(".", ",")}×
                </Text>
              </ActionIcon>
            </Tooltip>
          </Menu.Target>
          <Menu.Dropdown>
            {READ_ALOUD_RATES.map((r) => (
              <Menu.Item key={r} onClick={() => readAloud.setRate(r)} fw={r === s.rate ? 700 : undefined}>
                {String(r).replace(".", ",")}×
              </Menu.Item>
            ))}
          </Menu.Dropdown>
        </Menu>
        <div className={classes.voiceSelect}>
          <VoiceSelect />
        </div>
      </Group>
    </Paper>
  );
}
