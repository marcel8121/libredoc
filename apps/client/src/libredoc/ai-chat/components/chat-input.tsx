// LibreDoc (AGPL-3.0).
import { useEffect, useRef, useState } from "react";
import { ActionIcon, Tooltip } from "@mantine/core";
import { IconArrowUp, IconPlayerStopFilled } from "@tabler/icons-react";
import { useTranslation } from "react-i18next";
import { useAiChatStatus } from "@/libredoc/ai/hooks/use-ai-allowed";
import classes from "../styles/ai-chat.module.css";

export const CHAT_MAX_LENGTH = 2000;

type Props = {
  isStreaming: boolean;
  onSend: (content: string) => void;
  onStop: () => void;
  placeholder?: string;
  autofocus?: boolean;
  hideDisclaimer?: boolean;
};

export default function ChatInput({ isStreaming, onSend, onStop, placeholder, autofocus = true, hideDisclaimer }: Props) {
  const { t } = useTranslation();
  const status = useAiChatStatus();
  const [value, setValue] = useState("");
  const ref = useRef<HTMLTextAreaElement>(null);
  const composing = useRef(false);

  useEffect(() => {
    if (autofocus) ref.current?.focus();
  }, [autofocus]);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight}px`;
  }, [value]);

  const canSend = value.trim().length > 0 && !isStreaming;
  const send = () => {
    if (!canSend) return;
    onSend(value.trim());
    setValue("");
  };

  const notice =
    status?.notice ||
    (status?.level === "external"
      ? t("Excerpts of pages you may read are sent to an external AI service. Answers can be wrong, check important facts.")
      : t("Excerpts of pages you may read are sent to the AI service of your organization. Answers can be wrong, check important facts."));

  return (
    <div>
      <div className={classes.inputWrapper}>
        <textarea
          ref={ref}
          className={classes.textarea}
          rows={1}
          value={value}
          maxLength={CHAT_MAX_LENGTH}
          placeholder={placeholder ?? t("Ask a question about your wiki")}
          aria-label={t("Your question")}
          onChange={(e) => setValue(e.currentTarget.value)}
          onCompositionStart={() => (composing.current = true)}
          onCompositionEnd={() => (composing.current = false)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !composing.current && !e.nativeEvent.isComposing) {
              e.preventDefault();
              send();
            }
          }}
        />
        {isStreaming ? (
          <Tooltip label={t("Stop")} withArrow>
            <ActionIcon size="lg" radius="xl" color="dark" aria-label={t("Stop")} onClick={onStop}>
              <IconPlayerStopFilled size={16} />
            </ActionIcon>
          </Tooltip>
        ) : (
          <Tooltip label={t("Send")} withArrow>
            <ActionIcon size="lg" radius="xl" color="dark" aria-label={t("Send")} disabled={!canSend} onClick={send}>
              <IconArrowUp size={18} />
            </ActionIcon>
          </Tooltip>
        )}
      </div>
      {!hideDisclaimer && <div className={classes.disclaimer}>{notice}</div>}
    </div>
  );
}
