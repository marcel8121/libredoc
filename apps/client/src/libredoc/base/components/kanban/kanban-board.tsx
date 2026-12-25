// LibreDoc (AGPL-3.0). Derived from LT4-Docs (https://github.com/Lolotron4/LT4-Docs_a_Docmost-Fork, AGPL-3.0).
import { Fragment, useEffect, useRef, useState } from "react";
import { ActionIcon, Badge, Button, Group, Menu, Select, Stack, Text, TextInput, Tooltip, UnstyledButton } from "@mantine/core";
import { modals } from "@mantine/modals";
import { IconAlignLeft, IconArrowDown, IconArrowLeft, IconArrowRight, IconArrowUp, IconDots, IconChecklist, IconExternalLink, IconPaperclip, IconMessage, IconPencil, IconPlus, IconSettings, IconTrash } from "@tabler/icons-react";
import { useTranslation } from "react-i18next";
import { IBase, IBaseProperty, IBaseRow, IBaseView, ISelectOption } from "../../types/base.types";
import { BaseActions } from "../../queries/base-query";
import { cellText, cellValueOf, formatDateValue, formatNumber, formatTimestamp, labelPropertyOf, labelsOf, optionsOf } from "../../base.utils";
import { OptionsModal } from "../property-menu";
import { useCardSummary } from "../../queries/card-query";
import { isSingleChoice } from "../../property-kinds";
import { usePeople } from "../../queries/people";
import { PersonChips } from "../cells/person-chips";
import { OptionBadge } from "../cells/option-badge";
import { PropertyIcon } from "../cells/property-icon";
import classes from "../base.module.css";

interface Props {
  base: IBase;
  view: IBaseView;
  properties: IBaseProperty[];
  rows: IBaseRow[];
  editable: boolean;
  actions: BaseActions;
  onOpenRow: (rowId: string) => void;
}

const NONE = "__none__";
const DRAG_TYPE = "application/x-libredoc-base-row";

