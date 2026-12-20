// LibreDoc (AGPL-3.0).
import { useEffect, useRef } from "react";
import { useLocation, useNavigate, useParams } from "react-router-dom";
import { useChatInfoQuery } from "../queries/ai-chat-query";
import { useChatStream } from "../hooks/use-chat-stream";
import ChatMessageList from "./chat-message-list";
import ChatEmptyState from "./chat-empty-state";
import ChatInput from "./chat-input";
import classes from "../styles/ai-chat.module.css";

export default function AiChatLayout() {
  const { chatId } = useParams<{ chatId: string }>();
  const location = useLocation();
  const navigate = useNavigate();
  const info = useChatInfoQuery(chatId);

  const { messages, streamingContent, streamingSources, isStreaming, error, sendMessage, stopGeneration, hydrateFromServer } =
    useChatStream({
      chatId,
      onChatCreated: (id) => navigate(`/ai/chat/${id}`, { replace: true }),
    });

  useEffect(() => {
    if (chatId && info.isError) navigate("/ai", { replace: true });
  }, [chatId, info.isError, navigate]);

  useEffect(() => {
    if (chatId && info.data) hydrateFromServer(chatId, info.data.messages);
  }, [chatId, info.data, hydrateFromServer]);

  const autoSent = useRef(false);
  useEffect(() => {
    if (autoSent.current || chatId) return;
    const state = location.state as { initialContent?: string } | null;
    if (!state?.initialContent?.trim()) return;
    autoSent.current = true;
    sendMessage(state.initialContent);
    navigate(location.pathname, { replace: true, state: null });
  }, [chatId, location, navigate, sendMessage]);

  if (chatId && info.isError) return null;

  const hasMessages = messages.length > 0 || isStreaming || !!chatId;

  return (
    <div className={classes.main}>
      {hasMessages ? (
        <>
          <ChatMessageList
            messages={messages}
            isStreaming={isStreaming}
            streamingContent={streamingContent}
            streamingSources={streamingSources}
          />
          {error && (
            <div className={classes.error} role="alert">
              {error}
            </div>
          )}
          <div className={classes.inputArea}>
            <ChatInput isStreaming={isStreaming} onSend={sendMessage} onStop={stopGeneration} />
          </div>
        </>
      ) : (
        <ChatEmptyState isStreaming={isStreaming} onSend={sendMessage} onStop={stopGeneration} />
      )}
    </div>
  );
}
