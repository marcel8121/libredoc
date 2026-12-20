// LibreDoc (AGPL-3.0).
import { Menu, Text } from "@mantine/core";
import { IconFileExport } from "@tabler/icons-react";
import { modals } from "@mantine/modals";
import { notifications } from "@mantine/notifications";
import { useTranslation } from "react-i18next";
import { fetchSubjectReport, reportFileName, saveJson } from "./subject-report";

interface Props {
  userId: string;
  name: string;
  deleted?: boolean;
  disabled?: boolean;
}

export function SubjectReportItem({ userId, name, deleted, disabled }: Props) {
  const { t } = useTranslation();
  if (deleted) return null;

  const open = () =>
    modals.openConfirmModal({
      title: t("Subject access report"),
      centered: true,
      children: (
        <Text size="sm">
          {t(
            "A file with the personal data that is stored about {{name}} is created. It contains sensitive data: store it securely and pass it only to the data protection officer or the person concerned. The download is recorded in the audit log.",
            { name },
          )}
        </Text>
      ),
      labels: { confirm: t("Download report"), cancel: t("Cancel") },
      onConfirm: async () => {
        try {
          const report = await fetchSubjectReport(userId);
          saveJson(report, reportFileName(userId));
        } catch (err: any) {
          const m = err?.response?.data?.message;
          notifications.show({ message: t((Array.isArray(m) ? m[0] : m) ?? "Error"), color: "red" });
        }
      },
    });

  return (
    <Menu.Item onClick={open} leftSection={<IconFileExport size={16} />} disabled={disabled}>
      {t("Subject access report")}
    </Menu.Item>
  );
}
