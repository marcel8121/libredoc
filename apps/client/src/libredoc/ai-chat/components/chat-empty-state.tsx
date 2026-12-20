// LibreDoc (AGPL-3.0).
import { IconSparkles } from "@tabler/icons-react";
import { useTranslation } from "react-i18next";
import ChatInput from "./chat-input";
import classes from "../styles/ai-chat.module.css";

type Props = {
  isStreaming: boolean;
  onSend: (content: string) => void;
  onStop: () => void;
};

export default function ChatEmptyState({ isStreaming, onSend, onStop }: Props) {
  const { t } = useTranslation();
  const suggestions = [
    t("What is documented about onboarding new colleagues?"),
    t("Summarize the most recently updated pages."),
    t("Where can I find the rules for expenses and travel?"),
  ];
  return (
    <div className={classes.emptyState}>
      <IconSparkles size={40} stroke={1.5} className={classes.emptyIcon} aria-hidden />
      <h1 className={classes.emptyTitle}>{t("What would you like to know?")}</h1>
      <p className={classes.emptyHint}>
        {t("Answers come only from pages you may read. They show the pages they are based on.")}
      </p>
      <div className={classes.emptyInput}>
        <ChatInput isStreaming={isStreaming} onSend={onSend} onStop={onStop} />
      </div>
      <ul className={classes.suggestions} aria-label={t("Example questions")}>
        {suggestions.map((s) => (
          <li key={s}>
            <button type="button" className={classes.suggestion} onClick={() => onSend(s)}>
              {s}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
