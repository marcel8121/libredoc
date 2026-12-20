// LibreDoc (AGPL-3.0). Derived from LT4-Docs (https://github.com/Lolotron4/LT4-Docs_a_Docmost-Fork, AGPL-3.0).
import { useState } from "react";
import {
  ActionIcon,
  Alert,
  Badge,
  Button,
  Divider,
  Group,
  Modal,
  MultiSelect,
  PasswordInput,
  Select,
  SimpleGrid,
  Stack,
  Switch,
  Text,
  Textarea,
  TextInput,
  Tooltip,
} from "@mantine/core";
import {
  IconBuildingCommunity,
  IconPencil,
  IconPlugConnected,
  IconPlus,
  IconTrash,
} from "@tabler/icons-react";
import { modals } from "@mantine/modals";
import { notifications } from "@mantine/notifications";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { getGroups } from "@/features/group/services/group-service";
import {
  ILdapGroupSettings,
  createLdapProvider,
  deleteLdapProvider,
  ILdapProvider,
  ILdapTestResult,
  listLdapProviders,
  testLdapProvider,
  updateLdapProvider,
} from "./ldap-service";

const KEY = ["ldap-providers"];
const DEFAULT_FILTER = "(|(uid={{username}})(mail={{username}}))";
const DEFAULT_GROUP_FILTER =
  "(|(member={{dn}})(uniqueMember={{dn}})(memberUid={{username}}))";
const AD_NESTED_GROUP_FILTER =
  "(&(objectClass=group)(member:1.2.840.113556.1.4.1941:={{dn}}))";

const emptyGroups: ILdapGroupSettings = {
  sync: false,
  baseDn: "",
  filter: DEFAULT_GROUP_FILTER,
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

type FormState = {
  name: string;
  url: string;
  bindDn: string;
  bindPassword: string;
  baseDn: string;
  userSearchFilter: string;
  usernameAttribute: string;
  emailAttribute: string;
  nameAttribute: string;
  startTls: boolean;
  caCert: string;
  allowSignup: boolean;
  groups: ILdapGroupSettings;
};

const emptyForm: FormState = {
  name: "LDAP",
  url: "ldaps://",
  bindDn: "",
  bindPassword: "",
  baseDn: "",
  userSearchFilter: DEFAULT_FILTER,
  usernameAttribute: "uid",
  emailAttribute: "mail",
  nameAttribute: "cn",
  startTls: false,
  caCert: "",
  allowSignup: false,
  groups: emptyGroups,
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

      <LdapModal provider={editing} onClose={() => setEditing(null)} onSaved={refresh} />
    </Stack>
  );
}

