// LibreDoc (AGPL-3.0). Derived from LT4-Docs (https://github.com/Lolotron4/LT4-Docs_a_Docmost-Fork, AGPL-3.0).
import { useState } from "react";
import {
  ActionIcon,
  Alert,
  Badge,
  Button,
  Code,
  CopyButton,
  Divider,
  Group,
  Modal,
  PasswordInput,
  Stack,
  Switch,
  Text,
  TextInput,
  Tooltip,
} from "@mantine/core";
import { IconCheck, IconCopy, IconInfoCircle, IconKey, IconPencil, IconPlus, IconTrash } from "@tabler/icons-react";
import { modals } from "@mantine/modals";
import { notifications } from "@mantine/notifications";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useAtom } from "jotai";
import { useTranslation } from "react-i18next";
import { workspaceAtom } from "@/features/user/atoms/current-user-atom.ts";
import { updateWorkspace } from "@/features/workspace/services/workspace-service.ts";
import { GroupSettings } from "@/libredoc/ldap/ldap-providers-section";
import type { ILdapGroupSettings } from "@/libredoc/ldap/ldap-service";
import {
  createSsoProvider,
  deleteSsoProvider,
  ISsoProvider,
  listSsoProviders,
  updateSsoProvider,
} from "./sso-service";

const KEY = ["sso-providers"];

const emptyGroups: ILdapGroupSettings = {
  sync: false,
  baseDn: "",
  filter: "",
  nameAttribute: "cn",
  createGroups: false,
  prefix: "",
  mappings: [],
  defaultGroupIds: [],
  requiredGroup: "",
};

const errorText = (err: any) => {
  const m = err?.response?.data?.message;
  return Array.isArray(m) ? m[0] : m;
};

export function SsoProvidersSection() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [workspace, setWorkspace] = useAtom(workspaceAtom);
  const { data } = useQuery({ queryKey: KEY, queryFn: listSsoProviders });
  const [editing, setEditing] = useState<ISsoProvider | "new" | null>(null);
  const providers = data?.items ?? [];
  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: KEY });
    queryClient.invalidateQueries({ queryKey: ["workspace-public"] });
  };

  const toggle = async (provider: ISsoProvider, isEnabled: boolean) => {
    try {
      await updateSsoProvider({ id: provider.id, isEnabled });
      refresh();
    } catch (err) {
      notifications.show({ message: t(errorText(err) ?? "Error"), color: "red" });
    }
  };

  const remove = (provider: ISsoProvider) =>
    modals.openConfirmModal({
      title: t("Delete sign-in provider"),
      centered: true,
      children: (
        <Text size="sm">
          {t(
            "Members can no longer sign in with {{name}}. Their accounts and content remain, but they cannot sign in until they get a new password from an administrator.",
            { name: provider.name },
          )}
        </Text>
      ),
      labels: { confirm: t("Delete"), cancel: t("Cancel") },
      confirmProps: { color: "red" },
      onConfirm: async () => {
        try {
          await deleteSsoProvider(provider.id);
          refresh();
        } catch (err) {
          notifications.show({ message: t(errorText(err) ?? "Error"), color: "red" });
        }
      },
    });

  const setEnforce = async (value: boolean) => {
    const apply = async () => {
      try {
        setWorkspace(await updateWorkspace({ enforceSso: value }));
      } catch (err) {
        notifications.show({ message: t(errorText(err) ?? "Error"), color: "red" });
      }
    };
    if (!value) return apply();
    modals.openConfirmModal({
      title: t("Enforce SSO"),
      centered: true,
      children: (
        <Text size="sm">
          {t(
            "From now on nobody can sign in with email and password, including you. Make sure signing in with the provider works for your own account first, otherwise you lock yourself out.",
          )}
        </Text>
      ),
      labels: { confirm: t("Enforce"), cancel: t("Cancel") },
      confirmProps: { color: "red" },
      onConfirm: apply,
    });
  };

  return (
    <Stack gap="md">
      <Group justify="space-between" wrap="nowrap" align="flex-start">
        <div>
          <Text size="md">{t("Single sign-on (OpenID Connect)")}</Text>
          <Text size="sm" c="dimmed">
            {t("Let members sign in with your own identity provider, e.g. Zitadel, Authelia, Authentik or Keycloak.")}
          </Text>
        </div>
        <Button
          variant="default"
          leftSection={<IconPlus size={16} />}
          onClick={() => setEditing("new")}
          style={{ flexShrink: 0 }}
        >
          {t("Add provider")}
        </Button>
      </Group>

      {providers.map((provider) => (
        <Group
          key={provider.id}
          justify="space-between"
          wrap="nowrap"
          p="sm"
          style={{
            border: "1px solid var(--mantine-color-default-border)",
            borderRadius: "var(--mantine-radius-md)",
          }}
        >
          <Group gap="sm" wrap="nowrap" style={{ minWidth: 0 }}>
            <IconKey size={22} stroke={1.5} />
            <div style={{ minWidth: 0 }}>
              <Group gap={6}>
                <Text size="sm" fw={500}>
                  {provider.name}
                </Text>
                <Badge size="xs" variant="light" color="gray">
                  OIDC
                </Badge>
                {provider.allowSignup && (
                  <Badge size="xs" variant="light">
                    {t("Sign-up allowed")}
                  </Badge>
                )}
              </Group>
              <Text size="xs" c="dimmed" lineClamp={1}>
                {provider.issuer}
              </Text>
            </div>
          </Group>
          <Group gap={4} wrap="nowrap">
            <Switch
              checked={provider.isEnabled}
              onChange={(e) => toggle(provider, e.currentTarget.checked)}
              aria-label={t("Enabled")}
              mr="xs"
            />
            <Tooltip label={t("Edit")} withArrow>
              <ActionIcon variant="subtle" color="gray" onClick={() => setEditing(provider)} aria-label={t("Edit")}>
                <IconPencil size={16} />
              </ActionIcon>
            </Tooltip>
            <Tooltip label={t("Delete")} withArrow>
              <ActionIcon variant="subtle" color="red" onClick={() => remove(provider)} aria-label={t("Delete")}>
                <IconTrash size={16} />
              </ActionIcon>
            </Tooltip>
          </Group>
        </Group>
      ))}

      {providers.some((p) => p.isEnabled) && (
        <Group justify="space-between" wrap="nowrap" gap="xl" mt="xs">
          <div>
            <Text size="md">{t("Enforce SSO")}</Text>
            <Text size="sm" c="dimmed">
              {t("Once enforced, members will not be able to login with email and password.")}
            </Text>
          </div>
          <Switch
            checked={!!workspace?.enforceSso}
            onChange={(e) => setEnforce(e.currentTarget.checked)}
            aria-label={t("Toggle sso enforcement")}
          />
        </Group>
      )}

      <ProviderModal provider={editing} onClose={() => setEditing(null)} onSaved={refresh} />
    </Stack>
  );
}

