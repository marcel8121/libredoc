// LibreDoc (AGPL-3.0). Derived from LT4-Docs (https://github.com/Lolotron4/LT4-Docs_a_Docmost-Fork, AGPL-3.0).
import { useState } from "react";
import {
  ActionIcon,
  Badge,
  Button,
  Group,
  Stack,
  Switch,
  Text,
  Tooltip,
} from "@mantine/core";
import { IconBuildingCommunity, IconPencil, IconPlus, IconTrash } from "@tabler/icons-react";
import { modals } from "@mantine/modals";
import { notifications } from "@mantine/notifications";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import {
  deleteLdapProvider,
  ILdapProvider,
  listLdapProviders,
  updateLdapProvider,
} from "./ldap-service";
import { LdapWizard } from "./ldap-wizard";

const KEY = ["ldap-providers"];

const errorText = (err: any) => {
  const m = err?.response?.data?.message;
  return Array.isArray(m) ? m[0] : m;
};

export function LdapProvidersSection() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const { data } = useQuery({ queryKey: KEY, queryFn: listLdapProviders });
  const [editing, setEditing] = useState<ILdapProvider | "new" | null>(null);
  const providers = data?.items ?? [];
  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: KEY });
    queryClient.invalidateQueries({ queryKey: ["workspace-public"] });
  };

  const toggle = async (p: ILdapProvider, isEnabled: boolean) => {
    try {
      await updateLdapProvider({ id: p.id, isEnabled });
      refresh();
    } catch (err) {
      notifications.show({ message: t(errorText(err) ?? "Error"), color: "red" });
    }
  };

  const remove = (p: ILdapProvider) =>
    modals.openConfirmModal({
      title: t("Delete sign-in provider"),
      centered: true,
      children: (
        <Text size="sm">
          {t(
            "Members can no longer sign in with {{name}}. Their accounts and content remain, but they cannot sign in until they get a new password from an administrator.",
            { name: p.name },
          )}
        </Text>
      ),
      labels: { confirm: t("Delete"), cancel: t("Cancel") },
      confirmProps: { color: "red" },
      onConfirm: async () => {
        try {
          await deleteLdapProvider(p.id);
          refresh();
        } catch (err) {
          notifications.show({ message: t(errorText(err) ?? "Error"), color: "red" });
        }
      },
    });

  return (
    <Stack gap="md">
      <Group justify="space-between" wrap="nowrap" align="flex-start">
        <div>
          <Text size="md">{t("LDAP directory")}</Text>
          <Text size="sm" c="dimmed">
            {t("Let members sign in with their school or company account from an LDAP server (e.g. OpenLDAP, Active Directory).")}
          </Text>
        </div>
        <Button
          variant="default"
          leftSection={<IconPlus size={16} />}
          onClick={() => setEditing("new")}
          style={{ flexShrink: 0 }}
        >
          {t("Add LDAP")}
        </Button>
      </Group>

      {providers.map((p) => (
        <Group
          key={p.id}
          justify="space-between"
          wrap="nowrap"
          p="sm"
          style={{
            border: "1px solid var(--mantine-color-default-border)",
            borderRadius: "var(--mantine-radius-md)",
          }}
        >
          <Group gap="sm" wrap="nowrap" style={{ minWidth: 0 }}>
            <IconBuildingCommunity size={22} stroke={1.5} />
            <div style={{ minWidth: 0 }}>
              <Group gap={6}>
                <Text size="sm" fw={500}>
                  {p.name}
                </Text>
                <Badge size="xs" variant="light" color="gray">
                  LDAP
                </Badge>
                {p.allowSignup && (
                  <Badge size="xs" variant="light">
                    {t("Sign-up allowed")}
                  </Badge>
                )}
              </Group>
              <Text size="xs" c="dimmed" lineClamp={1}>
                {p.url} · {p.baseDn}
              </Text>
            </div>
          </Group>
          <Group gap={4} wrap="nowrap">
            <Switch
              checked={p.isEnabled}
              onChange={(e) => toggle(p, e.currentTarget.checked)}
              aria-label={t("Enabled")}
              mr="xs"
            />
            <Tooltip label={t("Edit")} withArrow>
              <ActionIcon variant="subtle" color="gray" onClick={() => setEditing(p)} aria-label={t("Edit")}>
                <IconPencil size={16} />
              </ActionIcon>
            </Tooltip>
            <Tooltip label={t("Delete")} withArrow>
              <ActionIcon variant="subtle" color="red" onClick={() => remove(p)} aria-label={t("Delete")}>
                <IconTrash size={16} />
              </ActionIcon>
            </Tooltip>
          </Group>
        </Group>
      ))}

      {editing && (
        <LdapWizard
          provider={editing === "new" ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={refresh}
        />
      )}
    </Stack>
  );
}
