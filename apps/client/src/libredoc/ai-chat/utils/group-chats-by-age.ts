// LibreDoc (AGPL-3.0).
import type { AiChat } from "../types/ai-chat.types";

export type ChatGroup = { key: string; label: string; chats: AiChat[] };

export function groupChatsByAge(chats: AiChat[], t: (key: string) => string, now = new Date()): ChatGroup[] {
  const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const today = startOfDay(now);
  const day = 24 * 60 * 60 * 1000;
  const defs = [
    { key: "today", label: t("Today"), from: today },
    { key: "yesterday", label: t("Yesterday"), from: today - day },
    { key: "week", label: t("Previous 7 days"), from: today - 7 * day },
    { key: "month", label: t("Previous 30 days"), from: today - 30 * day },
    { key: "older", label: t("Older"), from: -Infinity },
  ];
  const groups: ChatGroup[] = defs.map((d) => ({ key: d.key, label: d.label, chats: [] }));
  for (const chat of chats) {
    const at = new Date(chat.updatedAt).getTime();
    const idx = defs.findIndex((d) => at >= d.from);
    groups[idx === -1 ? defs.length - 1 : idx].chats.push(chat);
  }
  return groups.filter((g) => g.chats.length > 0);
}
