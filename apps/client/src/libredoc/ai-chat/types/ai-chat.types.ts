// LibreDoc (AGPL-3.0).
export type AiChat = {
  id: string;
  workspaceId: string;
  creatorId: string;
  title: string | null;
  createdAt: string;
  updatedAt: string;
};

export type ChatSource = {
  id: string;
  slugId: string;
  title: string;
  spaceSlug: string;
  icon: string | null;
};

export type AiChatMessage = {
  id: string;
  chatId: string;
  role: "user" | "assistant";
  content: string | null;
  metadata: { sources?: ChatSource[]; partial?: boolean } | null;
  createdAt: string;
};

export type AiChatStreamEvent =
  | { type: "chat_created"; chatId: string }
  | { type: "sources"; sources: ChatSource[] }
  | { type: "content"; text: string }
  | { type: "done"; messageId: string }
  | { type: "error"; message: string; code?: string };

export type ChatInfo = { chat: AiChat; messages: AiChatMessage[] };
