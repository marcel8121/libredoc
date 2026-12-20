// LibreDoc (AGPL-3.0). Derived from LT4-Docs (https://github.com/Lolotron4/LT4-Docs_a_Docmost-Fork, AGPL-3.0).
import { useMemo, useState } from "react";
import { useDebouncedValue } from "@mantine/hooks";
import { Group, MultiSelect, MultiSelectProps, Text } from "@mantine/core";
import { useTranslation } from "react-i18next";
import { useSearchSuggestionsQuery } from "@/features/search/queries/search-query.ts";
import { CustomAvatar } from "@/components/ui/custom-avatar.tsx";
import { IconGroupCircle } from "@/components/icons/icon-people-circle.tsx";
import { IUser } from "@/features/user/types/user.types.ts";
import { IGroup } from "@/features/group/types/group.types.ts";

const renderOption: MultiSelectProps["renderOption"] = ({ option }) => (
  <Group gap="sm" wrap="nowrap">
    {option["type"] === "user" && (
      <CustomAvatar avatarUrl={option["avatarUrl"]} size={20} name={option.label} />
    )}
    {option["type"] === "group" && <IconGroupCircle />}
    <div>
      <Text size="sm" lineClamp={1}>
        {option.label}
      </Text>
      {option["hint"] && (
        <Text size="xs" c="dimmed" lineClamp={1}>
          {option["hint"]}
        </Text>
      )}
    </div>
  </Group>
);

export function splitTargetIds(ids: string[]) {
  const pick = (prefix: string) =>
    ids.filter((id) => id.startsWith(prefix)).map((id) => id.slice(prefix.length));
  return { userIds: pick("user-"), groupIds: pick("group-") };
}

interface Props {
  onChange: (value: string[]) => void;
}

export function PagePermissionMemberSelect({ onChange }: Props) {
  const { t } = useTranslation();
  const [searchValue, setSearchValue] = useState("");
  const [debouncedQuery] = useDebouncedValue(searchValue, 300);
  const { data: suggestion } = useSearchSuggestionsQuery({
    query: debouncedQuery,
    includeUsers: true,
    includeGroups: true,
    preload: true,
  });

  const data = useMemo(() => {
    const out = [];

    const groupItems = (suggestion?.groups ?? []).map((group: IGroup) => ({
      value: `group-${group.id}`,
      label: group.name,
      type: "group",
    }));
    if (groupItems.length) out.push({ group: t("Select a group"), items: groupItems });

    const userItems = (suggestion?.users ?? []).map((user: IUser) => ({
      value: `user-${user.id}`,
      label: user.name,
      hint: user.email,
      avatarUrl: user.avatarUrl,
      type: "user",
    }));
    if (userItems.length) out.push({ group: t("Select a user"), items: userItems });

    return out;
  }, [suggestion, t]);

  return (
    <MultiSelect
      data={data}
      renderOption={renderOption}
      hidePickedOptions
      maxDropdownHeight={360}
      comboboxProps={{ width: 360, position: "bottom-start" }}
      label={t("Add members")}
      placeholder={t("Users or groups")}
      searchable
      searchValue={searchValue}
      onSearchChange={setSearchValue}
      filter={({ options }) => options}
      clearable
      variant="filled"
      onChange={onChange}
      maxValues={50}
      nothingFoundMessage={t("No results")}
    />
  );
}
