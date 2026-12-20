// LibreDoc (AGPL-3.0).
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { notifications } from "@mantine/notifications";
import { useTranslation } from "react-i18next";
import * as svc from "../services/base-service";

export const cardSummaryKey = (pageId: string) => ["base-card-summary", pageId];
export const commentsKey = (pageId: string, rowId: string) => ["base-card-comments", pageId, rowId];

const REFRESH_MS = 15_000;

export function useCardSummary(pageId: string) {
  return useQuery({
    queryKey: cardSummaryKey(pageId),
    queryFn: async () => (await svc.getCardSummary(pageId)).items,
    enabled: !!pageId,
    refetchInterval: REFRESH_MS,
  });
}

export function useCardComments(pageId: string, rowId: string | undefined) {
  return useQuery({
    queryKey: commentsKey(pageId, rowId ?? ""),
    queryFn: async () => (await svc.getCardComments(pageId, rowId!)).items,
    enabled: !!pageId && !!rowId,
    refetchInterval: REFRESH_MS,
  });
}

export function useCommentActions(pageId: string, rowId: string) {
  const queryClient = useQueryClient();
  const { t } = useTranslation();
  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: commentsKey(pageId, rowId) });
    queryClient.invalidateQueries({ queryKey: cardSummaryKey(pageId) });
  };
  const onError = (err: any) => {
    const m = err?.response?.data?.message;
    notifications.show({ color: "red", message: t(Array.isArray(m) ? m[0] : (m ?? "Error")) });
    refresh();
  };
  return {
    create: useMutation({ mutationFn: (content: string) => svc.createCardComment(pageId, rowId, content), onSuccess: refresh, onError }),
    update: useMutation({
      mutationFn: (v: { commentId: string; content: string }) => svc.updateCardComment(pageId, v.commentId, v.content),
      onSuccess: refresh,
      onError,
    }),
    remove: useMutation({ mutationFn: (commentId: string) => svc.deleteCardComment(pageId, commentId), onSuccess: refresh, onError }),
  };
}

export const checklistsKey = (pageId: string, rowId: string) => ["base-card-checklists", pageId, rowId];

export function useCardChecklists(pageId: string, rowId: string | undefined) {
  return useQuery({
    queryKey: checklistsKey(pageId, rowId ?? ""),
    queryFn: async () => (await svc.getCardChecklists(pageId, rowId!)).items,
    enabled: !!pageId && !!rowId,
    refetchInterval: REFRESH_MS,
  });
}

export function useChecklistActions(pageId: string, rowId: string) {
  const queryClient = useQueryClient();
  const { t } = useTranslation();
  const key = checklistsKey(pageId, rowId);
  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: key });
    queryClient.invalidateQueries({ queryKey: cardSummaryKey(pageId) });
  };
  const onError = (err: any) => {
    const m = err?.response?.data?.message;
    notifications.show({ color: "red", message: t(Array.isArray(m) ? m[0] : (m ?? "Error")) });
    refresh();
  };
  const put = (saved: svc.IChecklist) =>
    queryClient.setQueryData<svc.IChecklist[]>(key, (old) => (old ?? []).map((c) => (c.id === saved.id ? saved : c)));
  return {
    create: useMutation({
      mutationFn: (title?: string) => svc.createCardChecklist(pageId, rowId, title),
      onSuccess: (created) => {
        queryClient.setQueryData<svc.IChecklist[]>(key, (old) => [...(old ?? []), created]);
        refresh();
      },
      onError,
    }),
    update: useMutation({
      mutationFn: (v: { checklistId: string } & svc.IChecklistChange) => {
        const { checklistId, ...change } = v;
        return svc.updateCardChecklist(pageId, checklistId, change);
      },
      onSuccess: (saved) => {
        put(saved);
        queryClient.invalidateQueries({ queryKey: cardSummaryKey(pageId) });
      },
      onError,
    }),
    remove: useMutation({ mutationFn: (checklistId: string) => svc.deleteCardChecklist(pageId, checklistId), onSuccess: refresh, onError }),
  };
}

export const filesKey = (pageId: string, rowId: string) => ["base-card-files", pageId, rowId];

export function useCardFiles(pageId: string, rowId: string | undefined) {
  return useQuery({
    queryKey: filesKey(pageId, rowId ?? ""),
    queryFn: async () => (await svc.getCardFiles(pageId, rowId!)).items,
    enabled: !!pageId && !!rowId,
    refetchInterval: REFRESH_MS,
  });
}

export function useFileActions(pageId: string, rowId: string) {
  const queryClient = useQueryClient();
  const { t } = useTranslation();
  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: filesKey(pageId, rowId) });
    queryClient.invalidateQueries({ queryKey: cardSummaryKey(pageId) });
  };
  const onError = (err: any) => {
    const status = err?.response?.status;
    const m = err?.response?.data?.message;
    notifications.show({
      color: "red",
      message: status === 413 ? t("The file is too large.") : t(Array.isArray(m) ? m[0] : (m ?? "Error")),
    });
    refresh();
  };
  return {
    upload: useMutation({ mutationFn: (file: File) => svc.uploadCardFile(pageId, rowId, file), onSuccess: refresh, onError }),
    remove: useMutation({ mutationFn: (attachmentId: string) => svc.deleteCardFile(pageId, attachmentId), onSuccess: refresh, onError }),
  };
}
