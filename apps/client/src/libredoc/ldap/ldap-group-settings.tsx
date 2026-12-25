// LibreDoc (AGPL-3.0). Derived from LT4-Docs (https://github.com/Lolotron4/LT4-Docs_a_Docmost-Fork, AGPL-3.0).
import {
  ActionIcon,
  Button,
  Group,
  MultiSelect,
  Select,
  SimpleGrid,
  Stack,
  Switch,
  Text,
  TextInput,
} from "@mantine/core";
import { IconPlus, IconTrash } from "@tabler/icons-react";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { getGroups } from "@/features/group/services/group-service";
import { ILdapGroupSettings } from "./ldap-service";
import { AD_NESTED_GROUP_FILTER, DEFAULT_GROUP_FILTER } from "./ldap-form";

export function GroupSettings({
  value,
  onChange,
  claimMode = false,
}: {
  value: ILdapGroupSettings;
  onChange: (v: ILdapGroupSettings) => void;
  /** Groups come from an OIDC claim, so there is no base DN or filter. */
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