export function KanbanBoard({ base, view, properties, rows, editable, actions, onOpenRow }: Props) {
  const { t } = useTranslation();
  const groupProp = base.properties.find(
    (p) => p.id === view.config.groupByPropertyId && isSingleChoice(p.type),
  );
  const summary = useCardSummary(base.id).data;
  const [renaming, setRenaming] = useState<{ id: string; name: string } | null>(null);
  const [addingName, setAddingName] = useState<string | null>(null);
  const [columnsOpen, setColumnsOpen] = useState(false);
  const [dragId, setDragId] = useState<string | null>(null);
  const [drop, setDrop] = useState<{ group: string; beforeId: string | null } | null>(null);
  const [announcement, setAnnouncement] = useState("");
  const focusRowId = useRef<{ id: string; group: string } | null>(null);
  useEffect(() => {
    const target = focusRowId.current;
    if (!target) return;
    const el = Array.from(document.querySelectorAll<HTMLElement>("[data-libredoc-card]")).find(
      (node) =>
        node.getAttribute("data-libredoc-card") === target.id &&
        node.closest("[data-libredoc-column]")?.getAttribute("data-libredoc-column") === target.group,
    );
    if (el) {
      el.focus();
      focusRowId.current = null;
    }
  });

  const selectProps = base.properties.filter((p) => isSingleChoice(p.type));

  if (!groupProp) {
    return (
      <Stack align="flex-start" gap="sm" py="md">
        <Text size="sm" c="dimmed">
          {t("Choose a select property to group the board by.")}
        </Text>
        {selectProps.length > 0 ? (
          <Select
            size="xs"
            placeholder={t("Group by")}
            data={selectProps.map((p) => ({ value: p.id, label: p.name }))}
            onChange={(v) => v && actions.updateView(view.id, { config: { ...view.config, groupByPropertyId: v } })}
            disabled={!editable}
          />
        ) : (
          editable && (
            <Button
              size="xs"
              variant="default"
              onClick={async () => {
                const prop = await actions.addProperty("Status", "status", {
                  options: [
                    { id: "o" + Math.random().toString(36).slice(2, 10), name: t("To do"), color: "gray", category: "todo" },
                    { id: "o" + Math.random().toString(36).slice(2, 10), name: t("In progress"), color: "blue", category: "inProgress" },
                    { id: "o" + Math.random().toString(36).slice(2, 10), name: t("Done"), color: "green", category: "complete" },
                  ],
                });
                if (prop) actions.updateView(view.id, { config: { ...view.config, groupByPropertyId: prop.id } });
              }}
            >
              {t("Add a status property")}
            </Button>
          )
        )}
      </Stack>
    );
  }

  const primary = base.properties.find((p) => p.isPrimary);
  const labelProp = labelPropertyOf(base.properties);
  const shown = properties.filter((p) => !p.isPrimary && p.type !== "longText" && p.id !== groupProp.id && p.id !== labelProp?.id);
  const longTextIds = base.properties.filter((p) => p.type === "longText" && !p.isPrimary).map((p) => p.id);
  const hasDescription = (row: IBaseRow) => longTextIds.some((id) => String(row.cells[id] ?? "").trim() !== "");
  const options = optionsOf(groupProp);
  const groups: { id: string; option: ISelectOption | null }[] = [
    ...options.map((o) => ({ id: o.id, option: o })),
    { id: NONE, option: null },
  ];
  const groupOf = (row: IBaseRow) => {
    const v = row.cells[groupProp.id];
    return typeof v === "string" && options.some((o) => o.id === v) ? v : NONE;
  };

  const addColumn = async () => {
    const name = (addingName ?? "").trim();
    setAddingName(null);
    if (!name) return;
    await actions.changeOptions(groupProp.id, { op: "add", name });
  };
  const renameColumn = async () => {
    const r = renaming;
    setRenaming(null);
    const name = r?.name.trim();
    if (!r || !name || name === options.find((o) => o.id === r.id)?.name) return;
    await actions.changeOptions(groupProp.id, { op: "rename", optionId: r.id, name });
  };
  const shiftColumn = (id: string, by: -1 | 1) => {
    const i = options.findIndex((o) => o.id === id);
    const to = i + by;
    if (i < 0 || to < 0 || to >= options.length) return;
    setAnnouncement(t("Column {{name}} moved to position {{position}} of {{total}}", { name: options[i].name, position: to + 1, total: options.length }));
    return actions.changeOptions(groupProp.id, { op: "move", optionId: id, direction: by });
  };
  const deleteColumn = (option: ISelectOption) =>
    modals.openConfirmModal({
      title: t("Delete column"),
      centered: true,
      children: (
        <Text size="sm">
          {t("Delete the column '{{name}}'? Its cards are kept and move to '{{none}}'.", {
            name: option.name,
            none: t("No {{name}}", { name: groupProp.name }),
          })}
        </Text>
      ),
      labels: { confirm: t("Delete"), cancel: t("Cancel") },
      confirmProps: { color: "red" },
      onConfirm: () => actions.changeOptions(groupProp.id, { op: "remove", optionId: option.id }),
    });

  const columnName = (group: string) => (group === NONE ? t("No {{name}}", { name: groupProp.name }) : options.find((o) => o.id === group)?.name ?? "");

  const moveCard = (rowId: string, group: string, beforeId: string | null, announce = false) => {
    if (rowId === beforeId) return;
    const row = rows.find((r) => r.id === rowId);
    if (!row) return;
    const cells = groupOf(row) !== group ? { [groupProp.id]: group === NONE ? null : group } : undefined;
    const inGroup = rows.filter((r) => groupOf(r) === group && r.id !== rowId);
    const opts = beforeId
      ? { beforeRowId: beforeId }
      : inGroup.length
        ? { afterRowId: inGroup[inGroup.length - 1].id }
        : {};
    if (announce) {
      const index = beforeId ? inGroup.findIndex((r) => r.id === beforeId) : inGroup.length;
      const title = (primary && String(row.cells[primary.id] ?? "")) || t("Untitled");
      setAnnouncement(
        t("{{title}} moved to {{column}}, position {{position}} of {{total}}", {
          title,
          column: columnName(group),
          position: Math.max(index, 0) + 1,
          total: inGroup.length + 1,
        }),
      );
      focusRowId.current = { id: rowId, group };
    }
    actions.moveRow(rowId, opts, cells);
  };

  const onDrop = (group: string, beforeId: string | null) => {
    const rowId = dragId;
    setDragId(null);
    setDrop(null);
    if (rowId) moveCard(rowId, group, beforeId);
  };

  const stepCard = (row: IBaseRow, dir: "up" | "down" | "left" | "right") => {
    const group = groupOf(row);
    if (dir === "up" || dir === "down") {
      const items = rows.filter((r) => groupOf(r) === group);
      const idx = items.findIndex((r) => r.id === row.id);
      if (dir === "up" && idx > 0) moveCard(row.id, group, items[idx - 1].id, true);
      if (dir === "down" && idx >= 0 && idx < items.length - 1) {
        moveCard(row.id, group, items[idx + 2]?.id ?? null, true);
      }
      return;
    }
    const usable = groups.filter((g) => g.id !== NONE || rows.some((r) => groupOf(r) === NONE));
    const at = usable.findIndex((g) => g.id === group);
    const target = usable[at + (dir === "left" ? -1 : 1)];
    if (target) moveCard(row.id, target.id, null, true);
  };

  return (
    <div className={classes.board} data-libredoc-base-drag>
      <div role="status" aria-live="polite" aria-atomic="true" className={classes.visuallyHidden}>
        {announcement}
      </div>
      {groups.map(({ id, option }) => {
        const items = rows.filter((r) => groupOf(r) === id);
        if (id === NONE && !items.length && !dragId) return null;
        return (
          <div
            key={id}
            className={classes.column}
            data-libredoc-column={id}
            data-drop={drop?.group === id || undefined}
            onDragOver={(e) => {
              if (!dragId) return;
              e.preventDefault();
              if (drop?.group !== id || drop.beforeId !== null) {
                if (e.target === e.currentTarget) setDrop({ group: id, beforeId: null });
              }
            }}
            onDragLeave={(e) => {
              if (e.currentTarget.contains(e.relatedTarget as Node)) return;
              setDrop((d) => (d?.group === id ? null : d));
            }}
            onDrop={(e) => {
              e.preventDefault();
              onDrop(id, drop?.group === id ? drop.beforeId : null);
            }}
          >
            <Group justify="space-between" px={4} py={2} wrap="nowrap">
              <Group gap={6} wrap="nowrap" style={{ minWidth: 0 }}>
                {option && renaming?.id === option.id ? (
                  <TextInput
                    size="xs"
                    autoFocus
                    aria-label={t("Column name")}
                    maxLength={60}
                    value={renaming.name}
                    onChange={(e) => setRenaming({ id: option.id, name: e.currentTarget.value })}
                    onBlur={renameColumn}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") renameColumn();
                      if (e.key === "Escape") setRenaming(null);
                    }}
                  />
                ) : option ? (
                  <OptionBadge option={option} />
                ) : (
                  <Text size="sm" c="dimmed">
                    {t("No {{name}}", { name: groupProp.name })}
                  </Text>
                )}
                <Text size="xs" c="dimmed">
                  {items.length}
                </Text>
              </Group>
              {editable && option && (
                <Menu position="bottom-end" withinPortal>
                  <Menu.Target>
                    <ActionIcon size="sm" variant="subtle" color="gray" aria-label={t("Column actions for {{name}}", { name: option.name })}>
                      <IconDots size={14} />
                    </ActionIcon>
                  </Menu.Target>
                  <Menu.Dropdown>
                    <Menu.Item leftSection={<IconPencil size={14} />} onClick={() => setRenaming({ id: option.id, name: option.name })}>
                      {t("Rename column")}
                    </Menu.Item>
                    <Menu.Item
                      leftSection={<IconArrowLeft size={14} />}
                      disabled={options[0]?.id === option.id}
                      onClick={() => shiftColumn(option.id, -1)}
                    >
                      {t("Move column left")}
                    </Menu.Item>
                    <Menu.Item
                      leftSection={<IconArrowRight size={14} />}
                      disabled={options[options.length - 1]?.id === option.id}
                      onClick={() => shiftColumn(option.id, 1)}
                    >
                      {t("Move column right")}
                    </Menu.Item>
                    <Menu.Item leftSection={<IconSettings size={14} />} onClick={() => setColumnsOpen(true)}>
                      {t("Edit all columns")}
                    </Menu.Item>
                    <Menu.Divider />
                    <Menu.Item color="red" leftSection={<IconTrash size={14} />} onClick={() => deleteColumn(option)}>
                      {t("Delete column")}
                    </Menu.Item>
                  </Menu.Dropdown>
                </Menu>
              )}
            </Group>
            {items.map((row) => (
              <Fragment key={row.id}>
                {drop?.group === id && drop.beforeId === row.id && <div className={classes.dropLine} />}
                <div className={classes.cardWrap}>
                <UnstyledButton
                  className={classes.card}
                  draggable={editable}
                  data-libredoc-card={row.id}
                  data-dragging={dragId === row.id || undefined}
                  aria-keyshortcuts={editable ? "Alt+ArrowLeft Alt+ArrowRight Alt+ArrowUp Alt+ArrowDown" : undefined}
                  onKeyDown={(e) => {
                    if (!editable || !e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
                    const dir = { ArrowLeft: "left", ArrowRight: "right", ArrowUp: "up", ArrowDown: "down" }[e.key] as
                      | "left" | "right" | "up" | "down" | undefined;
                    if (!dir) return;
                    e.preventDefault();
                    stepCard(row, dir);
                  }}
                  onDragStart={(e) => {
                    e.stopPropagation();
                    e.dataTransfer.setData(DRAG_TYPE, row.id);
                    e.dataTransfer.effectAllowed = "move";
                    setDragId(row.id);
                  }}
                  onDragEnd={() => {
                    setDragId(null);
                    setDrop(null);
                  }}
                  onDragOver={(e) => {
                    if (!dragId) return;
                    e.preventDefault();
                    e.stopPropagation();
                    const rect = e.currentTarget.getBoundingClientRect();
                    const before = e.clientY < rect.top + rect.height / 2;
                    const idx = items.findIndex((r) => r.id === row.id);
                    const beforeId = before ? row.id : items[idx + 1]?.id ?? null;
                    if (drop?.group !== id || drop.beforeId !== beforeId) setDrop({ group: id, beforeId });
                  }}
                  onClick={() => onOpenRow(row.id)}
                >
                  {labelProp && labelsOf(labelProp, row).length > 0 && (
                    <Group gap={4} mb={6} wrap="wrap">
                      {labelsOf(labelProp, row).map((o) => (
                        <OptionBadge key={o.id} option={o} size="xs" />
                      ))}
                    </Group>
                  )}
                  <Text size="sm" fw={500} lineClamp={3}>
                    {(primary && String(row.cells[primary.id] ?? "")) || (
                      <Text span c="dimmed" size="sm">
                        {t("Untitled")}
                      </Text>
                    )}
                  </Text>
                  <CardBadges summary={summary?.[row.id]} hasDescription={hasDescription(row)} />
                  {shown.length > 0 && (
                    <Stack gap={4} mt={6} className={classes.cardValues}>
                      {shown.map((p) => (
                        <CardValue key={p.id} prop={p} row={row} />
                      ))}
                    </Stack>
                  )}
                </UnstyledButton>
                <Menu position="bottom-end" withinPortal>
                  <Menu.Target>
                    <ActionIcon
                      className={classes.cardMenu}
                      size="sm"
                      variant="subtle"
                      color="gray"
                      aria-label={t("Card actions for {{title}}", {
                        title: (primary && String(row.cells[primary.id] ?? "")) || t("Untitled"),
                      })}
                    >
                      <IconDots size={14} />
                    </ActionIcon>
                  </Menu.Target>
                  <Menu.Dropdown>
                    <Menu.Item leftSection={<IconExternalLink size={14} />} onClick={() => onOpenRow(row.id)}>
                      {t("Open entry")}
                    </Menu.Item>
                    {editable && (
                      <>
                        <Menu.Divider />
                        <Menu.Label>{t("Move to")}</Menu.Label>
                        {groups
                          .filter((g) => g.id !== groupOf(row) && (g.id !== NONE || rows.some((r) => groupOf(r) === NONE)))
                          .map((g) => (
                            <Menu.Item key={g.id} onClick={() => moveCard(row.id, g.id, null, true)}>
                              {columnName(g.id)}
                            </Menu.Item>
                          ))}
                        <Menu.Divider />
                        <Menu.Item
                          leftSection={<IconArrowUp size={14} />}
                          disabled={items.findIndex((r) => r.id === row.id) === 0}
                          onClick={() => stepCard(row, "up")}
                        >
                          {t("Move up")}
                        </Menu.Item>
                        <Menu.Item
                          leftSection={<IconArrowDown size={14} />}
                          disabled={items.findIndex((r) => r.id === row.id) === items.length - 1}
                          onClick={() => stepCard(row, "down")}
                        >
                          {t("Move down")}
                        </Menu.Item>
                        <Menu.Label>{t("Tip: Alt + arrow keys move the focused card")}</Menu.Label>
                      </>
                    )}
                  </Menu.Dropdown>
                </Menu>
                </div>
              </Fragment>
            ))}
            {drop?.group === id && drop.beforeId === null && items.length > 0 && <div className={classes.dropLine} />}
            {editable && (
              <UnstyledButton
                className={classes.addRow}
                style={{ height: 32, borderRadius: 8 }}
                onClick={async () => {
                  const row = await actions.addRow({
                    cells: id === NONE ? {} : { [groupProp.id]: id },
                  });
                  if (row) onOpenRow(row.id);
                }}
              >
                <IconPlus size={14} />
                {t("New")}
              </UnstyledButton>
            )}
          </div>
        );
      })}
      {editable && (
        <div className={classes.addColumn}>
          {addingName === null ? (
            <Button variant="light" color="gray" size="xs" leftSection={<IconPlus size={14} />} onClick={() => setAddingName("")}>
              {t("Add column")}
            </Button>
          ) : (
            <Stack gap={6} className={classes.column}>
              <TextInput
                size="xs"
                autoFocus
                aria-label={t("Column name")}
                placeholder={t("Column name")}
                maxLength={60}
                value={addingName}
                onChange={(e) => setAddingName(e.currentTarget.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") addColumn();
                  if (e.key === "Escape") setAddingName(null);
                }}
              />
              <Group gap={6}>
                <Button size="xs" onClick={addColumn} disabled={!addingName.trim()}>
                  {t("Add column")}
                </Button>
                <Button size="xs" variant="default" onClick={() => setAddingName(null)}>
                  {t("Cancel")}
                </Button>
              </Group>
            </Stack>
          )}
        </div>
      )}
      <OptionsModal opened={columnsOpen} onClose={() => setColumnsOpen(false)} prop={groupProp} actions={actions} />
    </div>
  );
}

