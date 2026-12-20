// LibreDoc (AGPL-3.0).
import { useRef } from "react";
import { Button, FileButton } from "@mantine/core";
import { IconCheck, IconFileTypeCsv, IconX } from "@tabler/icons-react";
import { notifications } from "@mantine/notifications";
import { useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { useSpaceQuery } from "@/features/space/queries/space-query.ts";
import { useQueryEmit } from "@/features/websocket/use-query-emit.ts";
import { buildPageUrl } from "@/features/page/page.utils.ts";
import { formatBytes } from "@/lib";
import { CSV_MAX_BYTES, importBaseCsv } from "../services/csv-service";

interface Props {
  spaceId: string;
  onClose: () => void;
}

export function CsvImportButton({ spaceId, onClose }: Props) {
  const { t } = useTranslation();
  const resetRef = useRef<() => void>(null);
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const emit = useQueryEmit();
  const { data: space } = useSpaceQuery(spaceId);

  const upload = async (file: File | null) => {
    if (!file) return;
    if (file.size > CSV_MAX_BYTES) {
      notifications.show({
        color: "red",
        message: t("File exceeds the {{limit}} import limit", { limit: formatBytes(CSV_MAX_BYTES) }),
      });
      resetRef.current?.();
      return;
    }
    onClose();
    const id = notifications.show({
      title: t("Importing CSV"),
      message: t("Please don't close this tab."),
      loading: true,
      autoClose: false,
      withCloseButton: false,
    });
    try {
      const res = await importBaseCsv(file, { spaceId });
      const notes: string[] = [];
      if (res.truncatedRows) notes.push(t("Only the first 5,000 rows were imported."));
      if (res.truncatedColumns) notes.push(t("Only the first 100 columns were imported."));
      if (res.skippedRows > 0) notes.push(t("{{count}} very large rows were skipped.", { count: res.skippedRows }));
      notifications.update({
        id,
        color: "teal",
        icon: <IconCheck size={18} />,
        title: t("CSV imported"),
        message: [t("{{rows}} rows, {{columns}} columns.", { rows: res.rows, columns: res.columns }), ...notes].join(" "),
        loading: false,
        autoClose: notes.length ? 10000 : 5000,
        withCloseButton: true,
      });
      await queryClient.refetchQueries({ queryKey: ["root-sidebar-pages", spaceId] });
      setTimeout(() => emit({ operation: "refetchRootTreeNodeEvent", spaceId }), 50);
      if (space?.slug) navigate(buildPageUrl(space.slug, res.slugId, file.name.replace(/\.[^.]*$/, "")));
    } catch (err: any) {
      const m = err?.response?.data?.message;
      notifications.update({
        id,
        color: "red",
        icon: <IconX size={18} />,
        title: t("Import failed"),
        message: t((Array.isArray(m) ? m[0] : m) ?? "Unable to import the file."),
        loading: false,
        autoClose: 8000,
        withCloseButton: true,
      });
    } finally {
      resetRef.current?.();
    }
  };

  return (
    <FileButton
      onChange={upload}
      accept=".csv,.txt,text/csv"
      resetRef={resetRef}
      inputProps={{ "aria-label": t("Choose {{format}} file", { format: "CSV" }) }}
    >
      {(props) => (
        <Button justify="start" variant="default" leftSection={<IconFileTypeCsv size={18} />} {...props}>
          {t("CSV (new database)")}
        </Button>
      )}
    </FileButton>
  );
}
