// LibreDoc (AGPL-3.0).
import { useCallback, useMemo } from "react";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { IconLoader2 } from "@tabler/icons-react";
import CopyTextButton from "@/components/common/copy.tsx";
import { renderAnswerHtml } from "../utils/render-answer";
import ChatSources from "./chat-sources";
import type { AiChatMessage, ChatSource } from "../types/ai-chat.types";
import classes from "../styles/ai-chat.module.css";

type Props = {
  message?: AiChatMessage;
  streaming?: { content: string; sources: ChatSource[] };
};

export default function ChatMessage({ message, streaming }: Props) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const content = streaming ? streaming.content : (message?.content ?? "");
  const sources = streaming ? streaming.sources : (message?.metadata?.sources ?? []);
  const html = useMemo(() => (message?.role === "user" ? "" : renderAnswerHtml(content, sources)), [content, sources, message?.role]);

  const onClick = useCallback(
    (e: React.MouseEvent<HTMLDivElement>) => {
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
      const anchor = (e.target as HTMLElement).closest("a");
      const href = anchor?.getAttribute("href");
      if (href && href.startsWith("/s/")) {
        e.preventDefault();
        navigate(href);
      }
    },
    [navigate],
  );

  if (message?.role === "user") {
    return (
      <div className={classes.userMessage} role="article" aria-label={t("You said:")}>
        <div className={classes.userBubble}>{content}</div>
      </div>
    );
  }

  return (
    <div className={classes.assistantMessage} role="article" aria-label={content ? t("Assistant said:") : undefined}>
      {content && (
        // eslint-disable-next-line react/no-danger -- bereinigt durch renderAnswerHtml
        <div className={classes.answer} onClick={onClick} dangerouslySetInnerHTML={{ __html: html }} />
      )}
      {streaming && !content && (
        <span className={classes.thinking}>
          <IconLoader2 size={16} aria-hidden />
          {t("Searching the wiki and thinking …")}
        </span>
      )}
      {streaming && content && <span className={classes.cursor} aria-hidden />}
      {message?.metadata?.partial && <div className={classes.partial}>{t("The answer was cut off.")}</div>}
      {sources.length > 0 && <ChatSources sources={sources} />}
      {!streaming && content && (
        <div className={classes.messageActions}>
          <CopyTextButton text={content} label={t("Copy assistant response")} />
        </div>
      )}
    </div>
  );
}
