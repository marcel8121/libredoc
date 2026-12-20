// LibreDoc (AGPL-3.0).
import { useEffect, useRef } from "react";
import { VisuallyHidden } from "@mantine/core";
import { useTranslation } from "react-i18next";
import ChatMessage from "./chat-message";
import type { AiChatMessage, ChatSource } from "../types/ai-chat.types";
import classes from "../styles/ai-chat.module.css";

type Props = {
  messages: AiChatMessage[];
  isStreaming: boolean;
  streamingContent: string;
  streamingSources: ChatSource[];
  className?: string;
};

export default function ChatMessageList({ messages, isStreaming, streamingContent, streamingSources, className }: Props) {
  const { t } = useTranslation();
  const ref = useRef<HTMLDivElement>(null);
  const stick = useRef(true);

  useEffect(() => {
    const el = ref.current;
    if (el && stick.current) el.scrollTop = el.scrollHeight;
  }, [messages, streamingContent, isStreaming]);

  const lastAnswer = !isStreaming && messages.length > 0 && messages[messages.length - 1].role === "assistant";

  return (
    <div
      ref={ref}
      className={className ?? classes.messageList}
      aria-busy={isStreaming}
      onScroll={(e) => {
        const el = e.currentTarget;
        stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
      }}
    >
      {messages.map((m) => (
        <ChatMessage key={m.id} message={m} />
      ))}
      {isStreaming && <ChatMessage streaming={{ content: streamingContent, sources: streamingSources }} />}
      <VisuallyHidden role="status" aria-live="polite">
        {isStreaming ? t("The AI is answering …") : lastAnswer ? t("The answer is complete.") : ""}
      </VisuallyHidden>
    </div>
  );
}
