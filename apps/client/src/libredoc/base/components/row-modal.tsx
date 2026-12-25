import { useEffect, useRef, useState } from "react";
import { Button, Group, Modal, Stack, Text, Textarea } from "@mantine/core";
import { IconPlus, IconTrash } from "@tabler/icons-react";
import { useTranslation } from "react-i18next";
import { IBaseProperty, IBaseRow } from "../types/base.types";
import { BaseActions } from "../queries/base-query";
import { cellValueOf, labelPropertyOf, labelsOf } from "../base.utils";
import { BaseCell } from "./cells/base-cell";
import { PropertyIcon } from "./cells/property-icon";
import { LabelsSection } from "./card/labels-section";
import { confirmDeleteRow } from "./card/confirm-delete-row";
import { FilesSection } from "./card/files-section";
import { ChecklistsSection } from "./card/checklists-section";
import { CommentsSection } from "./card/comments-section";

interface Props {
  row: IBaseRow | null;
  pageId: string;
  canComment?: boolean;
  spaceId: string;
  properties: IBaseProperty[];
  editable: boolean;
  actions: BaseActions;
  onClose: () => void;
}

function LongTextField({ prop, value, editable, onSave }: { prop: IBaseProperty; value: string; editable: boolean; onSave: (v: string | null) => void }) {
  const { t } = useTranslation();
  const [draft, setDraft] = useState<string | null>(null);
  const text = draft ?? value;
  const save = () => {
    if (draft !== null && draft !== value) onSave(draft.trim() === "" ? null : draft);
    setDraft(null);
  };
  const flush = useRef(save);
  flush.current = save;
  // Closing the card with Escape removes the field without a blur event
  useEffect(() => () => flush.current(), []);
  return (
    <Textarea
      label={prop.name}
      autosize
      minRows={3}
      maxRows={14}
      value={text}
      readOnly={!editable}
      placeholder={editable ? t("Add a more detailed description...") : undefined}
      onChange={(e) => setDraft(e.currentTarget.value)}
      onBlur={save}
    />
  );
}

export function RowModal({ row, pageId, canComment, spaceId, properties, editable, actions, onClose }: Props) {
  const { t } = useTranslation();
  const primary = properties.find((p) => p.isPrimary) ?? properties[0];
  const [titleDraft, setTitleDraft] = useState<string | null>(null);
  const [addingDescription, setAddingDescription] = useState(false);
  useEffect(() => setTitleDraft(null), [row?.id]);
  const currentTitle = row && primary ? String(row.cells[primary.id] ?? "") : "";
  const title = titleDraft ?? currentTitle;

  const longTexts = properties.filter((p) => p.type === "longText" && p.id !== primary?.id);
  const labelProp = labelPropertyOf(properties);
  const fields = properties.filter((p) => p.id !== primary?.id && p.type !== "longText" && p.id !== labelProp?.id);

  const saveTitle = () => {
    if (!row || !primary || titleDraft === null) return;
    if (titleDraft !== currentTitle) actions.updateCells(row.id, { [primary.id]: titleDraft.trim() ? titleDraft : null });
    setTitleDraft(null);
  };

  return (
    <Modal
      opened={!!row}
      onClose={() => {
        saveTitle();
        onClose();
      }}
      size="lg"
      withCloseButton
      title={null}
      padding="lg"
    >
      {row && (
        <Stack gap="md">
          <Textarea
            variant="unstyled"
            autosize
            minRows={1}
            data-autofocus={(editable && !currentTitle) || undefined}
            placeholder={t("Untitled")}
            value={title}
            readOnly={!editable}
            onChange={(e) => setTitleDraft(e.currentTarget.value)}
            onBlur={saveTitle}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                saveTitle();
              }
            }}
            styles={{ input: { fontSize: 26, fontWeight: 700, lineHeight: 1.25 } }}
            aria-label={primary?.name}
          />
          <LabelsSection
            prop={labelProp}
            selected={labelsOf(labelProp, row)}
            editable={editable}
            actions={actions}
            onChange={(ids) => labelProp && actions.updateCells(row.id, { [labelProp.id]: ids.length ? ids : null })}
          />
          {longTexts.map((prop) => (
            <LongTextField
              key={`${row.id}-${prop.id}`}
              prop={prop}
              value={String(cellValueOf(row, prop) ?? "")}
              editable={editable}
              onSave={(v) => actions.updateCells(row.id, { [prop.id]: v })}
            />
          ))}
          {editable && longTexts.length === 0 && (
            <Group>
              <Button
                variant="light"
                color="gray"
                size="xs"
                leftSection={<IconPlus size={14} />}
                disabled={addingDescription}
                onClick={async () => {
                  setAddingDescription(true);
                  try {
                    await actions.addProperty(t("Description"), "longText");
                  } finally {
                    setAddingDescription(false);
                  }
                }}
              >
                {t("Add description")}
              </Button>
            </Group>
          )}
          <Stack gap={2}>
            {fields.map((prop) => (
                <Group key={prop.id} gap="sm" wrap="nowrap" align="flex-start">
                  <Group gap={6} w={170} wrap="nowrap" style={{ flexShrink: 0 }} mt={7} c="dimmed">
                    <PropertyIcon type={prop.type} />
                    <Text size="sm" truncate>
                      {prop.name}
                    </Text>
                  </Group>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <BaseCell
                      prop={prop}
                      spaceId={spaceId}
                      value={cellValueOf(row, prop)}
                      editable={editable}
                      actions={actions}
                      variant="field"
                      onChange={(value) => actions.updateCells(row.id, { [prop.id]: value })}
                    />
                  </div>
                </Group>
              ))}
          </Stack>
          <ChecklistsSection pageId={pageId} rowId={row.id} editable={editable} />
          <FilesSection pageId={pageId} rowId={row.id} editable={editable} />
          <CommentsSection pageId={pageId} rowId={row.id} canComment={canComment ?? editable} canModerate={editable} />
          {editable && (
            <Group justify="flex-end">
              <Button
                variant="subtle"
                color="red"
                size="xs"
                leftSection={<IconTrash size={14} />}
                onClick={() =>
                  confirmDeleteRow(t, () => {
                    actions.deleteRows([row.id]);
                    onClose();
                  })
                }
              >
                {t("Delete row")}
              </Button>
            </Group>
          )}
        </Stack>
      )}
    </Modal>
  );
}
