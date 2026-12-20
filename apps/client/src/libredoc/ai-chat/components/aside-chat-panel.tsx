// LibreDoc (AGPL-3.0).
import { useMatch } from "react-router-dom";
import { useAtom } from "jotai";
import { ActionIcon, Group, Title, Tooltip } from "@mantine/core";
import { IconPlus, IconX } from "@tabler/icons-react";
import { useTranslation } from "react-i18next";
import { asideStateAtom } from "@/components/layouts/global/hooks/atoms/sidebar-atom.ts";
import { extractPageSlugId } from "@/lib/utils";
import { useChatStream } from "../hooks/use-chat-stream";
import ChatInput from "./chat-input";
import ChatMessageList from "./chat-message-list";
import classes from "../styles/ai-chat.module.css";

export default function AsideChatPanel() {
  const { t } = useTranslation();
  const [, setAsideState] = useAtom(asideStateAtom);
  const match = useMatch("/s/:spaceSlug/p/:pageSlug");
  const contextPageId = match?.params.pageSlug ? extractPageSlugId(match.params.pageSlug) : undefined;
  const { messages, streamingContent, streamingSources, isStreaming, error, sendMessage, stopGeneration, startNew } = useChatStream({
    contextPageId,
  });

  return (
    <div className={classes.aside} data-aside-chat>
      <Group justify="space-between" wrap="nowrap" className={classes.asideHeader}>
        <Title order={2} size="h6" fw={500}>
          {t("AI Chat")}
        </Title>
        <Group gap={4} wrap="nowrap">
          <Tooltip label={t("New chat")} withArrow>
            <ActionIcon variant="subtle" color="gray" onClick={startNew} aria-label={t("New chat")} disabled={messages.length === 0 && !isStreaming}>
              <IconPlus size={18} />
            </ActionIcon>
          </Tooltip>
          <Tooltip label={t("Close")} withArrow>
            <ActionIcon variant="subtle" color="gray" onClick={() => setAsideState((s) => ({ ...s, isAsideOpen: false }))} aria-label={t("Close")}>
              <IconX size={18} />
            </ActionIcon>
          </Tooltip>
        </Group>
      </Group>

      {messages.length === 0 && !isStreaming ? (
        <p className={classes.emptyHint} style={{ textAlign: "left" }}>
          {t("Ask about this page or about anything in your wiki. Answers come only from pages you may read.")}
        </p>
      ) : (
        <ChatMessageList
          className={classes.asideMessages}
          messages={messages}
          isStreaming={isStreaming}
          streamingContent={streamingContent}
          streamingSources={streamingSources}
        />
      )}
      {error && (
        <div className={classes.error} role="alert">
          {error}
        </div>
      )}
      <ChatInput isStreaming={isStreaming} onSend={sendMessage} onStop={stopGeneration} autofocus={false} placeholder={t("Ask about this page")} />
    </div>
  );
}