function ProviderModal({
  provider,
  onClose,
  onSaved,
}: {
  provider: ISsoProvider | "new" | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { t } = useTranslation();
  const isNew = provider === "new";
  const existing = provider && provider !== "new" ? provider : null;
  const [form, setForm] = useState({
    name: "",
    issuer: "",
    clientId: "",
    clientSecret: "",
    scopes: "",
    groupClaim: "groups",
    allowSignup: false,
    groups: emptyGroups,
  });
  const [createdCallback, setCreatedCallback] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [loadedFor, setLoadedFor] = useState<string | null>(null);

  const openKey = isNew ? "new" : existing?.id ?? null;
  if (openKey !== loadedFor) {
    setLoadedFor(openKey);
    setCreatedCallback(null);
    if (existing) {
      setForm({
        name: existing.name,
        issuer: existing.issuer,
        clientId: existing.clientId,
        clientSecret: "",
        scopes: existing.scopes.split(" ").filter((s) => !["openid", "email", "profile"].includes(s)).join(" "),
        groupClaim: existing.groupClaim,
        allowSignup: existing.allowSignup,
        groups: { ...emptyGroups, ...existing.groups },
      });
    } else if (isNew) {
      setForm({ name: "", issuer: "", clientId: "", clientSecret: "", scopes: "", groupClaim: "groups", allowSignup: false, groups: emptyGroups });
    }
  }

  const set = (key: keyof typeof form) => (value: any) => setForm((f) => ({ ...f, [key]: value }));
  const insecure = form.issuer.trim().toLowerCase().startsWith("http://");
  const issuerChangedNeedsSecret =
    !!existing?.hasClientSecret &&
    !form.clientSecret &&
    form.issuer.trim().toLowerCase().replace(/\/+$/, "") !== existing.issuer.trim().toLowerCase().replace(/\/+$/, "");

  const save = async () => {
    setBusy(true);
    try {
      const payload = {
        name: form.name,
        issuer: form.issuer.trim(),
        clientId: form.clientId,
        scopes: form.scopes,
        groupClaim: form.groupClaim,
        allowSignup: form.allowSignup,
        groups: {
          ...form.groups,
          mappings: form.groups.mappings.filter((m) => m.ldapGroup.trim() && m.groupId),
        },
      };
      if (existing) {
        await updateSsoProvider({
          id: existing.id,
          ...payload,
          ...(form.clientSecret ? { clientSecret: form.clientSecret } : {}),
        });
        onSaved();
        onClose();
      } else {
        const created = await createSsoProvider({ ...payload, clientSecret: form.clientSecret, isEnabled: true });
        onSaved();
        setCreatedCallback(created.callbackUrl);
      }
    } catch (err) {
      notifications.show({ message: t(errorText(err) ?? "Error"), color: "red" });
    } finally {
      setBusy(false);
    }
  };

  const callbackHint = createdCallback ?? existing?.callbackUrl;

  return (
    <Modal
      opened={!!provider}
      onClose={onClose}
      title={existing ? t("Edit sign-in provider") : t("Add sign-in provider")}
      centered
      size="lg"
    >
      {createdCallback ? (
        <Stack gap="md">
          <Alert variant="light" color="green" icon={<IconCheck size={18} />}>
            {t("The provider has been added.")}
          </Alert>
          <CallbackUrl url={createdCallback} />
          <Button onClick={onClose}>{t("Done")}</Button>
        </Stack>
      ) : (
        <Stack gap="sm">
          <TextInput
            label={t("Button name")}
            description={t('Shown as "Continue with …" on the login page.')}
            value={form.name}
            onChange={(e) => set("name")(e.currentTarget.value)}
          />
          <TextInput
            label={t("Issuer URL")}
            description={t("Must start with https://. Copy it exactly as shown by the provider (including a trailing slash, if any).")}
            placeholder="https://auth.example.org/application/o/libredoc/"
            value={form.issuer}
            onChange={(e) => set("issuer")(e.currentTarget.value)}
          />
          {insecure && (
            <Alert variant="light" color="red" p="xs">
              {t("The issuer URL must use https://.")}
            </Alert>
          )}
          <TextInput label={t("Client ID")} value={form.clientId} onChange={(e) => set("clientId")(e.currentTarget.value)} />
          <PasswordInput
            label={t("Client secret")}
            description={issuerChangedNeedsSecret ? t("The issuer was changed. Enter the client secret again.") : undefined}
            error={issuerChangedNeedsSecret}
            placeholder={existing?.hasClientSecret ? t("Unchanged") : ""}
            value={form.clientSecret}
            onChange={(e) => set("clientSecret")(e.currentTarget.value)}
          />
          <TextInput
            label={t("Additional scopes")}
            description={t("openid, email and profile are always requested. Add e.g. groups if your provider needs it for the group claim.")}
            placeholder="groups"
            value={form.scopes}
            onChange={(e) => set("scopes")(e.currentTarget.value)}
          />
          <Switch
            mt="xs"
            label={t("Allow sign-up")}
            description={t(
              "Anyone who can sign in with this provider gets an account. Without it, only existing members (same verified email) can use it.",
            )}
            checked={form.allowSignup}
            onChange={(e) => set("allowSignup")(e.currentTarget.checked)}
          />
          {callbackHint && <CallbackUrl url={callbackHint} />}
          {!existing && (
            <Text size="xs" c="dimmed">
              {t("You will get the redirect URL to enter at the provider after saving.")}
            </Text>
          )}

          <Divider my="xs" label={t("Groups")} labelPosition="left" />
          <TextInput
            label={t("Group claim")}
            description={t("Name of the claim that contains the groups, e.g. groups. For Zitadel roles use urn:zitadel:iam:org:project:roles.")}
            value={form.groupClaim}
            onChange={(e) => set("groupClaim")(e.currentTarget.value)}
          />
          <GroupSettings claimMode value={form.groups} onChange={(g) => set("groups")(g)} />

          <Button
            mt="xs"
            onClick={save}
            loading={busy}
            disabled={
              !form.name.trim() ||
              !form.clientId.trim() ||
              (!existing && !form.clientSecret) ||
              issuerChangedNeedsSecret ||
              !form.issuer.trim() ||
              insecure
            }
          >
            {t("Save")}
          </Button>
        </Stack>
      )}
    </Modal>
  );
}

function CallbackUrl({ url }: { url: string }) {
  const { t } = useTranslation();
  return (
    <Alert variant="light" icon={<IconInfoCircle size={18} />}>
      <Text size="sm" mb={6}>
        {t("Enter this redirect URL at the provider:")}
      </Text>
      <Group gap={6} wrap="nowrap">
        <Code style={{ wordBreak: "break-all", flex: 1 }}>{url}</Code>
        <CopyButton value={url}>
          {({ copied, copy }) => (
            <ActionIcon variant="subtle" onClick={copy} aria-label={t("Copy")}>
              {copied ? <IconCheck size={16} /> : <IconCopy size={16} />}
            </ActionIcon>
          )}
        </CopyButton>
      </Group>
    </Alert>
  );
}
