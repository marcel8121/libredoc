// LibreDoc (AGPL-3.0).
import { useState } from "react";
import { ActionIcon, Button, Group, Popover, Stack, Text } from "@mantine/core";
import { IconPlus, IconSettings } from "@tabler/icons-react";
import { useTranslation } from "react-i18next";
import { IBaseProperty, ISelectOption } from "../../types/base.types";
import { BaseActions } from "../../queries/base-query";
import { OptionBadge } from "../cells/option-badge";
import { SelectPicker } from "../cells/select-picker";
import { OptionsModal } from "../property-menu";

interface Props {
  prop: IBaseProperty | undefined;
  selected: ISelectOption[];
  editable: boolean;
  actions: BaseActions;
  onChange: (ids: string[]) => void;
}

export function LabelsSection({ prop, selected, editable, actions, onChange }: Props) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [manage, setManage] = useState(false);
  const [creating, setCreating] = useState(false);

  if (!prop) {
    if (!editable) return null;
    return (
      <Group>
        <Button
          size="xs"
          variant="light"
          color="gray"
          leftSection={<IconPlus size={14} />}
          disabled={creating}
          onClick={async () => {
            setCreating(true);
            try {
              await actions.addProperty(t("Card labels"), "multiSelect", { options: [] });
            } finally {
              setCreating(false);
            }
          }}
        >
          {t("Add card labels")}
        </Button>
      </Group>
    );
  }
  if (!editable && selected.length === 0) return null;

  return (
    <Stack gap={4} component="section" aria-label={t("Card labels")}>
      <Text size="sm" fw={600}>
        {t("Card labels")}
      </Text>
      <Group gap={6}>
        {selected.map((o) => (
          <OptionBadge key={o.id} option={o} />
        ))}
        {editable && (
          <Popover opened={open} onChange={setOpen} position="bottom-start" withinPortal trapFocus>
            <Popover.Target>
              <Button size="compact-xs" variant="default" leftSection={<IconPlus size={12} />} onClick={() => setOpen((o) => !o)} aria-label={t("Choose card labels")}>
                {selected.length === 0 ? t("Add card labels") : t("Edit")}
              </Button>
            </Popover.Target>
            <Popover.Dropdown>
              <SelectPicker prop={prop} value={selected.map((o) => o.id)} multiple actions={actions} onChange={onChange} />
              <Button
                mt={6}
                size="compact-xs"
                variant="subtle"
                color="gray"
                leftSection={<IconSettings size={12} />}
                onClick={() => {
                  setOpen(false);
                  setManage(true);
                }}
              >
                {t("Manage card labels")}
              </Button>
            </Popover.Dropdown>
          </Popover>
        )}
      </Group>
      <OptionsModal opened={manage} onClose={() => setManage(false)} prop={prop} actions={actions} />
    </Stack>
  );
}
