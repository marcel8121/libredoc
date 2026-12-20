// LibreDoc (AGPL-3.0).
import { modals } from "@mantine/modals";
import { Text } from "@mantine/core";
import type { TFunction } from "i18next";

export function confirmDeleteRow(t: TFunction, onConfirm: () => void) {
  modals.openConfirmModal({
    title: t("Delete row"),
    centered: true,
    children: (
      <Text size="sm">{t("Delete this row? Its comments, checklists and attachments are deleted with it. This action cannot be undone.")}</Text>
    ),
    labels: { confirm: t("Delete"), cancel: t("Cancel") },
    confirmProps: { color: "red" },
    onConfirm,
  });
}
