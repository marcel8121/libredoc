// LibreDoc (AGPL-3.0). Derived from LT4-Docs (https://github.com/Lolotron4/LT4-Docs_a_Docmost-Fork, AGPL-3.0).
import { useState } from "react";
import { Alert, Group, Select, Stack, Switch, Text, Title } from "@mantine/core";
import { modals } from "@mantine/modals";
import { notifications } from "@mantine/notifications";
import { IconInfoCircle } from "@tabler/icons-react";
import { useAtom } from "jotai";
import { useTranslation } from "react-i18next";
import { workspaceAtom } from "@/features/user/atoms/current-user-atom.ts";
import { updateWorkspace } from "@/features/workspace/services/workspace-service.ts";
import { useHasFeature } from "@/libredoc/hooks/use-feature";
import { Feature } from "@/libredoc/features";

const TRASH_DAYS = [7, 14, 30, 60, 90, 180, 365];

const errorMessage = (err: any) => {
  const msg = err?.response?.data?.message ?? err?.message;
  return Array.isArray(msg) ? msg[0] : msg;
};

export default function WorkspaceDataSection() {
  const { t } = useTranslation();
  const [workspace, setWorkspace] = useAtom(workspaceAtom);
  const [busy, setBusy] = useState(false);
  const hasExport = useHasFeature(Feature.EXPORT_CONTROLS);
  const hasSharing = useHasFeature(Feature.SHARING_CONTROLS);
  const hasRetention = useHasFeature(Feature.RETENTION);

  const update = async (data: Record<string, unknown>, message?: string) => {
    setBusy(true);
    try {
      const updated = await updateWorkspace(data as any);
      setWorkspace(updated);
      if (message) notifications.show({ message });
    } catch (err) {
      notifications.show({ message: t(errorMessage(err) ?? "Error"), color: "red" });
    } finally {
      setBusy(false);
    }
  };

  const toggleSharing = (disable: boolean) => {
    if (!disable) return update({ disablePublicSharing: false });
    modals.openConfirmModal({
      title: t("Disable public sharing"),
      children: (
        <Text size="sm">
          {t(
            "Are you sure you want to disable public sharing? All existing shared links in this workspace will be deleted.",
          )}
        </Text>
      ),
      labels: { confirm: t("Disable"), cancel: t("Cancel") },
      confirmProps: { color: "red" },
      onConfirm: () => update({ disablePublicSharing: true }),
    });
  };

  if (!hasExport && !hasSharing && !hasRetention) return null;
  const days = workspace?.trashRetentionDays ?? 30;

  return (
    <Stack gap="lg">
      <Title order={4}>{t("Data and sharing")}</Title>

      {hasExport && (
        <Stack gap="xs">
          <Group justify="space-between" wrap="nowrap" gap="xl">
            <div>
              <Text size="md">{t("Disable export")}</Text>
              <Text size="sm" c="dimmed">
                {t("Nobody in this workspace can export pages or spaces. Printing is hidden in the browser (not a hard block).")}
              </Text>
            </div>
            <Switch
              checked={workspace?.settings?.export?.disabled === true}
              disabled={busy}
              onChange={(e) => update({ disableExport: e.currentTarget.checked })}
              aria-label={t("Disable export")}
            />
          </Group>
          <Alert variant="light" icon={<IconInfoCircle size={18} />} p="xs">
            {t(
              "The server blocks exports. Whoever may read a page can still copy its content by hand, so this reduces, but does not prevent, taking content out.",
            )}
          </Alert>
        </Stack>
      )}

      {hasSharing && (
        <Group justify="space-between" wrap="nowrap" gap="xl">
          <div>
            <Text size="md">{t("Disable public sharing")}</Text>
            <Text size="sm" c="dimmed">
              {t("Nobody in this workspace can share pages publicly. Existing public links are removed.")}
            </Text>
          </div>
          <Switch
            checked={workspace?.settings?.sharing?.disabled === true}
            disabled={busy}
            onChange={(e) => toggleSharing(e.currentTarget.checked)}
            aria-label={t("Disable public sharing")}
          />
        </Group>
      )}

      {hasRetention && (
        <Group justify="space-between" wrap="nowrap" gap="xl">
          <div>
            <Text size="md">{t("Trash retention")}</Text>
            <Text size="sm" c="dimmed">
              {t("Pages in trash will be permanently deleted after this period.")}
            </Text>
          </div>
          <Select
            w={160}
            aria-label={t("Trash retention")}
            data={TRASH_DAYS.map((d) => ({
              value: String(d),
              label: d === 365 ? t("1 year") : t("{{count}} days", { count: d }),
            }))}
            value={String(days)}
            onChange={(v) =>
              v && update({ trashRetentionDays: Number(v) }, t("Trash retention updated"))
            }
            allowDeselect={false}
            disabled={busy}
            comboboxProps={{ withinPortal: true }}
          />
        </Group>
      )}
    </Stack>
  );
}