function CardBadges({
  summary,
  hasDescription,
}: {
  summary?: { comments: number; checklistDone: number; checklistTotal: number; files?: number };
  hasDescription: boolean;
}) {
  const { t } = useTranslation();
  const comments = summary?.comments ?? 0;
  const files = summary?.files ?? 0;
  const done = summary?.checklistDone ?? 0;
  const total = summary?.checklistTotal ?? 0;
  if (!hasDescription && comments === 0 && total === 0 && files === 0) return null;
  const complete = total > 0 && done === total;
  return (
    <Group gap={10} mt={6} c="dimmed" wrap="nowrap">
      {hasDescription && (
        <Tooltip label={t("This card has a description")} withinPortal>
          <Group wrap="nowrap" role="img" aria-label={t("This card has a description")}>
            <IconAlignLeft size={13} aria-hidden />
          </Group>
        </Tooltip>
      )}
      {comments > 0 && (
        <Group gap={4} wrap="nowrap" role="img" aria-label={t("{{count}} comments", { count: comments })}>
          <IconMessage size={13} aria-hidden />
          <Text size="xs" aria-hidden>
            {comments}
          </Text>
        </Group>
      )}
      {files > 0 && (
        <Group gap={4} wrap="nowrap" role="img" aria-label={t("{{count}} attachments", { count: files })}>
          <IconPaperclip size={13} aria-hidden />
          <Text size="xs" aria-hidden>
            {files}
          </Text>
        </Group>
      )}
      {total > 0 && (
        <Group
          gap={4}
          wrap="nowrap"
          c={complete ? "green.8" : undefined}
          role="img"
          aria-label={t("{{done}} of {{total}} done", { done, total })}
        >
          <IconChecklist size={13} aria-hidden />
          <Text size="xs" aria-hidden>
            {done}/{total}
          </Text>
        </Group>
      )}
    </Group>
  );
}

