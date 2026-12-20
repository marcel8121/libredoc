// LibreDoc (AGPL-3.0).
import { useRef } from "react";
import { useAtomValue } from "jotai";
import { ActionIcon, Anchor, Button, Group, Stack, Text } from "@mantine/core";
import { modals } from "@mantine/modals";
import { IconFile, IconPaperclip, IconTrash } from "@tabler/icons-react";
import { useTranslation } from "react-i18next";
import { currentUserAtom } from "@/features/user/atoms/current-user-atom";
import { formatBytes } from "@/lib/utils";
import { timeAgo } from "@/lib/time";
import { ICardFile } from "../../services/base-service";
import { useCardFiles, useFileActions } from "../../queries/card-query";

export const formatFileSize = (bytes: number): string => (bytes < 1024 ? `${Math.max(0, Math.round(bytes))} B` : formatBytes(bytes));

const PREVIEW_EXT = new Set([".png", ".jpg", ".jpeg", ".webp", ".gif"]);

interface Props {
  pageId: string;
  rowId: string;
  editable: boolean;
}

export function FilesSection({ pageId, rowId, editable }: Props) {
  const { t } = useTranslation();
  const me = useAtomValue(currentUserAtom)?.user?.id;
  const { data: files = [] } = useCardFiles(pageId, rowId);
  const actions = useFileActions(pageId, rowId);
  const input = useRef<HTMLInputElement>(null);

  if (files.length === 0 && !editable) return null;

  const pick = (list: FileList | null) => {
    const chosen = Array.from(list ?? []);
    if (input.current) input.current.value = "";
    chosen.reduce((p, f) => p.then(() => actions.upload.mutateAsync(f).then(undefined, () => undefined)), Promise.resolve());
  };
  const askDelete = (f: ICardFile) =>
    modals.openConfirmModal({
      title: t("Delete file"),
      centered: true,
      children: <Text size="sm">{t("Delete the file '{{name}}'? This action cannot be undone.", { name: f.fileName })}</Text>,
      labels: { confirm: t("Delete"), cancel: t("Cancel") },
      confirmProps: { color: "red" },
      onConfirm: () => actions.remove.mutate(f.id),
    });

  return (
    <Stack gap="xs" component="section" aria-label={t("Attachments")}>
      <Text size="sm" fw={600}>
        {t("Attachments")}
        {files.length > 0 && (
          <Text span c="dimmed" fw={400}>
            {" "}
            ({files.length})
          </Text>
        )}
      </Text>

      <Stack gap={6} component="ul" m={0} p={0} style={{ listStyle: "none" }}>
        {files.map((f) => (
          <li key={f.id}>
            <Group gap="sm" wrap="nowrap">
              {PREVIEW_EXT.has(f.fileExt.toLowerCase()) ? (
                <img src={f.url} alt="" loading="lazy" width={40} height={40} style={{ objectFit: "cover", borderRadius: 4, flexShrink: 0 }} />
              ) : (
                <IconFile size={22} aria-hidden style={{ flexShrink: 0 }} />
              )}
              <div style={{ flex: 1, minWidth: 0 }}>
                <Anchor href={f.url} download={f.fileName} size="sm" fw={500} lineClamp={1} style={{ overflowWrap: "anywhere" }}>
                  {f.fileName}
                </Anchor>
                <Text size="xs" c="dimmed">
                  {formatFileSize(f.fileSize)} · {timeAgo(new Date(f.createdAt))}
                  {f.creator?.name ? ` · ${f.creator.name}` : ""}
                </Text>
              </div>
              {(editable || (!!me && f.creator?.id === me)) && (
                <ActionIcon size="sm" variant="subtle" color="red" aria-label={t("Delete file {{name}}", { name: f.fileName })} onClick={() => askDelete(f)}>
                  <IconTrash size={14} />
                </ActionIcon>
              )}
            </Group>
          </li>
        ))}
      </Stack>

      {editable && (
        <Group>
          <input ref={input} type="file" multiple hidden tabIndex={-1} aria-hidden onChange={(e) => pick(e.currentTarget.files)} />
          <Button
            size="xs"
            variant="light"
            color="gray"
            leftSection={<IconPaperclip size={14} />}
            loading={actions.upload.isPending}
            onClick={() => input.current?.click()}
          >
            {t("Add attachment")}
          </Button>
        </Group>
      )}
    </Stack>
  );
}
