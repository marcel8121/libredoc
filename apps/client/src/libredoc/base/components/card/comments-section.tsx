// LibreDoc (AGPL-3.0).
import { useState } from "react";
import { useAtomValue } from "jotai";
import { ActionIcon, Button, Group, Stack, Text, Textarea } from "@mantine/core";
import { modals } from "@mantine/modals";
import { IconPencil, IconTrash } from "@tabler/icons-react";
import { useTranslation } from "react-i18next";
import { CustomAvatar } from "@/components/ui/custom-avatar";
import { currentUserAtom } from "@/features/user/atoms/current-user-atom";
import { timeAgo } from "@/lib/time";
import { ICardComment } from "../../services/base-service";
import { useCardComments, useCommentActions } from "../../queries/card-query";

interface Props {
  pageId: string;
  rowId: string;
  canComment: boolean;
  canModerate: boolean;
}

export function CommentsSection({ pageId, rowId, canComment, canModerate }: Props) {
  const { t } = useTranslation();
  const me = useAtomValue(currentUserAtom)?.user?.id;
  const { data: comments = [] } = useCardComments(pageId, rowId);
  const actions = useCommentActions(pageId, rowId);
  const [draft, setDraft] = useState("");
  const [editing, setEditing] = useState<{ id: string; text: string } | null>(null);

  const submit = () => {
    const content = draft.trim();
    if (!content || actions.create.isPending) return;
    actions.create.mutate(content, { onSuccess: () => setDraft("") });
  };
  const askDelete = (c: ICardComment) =>
    modals.openConfirmModal({
      title: t("Delete comment"),
      centered: true,
      children: <Text size="sm">{t("Are you sure you want to delete this comment?")}</Text>,
      labels: { confirm: t("Delete"), cancel: t("Cancel") },
      confirmProps: { color: "red" },
      onConfirm: () => actions.remove.mutate(c.id),
    });

  return (
    <Stack gap="xs" component="section" aria-label={t("Comments")}>
      <Text size="sm" fw={600}>
        {t("Comments")}
        {comments.length > 0 && (
          <Text span c="dimmed" fw={400}>
            {" "}
            ({comments.length})
          </Text>
        )}
      </Text>

      {canComment && (
        <Stack gap={6}>
          <Textarea
            aria-label={t("Write a comment")}
            placeholder={t("Write a comment")}
            autosize
            minRows={2}
            maxRows={8}
            maxLength={4000}
            value={draft}
            onChange={(e) => setDraft(e.currentTarget.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
                e.preventDefault();
                submit();
              }
            }}
          />
          {draft.trim() && (
            <Group>
              <Button size="xs" onClick={submit} loading={actions.create.isPending}>
                {t("Save")}
              </Button>
            </Group>
          )}
        </Stack>
      )}

      {comments.length === 0 && !canComment && (
        <Text size="sm" c="dimmed">
          {t("No comments yet.")}
        </Text>
      )}

      <Stack gap="sm" component="ul" m={0} p={0} style={{ listStyle: "none" }}>
        {comments.map((c) => {
          const mine = !!me && c.author?.id === me;
          const isEditing = editing?.id === c.id;
          return (
            <li key={c.id}>
              <Group gap="xs" align="flex-start" wrap="nowrap">
                <CustomAvatar avatarUrl={c.author?.avatarUrl ?? undefined} name={c.author?.name || t("Deleted user")} size={28} />
                <div style={{ flex: 1, minWidth: 0 }}>
                  <Group gap={8} wrap="nowrap">
                    <Text size="sm" fw={600} truncate>
                      {c.author?.name || t("Deleted user")}
                    </Text>
                    <Text size="xs" c="dimmed" component="time" dateTime={c.createdAt} title={new Date(c.createdAt).toLocaleString()}>
                      {timeAgo(new Date(c.createdAt))}
                      {c.updatedAt !== c.createdAt && ` · ${t("edited")}`}
                    </Text>
                    <Group gap={2} ml="auto" wrap="nowrap">
                      {mine && canComment && !isEditing && (
                        <ActionIcon size="sm" variant="subtle" color="gray" aria-label={t("Edit comment")} onClick={() => setEditing({ id: c.id, text: c.content })}>
                          <IconPencil size={14} />
                        </ActionIcon>
                      )}
                      {(mine || canModerate) && (
                        <ActionIcon size="sm" variant="subtle" color="red" aria-label={t("Delete comment")} onClick={() => askDelete(c)}>
                          <IconTrash size={14} />
                        </ActionIcon>
                      )}
                    </Group>
                  </Group>
                  {isEditing ? (
                    <Stack gap={6} mt={4}>
                      <Textarea
                        aria-label={t("Edit comment")}
                        autosize
                        minRows={2}
                        maxLength={4000}
                        value={editing.text}
                        onChange={(e) => setEditing({ id: c.id, text: e.currentTarget.value })}
                        autoFocus
                      />
                      <Group gap={6}>
                        <Button
                          size="xs"
                          disabled={!editing.text.trim()}
                          loading={actions.update.isPending}
                          onClick={() => actions.update.mutate({ commentId: c.id, content: editing.text.trim() }, { onSuccess: () => setEditing(null) })}
                        >
                          {t("Save")}
                        </Button>
                        <Button size="xs" variant="default" onClick={() => setEditing(null)}>
                          {t("Cancel")}
                        </Button>
                      </Group>
                    </Stack>
                  ) : (
                    <Text size="sm" style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>
                      {c.content}
                    </Text>
                  )}
                </div>
              </Group>
            </li>
          );
        })}
      </Stack>
    </Stack>
  );
}
