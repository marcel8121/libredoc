// LibreDoc (AGPL-3.0).
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { notifications } from "@mantine/notifications";
import { useTranslation } from "react-i18next";
import { deleteChat, getChatInfo, listChats, renameChat } from "../services/ai-chat-service";

export const CHATS_KEY = ["ai-chats"];

export function useChatsQuery(enabled = true) {
  return useQuery({ queryKey: CHATS_KEY, queryFn: listChats, enabled, staleTime: 30_000 });
}

export function useChatInfoQuery(chatId?: string) {
  return useQuery({
    queryKey: ["ai-chat", chatId],
    queryFn: () => getChatInfo(chatId!),
    enabled: !!chatId,
    staleTime: Infinity,
    gcTime: 0,
    retry: false,
  });
}

export function useDeleteChatMutation() {
  const queryClient = useQueryClient();
  const { t } = useTranslation();
  return useMutation({
    mutationFn: (chatId: string) => deleteChat(chatId),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: CHATS_KEY }),
    onError: () => notifications.show({ color: "red", message: t("Could not delete the chat") }),
  });
}

export function useUpdateChatTitleMutation() {
  const queryClient = useQueryClient();
  const { t } = useTranslation();
  return useMutation({
    mutationFn: (vars: { chatId: string; title: string }) => renameChat(vars.chatId, vars.title),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: CHATS_KEY }),
    onError: () => notifications.show({ color: "red", message: t("Could not rename the chat") }),
  });
}