export function CardValue({ prop, row }: { prop: IBaseProperty; row: IBaseRow }) {
  const people = usePeople();
  const value = cellValueOf(row, prop);
  if (value === undefined || value === null || value === "") return null;
  if (prop.type === "person" || prop.type === "lastEditedBy") {
    return <PersonChips ids={Array.isArray(value) ? value : []} />;
  }
  if (prop.type === "select" || prop.type === "status" || prop.type === "multiSelect") {
    const ids = Array.isArray(value) ? value : [value as string];
    const opts = optionsOf(prop);
    return (
      <Group gap={4}>
        {ids.map((id) => {
          const o = opts.find((x) => x.id === id);
          return o ? <OptionBadge key={id} option={o} size="xs" /> : null;
        })}
      </Group>
    );
  }
  if (prop.type === "checkbox") {
    return value === true ? (
      <Badge size="xs" variant="light" color="green" leftSection={<PropertyIcon type="checkbox" size={10} />} tt="none">
        {prop.name}
      </Badge>
    ) : null;
  }
  return (
    <Group gap={4} wrap="nowrap" c="dimmed">
      <span className={classes.cardIcon}>
        <PropertyIcon type={prop.type} size={12} />
      </span>
      <Text size="xs" truncate miw={0}>
        {prop.type === "date"
          ? formatDateValue(value)
          : prop.type === "createdAt" || prop.type === "updatedAt"
            ? formatTimestamp(typeof value === "string" ? value : undefined)
            : prop.type === "number" && typeof value === "number"
              ? formatNumber(value, prop.typeOptions)
              : cellText(prop, value, people)}
      </Text>
    </Group>
  );
}
