import { FC } from "react";
import type { Editor } from "@tiptap/react";
import { ActionIcon, Tooltip } from "@mantine/core";
import { IconSparkles } from "@tabler/icons-react";
import { useSetAtom } from "jotai";
import { useTranslation } from "react-i18next";
import { showAiMenuAtom } from "@/features/editor/atoms/editor-atoms";
import { useAiAssistantAllowed } from "@/libredoc/ai/hooks/use-ai-allowed";
import classes from "../fixed-toolbar.module.css";

interface Props {
  editor: Editor | null;
}

/** Opens the AI assistant at the cursor, also without selected text. Hidden unless the assistant is allowed. */
export const AiGroup: FC<Props> = ({ editor }) => {
  const { t } = useTranslation();
  const allowed = useAiAssistantAllowed();
  const setOpen = useSetAtom(showAiMenuAtom);

  if (!allowed) return null;

  return (
    <>
      <div className={classes.divider} />
      <Tooltip label={t("AI assistant")} withArrow>
        <ActionIcon
          variant="subtle"
          color="dark"
          size="md"
          aria-label={t("AI assistant")}
          disabled={!editor}
          onClick={() => setOpen(true)}
        >
          <IconSparkles size={16} />
        </ActionIcon>
      </Tooltip>
    </>
  );
};
