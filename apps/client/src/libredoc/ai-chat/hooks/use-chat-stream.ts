// LibreDoc (AGPL-3.0).
import { useCallback, useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { sendChatMessage } from "../services/ai-chat-service";
import type { AiChatMessage, AiChatStreamEvent, ChatSource } from "../types/ai-chat.types";

type Options = {
  chatId?: string;
  contextPageId?: string;
  onChatCreated?: (chatId: string) => void;
};

export function useChatStream({ chatId, contextPageId, onChatCreated }: Options = {}) {
  const queryClient = useQueryClient();
  const [messages, setMessages] = useState<AiChatMessage[]>([]);
  const [streamingContent, setStreamingContent] = useState("");
  const [streamingSources, setStreamingSources] = useState<ChatSource[]>([]);
  const [isStreaming, setIsStreaming] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const currentChatRef = useRef<string | undefined>(chatId);
  const localChatRef = useRef<string | undefined>(undefined);
  const onCreatedRef = useRef(onChatCreated);
  onCreatedRef.current = onChatCreated;

  const stopGeneration = useCallback(() => abortRef.current?.abort(), []);

  const reset = useCallback(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    localChatRef.current = undefined;
    setMessages([]);
    setStreamingContent("");
    setStreamingSources([]);
    setIsStreaming(false);
    setError(null);
  }, []);

  useEffect(() => {
    if (chatId === currentChatRef.current) return;
    currentChatRef.current = chatId;
    reset();
  }, [chatId, reset]);

  const startNew = useCallback(() => {
    currentChatRef.current = undefined;
    reset();
  }, [reset]);

  useEffect(() => () => abortRef.current?.abort(), []);

  const hydrateFromServer = useCallback((forChatId: string, serverMessages: AiChatMessage[]) => {
    if (localChatRef.current === forChatId) return;
    if (currentChatRef.current !== forChatId) return;
    setMessages(serverMessages);
  }, []);

  const sendMessage = useCallback(
    async (content: string) => {
      const question = content.trim();
      if (!question || abortRef.current) return;

      const controller = new AbortController();
      abortRef.current = controller;
      setError(null);
      setStreamingContent("");
      setStreamingSources([]);
      setIsStreaming(true);
      setMessages((prev) => [
        ...prev,
        {
          id: `local-${Date.now()}`,
          chatId: currentChatRef.current ?? "",
          role: "user",
          content: question,
          metadata: null,
          createdAt: new Date().toISOString(),
        },
      ]);

      let answer = "";
      let sources: ChatSource[] = [];
      let doneId: string | null = null;

      const onEvent = (ev: AiChatStreamEvent) => {
        if (abortRef.current !== controller) return;
        switch (ev.type) {
          case "chat_created":
            currentChatRef.current = ev.chatId;
            localChatRef.current = ev.chatId;
            onCreatedRef.current?.(ev.chatId);
            break;
          case "sources":
            sources = ev.sources;
            setStreamingSources(ev.sources);
            break;
          case "content":
            answer += ev.text;
            setStreamingContent(answer);
            break;
          case "done":
            doneId = ev.messageId;
            break;
          case "error":
            setError(ev.message);
            break;
        }
      };

      try {
        await sendChatMessage(
          { chatId: currentChatRef.current, content: question, contextPageId },
          onEvent,
          controller.signal,
        );
      } catch (err: any) {
        if (!controller.signal.aborted) setError(err?.message || "The AI request failed.");
      } finally {
        if (abortRef.current !== controller) return;
        if (answer.trim()) {
          setMessages((prev) => [
            ...prev,
            {
              id: doneId ?? `local-${Date.now()}-a`,
              chatId: currentChatRef.current ?? "",
              role: "assistant",
              content: answer,
              metadata: { sources },
              createdAt: new Date().toISOString(),
            },
          ]);
        }
        setStreamingContent("");
        setStreamingSources([]);
        setIsStreaming(false);
        abortRef.current = null;
        queryClient.invalidateQueries({ queryKey: ["ai-chats"] });
      }
    },
    [contextPageId, queryClient],
  );

  return {
    messages,
    streamingContent,
    streamingSources,
    isStreaming,
    error,
    sendMessage,
    stopGeneration,
    hydrateFromServer,
    startNew,
  };
}
