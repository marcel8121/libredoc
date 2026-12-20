// LibreDoc (AGPL-3.0). Derived from LT4-Docs (https://github.com/Lolotron4/LT4-Docs_a_Docmost-Fork, AGPL-3.0).
import { useEffect } from "react";
import { ActionIcon, Menu, Tooltip } from "@mantine/core";
import { IconVolume } from "@tabler/icons-react";
import { notifications } from "@mantine/notifications";
import { useTranslation } from "react-i18next";
import type { Editor } from "@tiptap/core";
import ReadAloudBar from "./read-aloud-bar";
import { attachReadAloudHighlight } from "./read-aloud-highlight";
import { readAloudEditor } from "./read-aloud";
import { readAloud, ttsSupported, useReadAloud } from "./speech";

function useStartReading() {
  const { t, i18n } = useTranslation();
  return (editor: Editor | null | undefined, opts: { title?: string | null; selectionOnly?: boolean }) => {
    const result = readAloudEditor(editor, { ...opts, uiLang: i18n.resolvedLanguage });
    if (result === "no-local-voice") {
      notifications.show({
        color: "orange",
        message: t(
          "No voice installed on this device is available for this language. Online voices are not used because they send the text to the browser vendor.",
        ),
      });
    } else if (result === "unsupported") {
      notifications.show({
        color: "orange",
        message: t("This browser cannot read text aloud. Try a current Chrome, Edge, Firefox or Safari."),
      });
    } else if (result === "empty") {
      notifications.show({ message: t("There is no text to read aloud.") });
    }
  };
}

export function ReadAloudMenuItem({ editor, title }: { editor: Editor | null | undefined; title?: string | null }) {
  const { t } = useTranslation();
  const start = useStartReading();
  const s = useReadAloud();
  if (!ttsSupported()) return null;
  return (
    <Menu.Item
      leftSection={<IconVolume size={16} />}
      onClick={() => (s.status !== "idle" ? readAloud.stop() : start(editor, { title }))}
    >
      {s.status !== "idle" ? t("Stop reading") : t("Read page aloud")}
    </Menu.Item>
  );
}

export function ReadAloudSelectionButton({
  editor,
  className,
  radius,
  size = "lg",
}: {
  editor: Editor | null | undefined;
  className?: string;
  radius?: string;
  size?: "md" | "lg";
}) {
  const { t } = useTranslation();
  const start = useStartReading();
  if (!ttsSupported()) return null;
  return (
    <Tooltip label={t("Read selection aloud")} withArrow withinPortal={false}>
      <ActionIcon
        variant="default"
        size={size}
        radius={radius}
        className={className}
        aria-label={t("Read selection aloud")}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => start(editor, { selectionOnly: true })}
      >
        <IconVolume size={16} stroke={2} />
      </ActionIcon>
    </Tooltip>
  );
}

export function ReadAloudHost({ editor }: { editor: Editor | null | undefined }) {
  useEffect(() => {
    if (!editor) return;
    return attachReadAloudHighlight(editor);
  }, [editor]);
  useEffect(() => () => readAloud.stop(), [editor]);
  return <ReadAloudBar />;
}
