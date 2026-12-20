// LibreDoc (AGPL-3.0).
import { useEffect, useState } from "react";
import { ActionIcon, Button, Checkbox, Group, Progress, Stack, Text, TextInput } from "@mantine/core";
import { modals } from "@mantine/modals";
import { IconPlus, IconTrash } from "@tabler/icons-react";
import { useTranslation } from "react-i18next";
import { IChecklist } from "../../services/base-service";
import { useCardChecklists, useChecklistActions } from "../../queries/card-query";

type Actions = ReturnType<typeof useChecklistActions>;

export function ChecklistsSection({ pageId, rowId, editable }: { pageId: string; rowId: string; editable: boolean }) {
  const { t } = useTranslation();
  const { data: lists = [] } = useCardChecklists(pageId, rowId);
  const actions = useChecklistActions(pageId, rowId);

  if (lists.length === 0 && !editable) return null;
  return (
    <Stack gap="sm" component="section" aria-label={t("Checklists")}>
      {lists.map((list) => (
        <ChecklistBlock key={list.id} list={list} editable={editable} actions={actions} />
      ))}
      {editable && (
        <Group>
          <Button
            size="xs"
            variant="light"
            color="gray"
            leftSection={<IconPlus size={14} />}
            loading={actions.create.isPending}
            onClick={() => actions.create.mutate(t("Checklist"))}
          >
            {t("Add checklist")}
          </Button>
        </Group>
      )}
    </Stack>
  );
}

function ChecklistBlock({ list, editable, actions }: { list: IChecklist; editable: boolean; actions: Actions }) {
  const { t } = useTranslation();
  const [title, setTitle] = useState(list.title);
  useEffect(() => setTitle(list.title), [list.title]);
  const [adding, setAdding] = useState("");
  const [editing, setEditing] = useState<{ id: string; text: string } | null>(null);
  const done = list.items.filter((i) => i.done).length;
  const percent = list.items.length ? Math.round((done / list.items.length) * 100) : 0;
  const update = (change: Parameters<Actions["update"]["mutate"]>[0]) => actions.update.mutate(change);

  const saveTitle = () => {
    const next = title.trim();
    if (!next) return setTitle(list.title);
    if (next !== list.title) update({ checklistId: list.id, title: next });
  };
  const addItem = () => {
    const text = adding.trim();
    if (!text) return;
    actions.update.mutate({ checklistId: list.id, addItem: { text } }, { onSuccess: () => setAdding("") });
  };
  const saveItem = () => {
    const e = editing;
    setEditing(null);
    const text = e?.text.trim();
    if (!e || !text || text === list.items.find((i) => i.id === e.id)?.text) return;
    update({ checklistId: list.id, updateItem: { id: e.id, text } });
  };
  const askDelete = () =>
    modals.openConfirmModal({
      title: t("Delete checklist"),
      centered: true,
      children: <Text size="sm">{t("Delete the checklist '{{title}}'?", { title: list.title })}</Text>,
      labels: { confirm: t("Delete"), cancel: t("Cancel") },
      confirmProps: { color: "red" },
      onConfirm: () => actions.remove.mutate(list.id),
    });

  return (
    <Stack gap={6} component="div" role="group" aria-label={list.title}>
      <Group gap="xs" wrap="nowrap">
        {editable ? (
          <TextInput
            variant="unstyled"
            size="sm"
            style={{ flex: 1 }}
            styles={{ input: { fontWeight: 600 } }}
            aria-label={t("Checklist title")}
            maxLength={200}
            value={title}
            onChange={(e) => setTitle(e.currentTarget.value)}
            onBlur={saveTitle}
            onKeyDown={(e) => e.key === "Enter" && (e.currentTarget as HTMLInputElement).blur()}
          />
        ) : (
          <Text size="sm" fw={600} style={{ flex: 1 }}>
            {list.title}
          </Text>
        )}
        <Text size="xs" c="dimmed" aria-label={t("{{done}} of {{total}} done", { done, total: list.items.length })}>
          {done}/{list.items.length}
        </Text>
        {editable && (
          <ActionIcon size="sm" variant="subtle" color="red" aria-label={t("Delete checklist")} onClick={askDelete}>
            <IconTrash size={14} />
          </ActionIcon>
        )}
      </Group>
      {list.items.length > 0 && <Progress value={percent} size="sm" aria-hidden color={percent === 100 ? "green" : "blue"} />}

      <Stack gap={4} component="ul" m={0} p={0} style={{ listStyle: "none" }}>
        {list.items.map((item) => (
          <li key={item.id}>
            <Group gap="xs" wrap="nowrap" align="center">
              <Checkbox
                size="xs"
                checked={item.done}
                disabled={!editable}
                aria-label={item.text}
                onChange={(e) => update({ checklistId: list.id, updateItem: { id: item.id, done: e.currentTarget.checked } })}
              />
              {editing?.id === item.id ? (
                <TextInput
                  size="xs"
                  autoFocus
                  style={{ flex: 1 }}
                  aria-label={t("Edit item")}
                  maxLength={300}
                  value={editing.text}
                  onChange={(e) => setEditing({ id: item.id, text: e.currentTarget.value })}
                  onBlur={saveItem}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") saveItem();
                    if (e.key === "Escape") setEditing(null);
                  }}
                />
              ) : editable ? (
                <Text
                  size="sm"
                  style={{ flex: 1, cursor: "text", textDecoration: item.done ? "line-through" : undefined, overflowWrap: "anywhere" }}
                  c={item.done ? "dimmed" : undefined}
                  onClick={() => setEditing({ id: item.id, text: item.text })}
                >
                  {item.text}
                </Text>
              ) : (
                <Text size="sm" style={{ flex: 1, textDecoration: item.done ? "line-through" : undefined, overflowWrap: "anywhere" }} c={item.done ? "dimmed" : undefined}>
                  {item.text}
                </Text>
              )}
              {editable && (
                <ActionIcon
                  size="sm"
                  variant="subtle"
                  color="gray"
                  aria-label={t("Delete item {{text}}", { text: item.text })}
                  onClick={() => update({ checklistId: list.id, deleteItemId: item.id })}
                >
                  <IconTrash size={13} />
                </ActionIcon>
              )}
            </Group>
          </li>
        ))}
      </Stack>

      {editable && (
        <Group gap={6} wrap="nowrap">
          <TextInput
            size="xs"
            style={{ flex: 1 }}
            aria-label={t("Add an item")}
            placeholder={t("Add an item")}
            maxLength={300}
            value={adding}
            onChange={(e) => setAdding(e.currentTarget.value)}
            onKeyDown={(e) => e.key === "Enter" && addItem()}
          />
          <Button size="xs" variant="default" disabled={!adding.trim()} onClick={addItem}>
            {t("Add")}
          </Button>
        </Group>
      )}
    </Stack>
  );
}
