// LibreDoc (AGPL-3.0).
import api from "@/lib/api-client";
import type { AiChat, AiChatStreamEvent, ChatInfo } from "../types/ai-chat.types";

export async function listChats(): Promise<AiChat[]> {
  const res = await api.post<{ items: AiChat[] }>("/ai/chats", { limit: 100 });
  return res.data.items;
}

export async function getChatInfo(chatId: string): Promise<ChatInfo> {
  const res = await api.post<ChatInfo>("/ai/chats/info", { chatId });
  return res.data;
}

export async function renameChat(chatId: string, title: string): Promise<void> {
  await api.post("/ai/chats/update", { chatId, title });
}

export async function deleteChat(chatId: string): Promise<void> {
  await api.post("/ai/chats/delete", { chatId });
}

export type SendParams = {
  chatId?: string;
  content: string;
  contextPageId?: string;
};

export function parseStreamLines(buffer: string): { events: (AiChatStreamEvent | "done")[]; rest: string } {
  const lines = buffer.split("\n");
  const rest = lines.pop() ?? "";
  const events: (AiChatStreamEvent | "done")[] = [];
  for (const raw of lines) {
    const line = raw.trim();
    if (!line.startsWith("data:")) continue;
    const payload = line.slice(5).trim();
    if (payload === "[DONE]") {
      events.push("done");
      continue;
    }
    try {
      const ev = JSON.parse(payload);
      if (ev && typeof ev.type === "string") events.push(ev as AiChatStreamEvent);
    } catch {
    }
  }
  return { events, rest };
}

export async function sendChatMessage(
  params: SendParams,
  onEvent: (event: AiChatStreamEvent) => void,
  signal?: AbortSignal,
): Promise<void> {
  const res = await fetch("/api/ai/chats/send", {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(params),
    signal,
  });
  if (!res.ok || !res.body) {
    let message = res.status === 429 ? "Too many requests. Please wait a moment." : `HTTP ${res.status}`;
    try {
      const body = await res.json();
      if (body?.message) message = body.message;
    } catch {
    }
    throw new Error(Array.isArray(message) ? message.join(", ") : message);
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const parsed = parseStreamLines(buffer);
    buffer = parsed.rest;
    for (const ev of parsed.events) {
      if (ev === "done") return;
      onEvent(ev);
    }
  }
}
