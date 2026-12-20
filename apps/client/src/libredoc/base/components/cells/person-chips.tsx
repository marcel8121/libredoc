// LibreDoc (AGPL-3.0).
import { Group, Text } from "@mantine/core";
import { useTranslation } from "react-i18next";
import { CustomAvatar } from "@/components/ui/custom-avatar.tsx";
import { usePeople } from "../../queries/people";

export function PersonChips({ ids, wrap }: { ids: string[]; wrap?: boolean }) {
  const { t } = useTranslation();
  const people = usePeople();
  if (!ids.length) return null;
  return (
    <Group gap={6} wrap={wrap ? "wrap" : "nowrap"} style={{ overflow: "hidden" }}>
      {ids.map((id) => {
        const p = people.get(id);
        const deleted = p?.deleted === true;
        if (!p) return null;
        const name = deleted ? t("Deleted user") : p.name || "";
        return (
          <Group key={id} gap={4} wrap="nowrap" title={p.deactivated ? t("Deactivated") : undefined}>
            <CustomAvatar avatarUrl={p.avatarUrl ?? undefined} name={name} size={18} />
            <Text size="sm" truncate c={deleted || p.deactivated ? "dimmed" : undefined}>
              {name}
            </Text>
          </Group>
        );
      })}
    </Group>
  );
}