function LdapModal({
  provider,
  onClose,
  onSaved,
}: {
  provider: ILdapProvider | "new" | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { t } = useTranslation();
  const existing = provider && provider !== "new" ? provider : null;
  const [form, setForm] = useState<FormState>(emptyForm);
  const [savedId, setSavedId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [testUser, setTestUser] = useState("");
  const [testResult, setTestResult] = useState<ILdapTestResult | null>(null);
  const [testing, setTesting] = useState(false);
  const [loadedFor, setLoadedFor] = useState<string | null>(null);

  const openKey = provider === "new" ? "new" : existing?.id ?? null;
  if (openKey !== loadedFor) {
    setLoadedFor(openKey);
    setTestResult(null);
    setTestUser("");
    setSavedId(existing?.id ?? null);
    setForm(
      existing
        ? {
            name: existing.name,
            url: existing.url,
            bindDn: existing.bindDn ?? "",
            bindPassword: "",
            baseDn: existing.baseDn,
            userSearchFilter: existing.userSearchFilter,
            usernameAttribute: existing.usernameAttribute,
            emailAttribute: existing.emailAttribute,
            nameAttribute: existing.nameAttribute,
            startTls: existing.startTls,
            caCert: existing.caCert ?? "",
            allowSignup: existing.allowSignup,
            groups: { ...emptyGroups, ...existing.groups },
          }
        : emptyForm,
    );
  }

  const set = <K extends keyof FormState>(key: K) => (value: FormState[K]) =>
    setForm((f) => ({ ...f, [key]: value }));
  const isLdaps = form.url.toLowerCase().startsWith("ldaps://");

  const persist = async (): Promise<string | null> => {
    const payload = {
      name: form.name,
      url: form.url,
      bindDn: form.bindDn,
      baseDn: form.baseDn,
      userSearchFilter: form.userSearchFilter,
      usernameAttribute: form.usernameAttribute,
      emailAttribute: form.emailAttribute,
      nameAttribute: form.nameAttribute,
      startTls: isLdaps ? false : form.startTls,
      caCert: form.caCert,
      allowSignup: form.allowSignup,
      groups: {
        ...form.groups,
        mappings: form.groups.mappings.filter((m) => m.ldapGroup.trim() && m.groupId),
      },
      ...(form.bindPassword ? { bindPassword: form.bindPassword } : {}),
    };
    try {
      if (savedId) {
        await updateLdapProvider({ id: savedId, ...payload });
        setForm((f) => ({ ...f, bindPassword: "" }));
        onSaved();
        return savedId;
      }
      const created = await createLdapProvider({ ...payload, isEnabled: true });
      setSavedId(created.id);
      setForm((f) => ({ ...f, bindPassword: "" }));
      onSaved();
      return created.id;
    } catch (err) {
      notifications.show({ message: t(errorText(err) ?? "Error"), color: "red" });
      return null;
    }
  };

  const save = async () => {
    setBusy(true);
    const id = await persist();
    setBusy(false);
    if (id) onClose();
  };

  const test = async () => {
    setTesting(true);
    setTestResult(null);
    const id = await persist();
    if (id) {
      try {
        setTestResult(await testLdapProvider(id, testUser.trim() || undefined));
      } catch (err) {
        setTestResult({ ok: false, message: errorText(err) ?? "Error" });
      }
    }
    setTesting(false);
  };

  const insecure = !isLdaps && !form.startTls;
  const urlChangedNeedsPassword =
    !!existing?.hasBindPassword &&
    !form.bindPassword &&
    form.url.trim().toLowerCase().replace(/\/+$/, "") !== existing.url.trim().toLowerCase().replace(/\/+$/, "");
  const incomplete =
    urlChangedNeedsPassword ||
    !form.name.trim() ||
    !/^ldaps?:\/\/[^\s/]+/i.test(form.url) ||
    !form.baseDn.trim() ||
    insecure;

  return (
    <Modal
      opened={!!provider}
      onClose={onClose}
      title={existing ? t("Edit LDAP directory") : t("Add LDAP directory")}
      centered
      size="lg"
    >
      <Stack gap="sm">
        <TextInput
          label={t("Button name")}
          description={t('Shown as "Continue with …" on the login page.')}
          value={form.name}
          onChange={(e) => set("name")(e.currentTarget.value)}
        />
        <TextInput
          label={t("Server URL")}
          description={t("ldap://server:389 or ldaps://server:636")}
          placeholder="ldaps://ldap.example.org:636"
          value={form.url}
          onChange={(e) => set("url")(e.currentTarget.value)}
        />
        <SimpleGrid cols={{ base: 1, sm: 2 }}>
          <TextInput
            label={t("Bind DN (service account)")}
            description={t("Empty for anonymous search")}
            placeholder="cn=libredoc,ou=services,dc=example,dc=org"
            value={form.bindDn}
            onChange={(e) => set("bindDn")(e.currentTarget.value)}
          />
          <PasswordInput
            label={t("Bind password")}
            description={
              urlChangedNeedsPassword
                ? t("The server address was changed. Enter the bind password again.")
                : existing?.hasBindPassword
                  ? t("Leave empty to keep it")
                  : " "
            }
            error={urlChangedNeedsPassword}
            placeholder={existing?.hasBindPassword ? t("Unchanged") : ""}
            value={form.bindPassword}
            onChange={(e) => set("bindPassword")(e.currentTarget.value)}
          />
        </SimpleGrid>
        <TextInput
          label={t("Base DN for users")}
          placeholder="ou=people,dc=example,dc=org"
          value={form.baseDn}
          onChange={(e) => set("baseDn")(e.currentTarget.value)}
        />
        <TextInput
          label={t("User search filter")}
          description={t("{{placeholder}} is replaced by what the person types. For Active Directory e.g. (sAMAccountName={{placeholder}}).", { placeholder: "{{username}}" })}
          value={form.userSearchFilter}
          onChange={(e) => set("userSearchFilter")(e.currentTarget.value)}
        />
        <SimpleGrid cols={3}>
          <TextInput
            label={t("Username attribute")}
            value={form.usernameAttribute}
            onChange={(e) => set("usernameAttribute")(e.currentTarget.value)}
          />
          <TextInput
            label={t("Email attribute")}
            value={form.emailAttribute}
            onChange={(e) => set("emailAttribute")(e.currentTarget.value)}
          />
          <TextInput
            label={t("Name attribute")}
            value={form.nameAttribute}
            onChange={(e) => set("nameAttribute")(e.currentTarget.value)}
          />
        </SimpleGrid>
        {!isLdaps && (
          <Switch
            label={t("Use StartTLS")}
            description={t("Encrypts the connection on port 389. Recommended if the server supports it.")}
            checked={form.startTls}
            onChange={(e) => set("startTls")(e.currentTarget.checked)}
          />
        )}
        {insecure && (
          <Alert variant="light" color="red" p="xs">
            {t("Unencrypted LDAP is not allowed. Use ldaps:// or ldap:// with StartTLS.")}
          </Alert>
        )}
        {(isLdaps || form.startTls) && (
          <Textarea
            label={t("CA certificate (optional)")}
            description={t("Only needed for self-signed certificates. PEM format.")}
            placeholder="-----BEGIN CERTIFICATE-----"
            autosize
            minRows={2}
            maxRows={6}
            value={form.caCert}
            onChange={(e) => set("caCert")(e.currentTarget.value)}
            styles={{ input: { fontFamily: "monospace", fontSize: 12 } }}
          />
        )}
        <Switch
          label={t("Allow sign-up")}
          description={t("Everyone in the directory who signs in gets an account. Without it, only existing members (same email) can use it.")}
          checked={form.allowSignup}
          onChange={(e) => set("allowSignup")(e.currentTarget.checked)}
        />

        <Divider my="xs" label={t("Groups")} labelPosition="left" />
        <GroupSettings
          value={form.groups}
          onChange={(groups) => setForm((f) => ({ ...f, groups }))}
        />

        <Stack gap={6} mt="xs" p="sm" style={{ background: "var(--mantine-color-default-hover)", borderRadius: "var(--mantine-radius-md)" }}>
          <Text size="sm" fw={500}>
            {t("Test connection")}
          </Text>
          <Group gap="xs" align="flex-end" wrap="nowrap">
            <TextInput
              style={{ flex: 1 }}
              size="xs"
              placeholder={t("Optional: username to look up")}
              value={testUser}
              onChange={(e) => setTestUser(e.currentTarget.value)}
            />
            <Button
              size="xs"
              variant="default"
              leftSection={<IconPlugConnected size={14} />}
              onClick={test}
              loading={testing}
              disabled={incomplete}
            >
              {t("Save and test")}
            </Button>
          </Group>
          {testResult && (
            <Alert variant="light" color={testResult.ok ? "green" : "red"} p="xs">
              <Text size="sm">{t(testResult.message)}</Text>
              {testResult.user && (
                <Text size="xs" c="dimmed" mt={4}>
                  {[testResult.user.name, testResult.user.email, testResult.user.dn].filter(Boolean).join(" · ")}
                </Text>
              )}
              {testResult.groups && (
                <Text size="xs" mt={4}>
                  {t("Groups found")}:{" "}
                  {testResult.groups.length ? testResult.groups.join(", ") : t("none")}
                </Text>
              )}
              {testResult.groupError && (
                <Text size="xs" c="red" mt={4}>
                  {t("Group lookup failed")}: {t(testResult.groupError)}
                </Text>
              )}
            </Alert>
          )}
        </Stack>

        <Button mt="xs" onClick={save} loading={busy} disabled={incomplete}>
          {t("Save")}
        </Button>
      </Stack>
    </Modal>
  );
}


export function GroupSettings({
  value,
  onChange,
  claimMode = false,
}: {
  value: ILdapGroupSettings;
  onChange: (v: ILdapGroupSettings) => void;
  claimMode?: boolean;
}) {
  const { t } = useTranslation();
  const { data } = useQuery({
    queryKey: ["ldap-group-options"],
    queryFn: () => getGroups({ limit: 100 } as any),
  });
  const groups = (data?.items ?? []).map((g) => ({ value: g.id, label: g.name }));
  const set = <K extends keyof ILdapGroupSettings>(key: K, v: ILdapGroupSettings[K]) =>
    onChange({ ...value, [key]: v });
  const preset =
    value.filter === DEFAULT_GROUP_FILTER
      ? "default"
      : value.filter === AD_NESTED_GROUP_FILTER
        ? "ad"
        : "custom";

  const updateMapping = (i: number, patch: Partial<{ ldapGroup: string; groupId: string }>) =>
    set(
      "mappings",
      value.mappings.map((m, idx) => (idx === i ? { ...m, ...patch } : m)),
    );

  return (
    <Stack gap="sm">
      <Switch
        label={t("Synchronise groups at sign-in")}
        description={t(
          "The groups of a person in the directory (e.g. Active Directory security groups) are mirrored into LibreDoc groups every time they sign in. Only synchronised groups and the mappings below are changed; groups you created by hand stay as they are.",
        )}
        checked={value.sync}
        onChange={(e) => set("sync", e.currentTarget.checked)}
      />
      {value.sync && (
        <>
          {!claimMode && (
          <>
          <SimpleGrid cols={{ base: 1, sm: 2 }}>
            <TextInput
              label={t("Base DN for groups")}
              description={t("Empty = same as for users")}
              placeholder="ou=groups,dc=example,dc=org"
              value={value.baseDn}
              onChange={(e) => set("baseDn", e.currentTarget.value)}
            />
            <TextInput
              label={t("Group name attribute")}
              value={value.nameAttribute}
              onChange={(e) => set("nameAttribute", e.currentTarget.value)}
            />
          </SimpleGrid>
          <Select
            label={t("How groups are found")}
            data={[
              { value: "default", label: t("Directory groups (member, uniqueMember, memberUid)") },
              { value: "ad", label: t("Active Directory including nested groups") },
              { value: "custom", label: t("Custom filter") },
            ]}
            value={preset}
            allowDeselect={false}
            onChange={(v) => {
              if (v === "default") set("filter", DEFAULT_GROUP_FILTER);
              else if (v === "ad") set("filter", AD_NESTED_GROUP_FILTER);
            }}
          />
          {preset === "custom" && (
            <TextInput
              label={t("Group filter")}
              description={t("{{dn}} and {{username}} are replaced by the person's DN and username.", { dn: "{{dn}}", username: "{{username}}" })}
              value={value.filter}
              onChange={(e) => set("filter", e.currentTarget.value)}
            />
          )}
          </>
          )}

          <Text size="sm" fw={500} mt="xs">
            {t("Create groups automatically")}
          </Text>
          <Switch
            label={t("Create missing groups in LibreDoc")}
            description={t(
              "A directory group becomes a LibreDoc group of the same name. Assign these groups to spaces afterwards. A group with the same name as one created by hand is never taken over.",
            )}
            checked={value.createGroups}
            onChange={(e) => set("createGroups", e.currentTarget.checked)}
          />
          {value.createGroups && (
            <TextInput
              label={t("Only groups starting with")}
              description={t("Recommended, e.g. LibreDoc-. The prefix is removed from the name. Empty = every group of the person.")}
              placeholder="LibreDoc-"
              value={value.prefix}
              onChange={(e) => set("prefix", e.currentTarget.value)}
            />
          )}

          <Text size="sm" fw={500} mt="xs">
            {t("Fixed assignments")}
          </Text>
          {value.mappings.map((m, i) => (
            <Group key={i} gap="xs" wrap="nowrap" align="flex-end">
              <TextInput
                style={{ flex: 1 }}
                size="xs"
                placeholder={t("Directory group (name or DN)")}
                value={m.ldapGroup}
                onChange={(e) => updateMapping(i, { ldapGroup: e.currentTarget.value })}
              />
              <Select
                style={{ flex: 1 }}
                size="xs"
                placeholder={t("LibreDoc group")}
                data={groups}
                value={m.groupId || null}
                searchable
                onChange={(v) => updateMapping(i, { groupId: v ?? "" })}
                comboboxProps={{ withinPortal: true }}
              />
              <ActionIcon
                variant="subtle"
                color="red"
                aria-label={t("Delete")}
                onClick={() => set("mappings", value.mappings.filter((_, idx) => idx !== i))}
              >
                <IconTrash size={14} />
              </ActionIcon>
            </Group>
          ))}
          <Button
            size="xs"
            variant="default"
            leftSection={<IconPlus size={14} />}
            style={{ alignSelf: "flex-start" }}
            onClick={() => set("mappings", [...value.mappings, { ldapGroup: "", groupId: "" }])}
          >
            {t("Add assignment")}
          </Button>

          <MultiSelect
            label={t("Always add to these groups")}
            description={t("Every person who signs in with this directory joins these groups (they are never removed automatically).")}
            data={groups}
            value={value.defaultGroupIds}
            onChange={(v) => set("defaultGroupIds", v)}
            searchable
            clearable
            comboboxProps={{ withinPortal: true }}
          />
        </>
      )}

      <TextInput
        label={t("Only members of this directory group may sign in")}
        description={
          claimMode
            ? t("Optional, e.g. LibreDoc-Users. Everyone whose group claim does not contain it is refused, even after a successful sign-in at the provider.")
            : t("Optional (name or DN), e.g. LibreDoc-Users. Everyone else is refused, even with a correct password. Needs a group base DN and filter that find the groups.")
        }
        value={value.requiredGroup}
        onChange={(e) => set("requiredGroup", e.currentTarget.value)}
      />
    </Stack>
  );
}
