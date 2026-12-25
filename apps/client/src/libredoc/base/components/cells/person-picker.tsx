import { useEffect, useState } from "react";
import { Group, ScrollArea, Stack, Text, TextInput, UnstyledButton } from "@mantine/core";
import { IconCheck } from "@tabler/icons-react";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { useDebouncedValue } from "@mantine/hooks";
import { searchSuggestions } from "@/features/search/services/search-service";
import { CustomAvatar } from "@/components/ui/custom-avatar.tsx";
import classes from "../base.module.css";
import { usePeople } from "../../queries/people";

interface Props {
  spaceId: string;
  value: string[];
  multiple: boolean;
  onChange: (ids: string[]) => void;
}

export function PersonPicker({ spaceId, value, multiple, onChange }: Props) {
  const { t } = useTranslation();
  const [query, setQuery] = useState("");
  const [debounced] = useDebouncedValue(query, 200);
  const people = usePeople();
  const { data } = useQuery({
    queryKey: ["libredoc-base-person-search", spaceId, debounced],
    queryFn: () => searchSuggestions({ query: debounced, includeUsers: true, spaceId, limit: 12 }),
    staleTime: 30_000,
  });
  const found = ((data?.users ?? []) as any[]).filter(Boolean) as { id: string; name: string; avatarUrl?: string }[];
  const selected = value.map((id) => {
    const p = people.get(id);
    return { id, name: p?.name ?? "", avatarUrl: p?.avatarUrl ?? undefined };
  });
  const rows = [...selected.filter((s) => s.name && (!debounced || s.name.toLowerCase().includes(debounced.toLowerCase()))), ...found.filter((f) => !value.includes(f.id))];

  const toggle = (p: { id: string; name: string; avatarUrl?: string }) => {
    if (multiple) onChange(value.includes(p.id) ? value.filter((v) => v !== p.id) : [...value, p.id]);
    else onChange(value[0] === p.id ? [] : [p.id]);
  };

  useEffect(() => () => setQuery(""), []);

  return (
    <Stack gap={6} w={260}>
      <TextInput
        size="xs"
        autoFocus
        placeholder={t("Search people")}
        // Escape closes this list, not the card around it
        data-mantine-stop-propagation="true"
        value={query}
        onChange={(e) => setQuery(e.currentTarget.value)}
        aria-label={t("Search people")}
      />
      <ScrollArea.Autosize mah={240}>
        <Stack gap={2}>
          {rows.map((p) => (
            <UnstyledButton key={p.id} className={classes.option} onClick={() => toggle(p)}>
              <Group justify="space-between" wrap="nowrap" gap={6}>
                <Group gap={6} wrap="nowrap">
                  <CustomAvatar avatarUrl={p.avatarUrl} name={p.name} size={20} />
                  <Text size="sm" truncate>
                    {p.name}
                  </Text>
                </Group>
                {value.includes(p.id) && <IconCheck size={14} />}
              </Group>
            </UnstyledButton>
          ))}
          {rows.length === 0 && (
            <Text size="xs" c="dimmed" px={6}>
              {t("No people found")}
            </Text>
          )}
        </Stack>
      </ScrollArea.Autosize>
    </Stack>
  );
}
