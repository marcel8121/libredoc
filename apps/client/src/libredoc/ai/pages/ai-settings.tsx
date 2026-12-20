// LibreDoc (AGPL-3.0).
import { useEffect, useState } from "react";
import { Alert, Badge, Button, Group, Stack, Switch, Table, Text, Textarea } from "@mantine/core";
import { IconInfoCircle } from "@tabler/icons-react";
import { notifications } from "@mantine/notifications";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Navigate } from "react-router-dom";
import SettingsTitle from "@/components/settings/settings-title.tsx";
import { DocumentTitle } from "@/components/ui/document-title.tsx";
import useUserRole from "@/hooks/use-user-role.tsx";
import { useAtom } from "jotai";
import { workspaceAtom } from "@/features/user/atoms/current-user-atom.ts";
import { getAiAdminSettings, updateAiSettings } from "@/libredoc/ai/services/ai-service";

const REASONS: Record<string, string> = {
  "not-configured": "The server has no AI service configured (AI_DRIVER is not set).",
  "model-missing": "The server has no AI model configured (AI_COMPLETION_MODEL).",
  "driver-unsupported": "The configured AI driver is not supported. Use openai-compatible, ollama or openai.",
  "url-missing": "The address of the AI service is missing (OPENAI_API_URL).",
  "url-invalid": "The address of the AI service is not valid.",
  "private-network-not-allowed":
    "The AI service is not allowed or not reachable. A service in the own network must be allowed with ALLOWED_PRIVATE_NETWORKS.",
  "external-not-allowed":
    "The AI service is outside the own network. This needs AI_ALLOW_EXTERNAL=true on the server.",
};

export default function AiSettings() {
  const { t } = useTranslation();
  const { isAdmin, can } = useUserRole() as any;
  const allowed = typeof can === "function" ? can("settings") : isAdmin;
  const queryClient = useQueryClient();
  const [workspace, setWorkspace] = useAtom(workspaceAtom);
  const { data, isLoading } = useQuery({
    queryKey: ["libredoc-ai-admin"],
    queryFn: getAiAdminSettings,
    enabled: allowed,
  });
  const [notice, setNotice] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (data) setNotice(data.notice);
  }, [data?.notice]);

  if (!allowed) return <Navigate to="/settings/account/profile" replace />;

  const save = async (patch: { enabled?: boolean; chat?: boolean; notice?: string }) => {
    setSaving(true);
    try {
      const next = await updateAiSettings(patch);
      queryClient.setQueryData(["libredoc-ai-admin"], next);
      queryClient.invalidateQueries({ queryKey: ["libredoc-ai-status"] });
      if (workspace) {
        setWorkspace({
          ...workspace,
          settings: {
            ...workspace.settings,
            ai: { ...workspace.settings?.ai, generative: next.enabled, chat: next.chat, notice: next.notice } as any,
          },
        });
      }
      notifications.show({ message: t("Saved") });
    } catch (err: any) {
      notifications.show({
        color: "red",
        message: err?.response?.data?.message ?? t("Could not save"),
      });
    } finally {
      setSaving(false);
    }
  };

  const levelLabel = (level?: string) =>
    level === "local"
      ? t("AI in the own network")
      : level === "external"
        ? t("External AI service")
        : t("No AI");

  return (
    <>
      <DocumentTitle title={t("AI settings")} />
      <SettingsTitle title={t("AI settings")} />
      <Text size="sm" c="dimmed" mb="md">
        {t(
          "The AI writing assistant helps with rewriting, shortening, translating and checking text in the editor. Only the marked text is sent to the AI service. The result is only a suggestion and is never saved automatically.",
        )}
      </Text>

      {!isLoading && data && (
        <Stack gap="md">
          {!data.available && (
            <Alert color="yellow" icon={<IconInfoCircle size={16} />} title={t("The AI service is not available")} styles={{ title: { color: "var(--mantine-color-text)" } }}>
              {t(REASONS[data.reason ?? "not-configured"] ?? REASONS["not-configured"])}
            </Alert>
          )}

          <Table withRowBorders={false} verticalSpacing={4} maw={560}>
            <Table.Tbody>
              <Table.Tr>
                <Table.Td c="dimmed">{t("Operation")}</Table.Td>
                <Table.Td>
                  <Badge color={data.level === "external" ? "orange" : data.level === "local" ? "green" : "gray"} variant="light">
                    {levelLabel(data.available ? data.level : "none")}
                  </Badge>
                </Table.Td>
              </Table.Tr>
              {data.available && (
                <>
                  <Table.Tr>
                    <Table.Td c="dimmed">{t("Host")}</Table.Td>
                    <Table.Td>{data.host}</Table.Td>
                  </Table.Tr>
                  <Table.Tr>
                    <Table.Td c="dimmed">{t("Model")}</Table.Td>
                    <Table.Td>{data.model}</Table.Td>
                  </Table.Tr>
                  <Table.Tr>
                    <Table.Td c="dimmed">{t("Access key")}</Table.Td>
                    <Table.Td>{data.hasKey ? t("set on the server") : t("not set")}</Table.Td>
                  </Table.Tr>
                  <Table.Tr>
                    <Table.Td c="dimmed">{t("Limits")}</Table.Td>
                    <Table.Td>
                      {t("{{chars}} characters of text, {{rate}} requests per minute and person", {
                        chars: data.maxInputChars,
                        rate: data.ratePerMinute,
                      })}
                    </Table.Td>
                  </Table.Tr>
                </>
              )}
            </Table.Tbody>
          </Table>

          <Switch
            label={t("Turn on the AI writing assistant")}
            description={t(
              "People need the role right “Use the AI writing assistant”. Administrators have it by default; give it to other roles under Roles.",
            )}
            checked={data.enabled}
            disabled={saving || (!data.available && !data.enabled)}
            onChange={(e) => save({ enabled: e.currentTarget.checked })}
          />

          <Switch
            label={t("Turn on the AI chat with the wiki")}
            description={t(
              "People ask questions on the home page and get answers from pages they may read. Excerpts of those pages go to the AI service. Conversations are kept for the person only and can be deleted at any time. Same role right as the writing assistant.",
            )}
            checked={data.chat}
            disabled={saving || (!data.available && !data.chat)}
            onChange={(e) => save({ chat: e.currentTarget.checked })}
          />

          {data.level === "external" && (
            <Alert color="orange" icon={<IconInfoCircle size={16} />}>
              {t(
                "The AI service is outside the own network. Marked text and excerpts of pages leave your infrastructure. Check data protection and the contract with the provider before you turn it on.",
              )}
            </Alert>
          )}

          <Textarea
            label={t("Notice for users")}
            description={t(
              "Shown in the AI window. Leave empty for the standard text. Do not enter secrets.",
            )}
            maxLength={500}
            autosize
            minRows={2}
            maw={560}
            value={notice}
            onChange={(e) => setNotice(e.currentTarget.value)}
          />
          <Group>
            <Button size="xs" disabled={saving || notice === data.notice} onClick={() => save({ notice })}>
              {t("Save")}
            </Button>
          </Group>
        </Stack>
      )}
    </>
  );
}
