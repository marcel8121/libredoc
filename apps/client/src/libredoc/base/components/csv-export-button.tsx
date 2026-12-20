// LibreDoc (AGPL-3.0).
import { ActionIcon, Menu, Tooltip } from "@mantine/core";
import { IconDownload } from "@tabler/icons-react";
import { notifications } from "@mantine/notifications";
import { useTranslation } from "react-i18next";
import { useExportDisabled } from "@/libredoc/security/hooks/use-export-disabled";
import { CsvDelimiter, csvFileName, exportBaseCsv, saveBlob } from "../services/csv-service";

function blobText(blob: Blob): Promise<string> {
  if (typeof blob.text === "function") return blob.text();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ""));
    reader.onerror = () => reject(reader.error);
    reader.readAsText(blob);
  });
}

interface Props {
  pageId: string;
  spaceId: string;
  title?: string | null;
}

export function CsvExportButton({ pageId, spaceId, title }: Props) {
  const { t } = useTranslation();
  const { exportDisabled, exportDisabledLabel } = useExportDisabled(spaceId);

  const run = async (delimiter: CsvDelimiter) => {
    try {
      saveBlob(await exportBaseCsv(pageId, delimiter), csvFileName(title));
    } catch (err: any) {
      let message = t("Export failed");
      try {
        const body = err?.response?.data instanceof Blob ? JSON.parse(await blobText(err.response.data)) : err?.response?.data;
        if (body?.message) message = Array.isArray(body.message) ? body.message[0] : body.message;
      } catch {
      }
      notifications.show({ color: "red", message: t(message) });
    }
  };

  return (
    <Menu position="bottom-end" withinPortal disabled={exportDisabled}>
      <Tooltip label={exportDisabledLabel ?? t("Export as CSV")}>
        <Menu.Target>
          <ActionIcon
            variant="subtle"
            color="gray"
            aria-label={t("Export as CSV")}
            data-disabled={exportDisabled || undefined}
            aria-disabled={exportDisabled || undefined}
          >
            <IconDownload size={16} />
          </ActionIcon>
        </Menu.Target>
      </Tooltip>
      <Menu.Dropdown>
        <Menu.Label>{t("Export as CSV")}</Menu.Label>
        <Menu.Item onClick={() => run("semicolon")}>{t("Semicolon-separated (Excel, German)")}</Menu.Item>
        <Menu.Item onClick={() => run("comma")}>{t("Comma-separated")}</Menu.Item>
      </Menu.Dropdown>
    </Menu>
  );
}
