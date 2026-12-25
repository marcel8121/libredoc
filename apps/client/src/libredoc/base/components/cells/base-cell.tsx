import { useEffect, useRef, useState } from "react";
import { Anchor, Checkbox, Group, Popover, Text, Textarea, TextInput, UnstyledButton } from "@mantine/core";
import { useTranslation } from "react-i18next";
import { CellValue, IBaseProperty } from "../../types/base.types";
import { notifications } from "@mantine/notifications";
import { parseTyped } from "../../typed-value";
import { dateValueOf, formatDateValue, formatNumber, formatTimestamp, optionsOf } from "../../base.utils";
import { isComputedType, isSingleChoice } from "../../property-kinds";
import { PersonChips } from "./person-chips";
import { PersonPicker } from "./person-picker";
import { FormulaValue } from "./formula-value";
import { BaseActions } from "../../queries/base-query";
import { OptionBadge } from "./option-badge";
import { SelectPicker } from "./select-picker";
import { BaseDatePicker } from "./date-picker";
import classes from "../base.module.css";

interface Props {
  prop: IBaseProperty;
  spaceId?: string;
  value: CellValue;
  editable: boolean;
  actions: BaseActions;
  onChange: (value: CellValue | null) => void;
  variant?: "table" | "field";
  placeholder?: string;
}

function safeUrl(url: string) {
  return /^https?:\/\//i.test(url) ? url : `https://${url}`;
}

export function BaseCell({
  prop,
  spaceId,
  value,
  editable: editableProp,
  actions,
  onChange,
  variant = "table",
  placeholder,
}: Props) {
  const { t, i18n } = useTranslation();
  const [editing, setEditing] = useState(false);
  const [opened, setOpened] = useState(false);
  const cls = variant === "table" ? classes.cell : classes.field;
  const editable = editableProp && !isComputedType(prop.type);

  if (prop.type === "createdAt" || prop.type === "updatedAt") {
    return (
      <div className={cls} data-type={prop.type}>
        <Text size="sm" truncate>
          {formatTimestamp(typeof value === "string" ? value : undefined, i18n.language)}
        </Text>
      </div>
    );
  }
  if (prop.type === "formula") {
    return (
      <div className={cls} data-type="formula">
        <FormulaValue prop={prop} value={value} locale={i18n.language} />
      </div>
    );
  }
  if (prop.type === "lastEditedBy") {
    return (
      <div className={cls} data-type={prop.type}>
        <PersonChips ids={Array.isArray(value) ? value : []} wrap={variant === "field"} />
      </div>
    );
  }

  if (prop.type === "checkbox") {
    return (
      <div className={cls} data-type="checkbox">
        <Checkbox
          size="xs"
          checked={value === true}
          disabled={!editable}
          onChange={(e) => onChange(e.currentTarget.checked ? true : null)}
          aria-label={prop.name}
        />
      </div>
    );
  }

  if (prop.type === "select" || prop.type === "status" || prop.type === "multiSelect" || prop.type === "date" || prop.type === "person") {
    const options = optionsOf(prop);
    const ids = Array.isArray(value) ? value : typeof value === "string" ? [value] : [];
    const display =
      prop.type === "date" ? (
        <Text size="sm" truncate>
          {formatDateValue(value, i18n.language)}
        </Text>
      ) : prop.type === "person" ? (
        <PersonChips ids={ids} wrap={variant === "field"} />
      ) : (
        <Group gap={4} wrap={variant === "table" ? "nowrap" : "wrap"} style={{ overflow: "hidden" }}>
          {ids
            .map((id) => options.find((o) => o.id === id))
            .filter(Boolean)
            .map((o) => (
              <OptionBadge key={o!.id} option={o!} />
            ))}
        </Group>
      );
    const empty = prop.type === "date" ? !dateValueOf(value) : ids.length === 0;

    if (!editable) return <div className={cls}>{display}</div>;
    return (
      <Popover opened={opened} onChange={setOpened} position="bottom-start" shadow="md" withinPortal trapFocus>
        <Popover.Target>
          <UnstyledButton className={cls} onClick={() => setOpened((o) => !o)} data-empty={empty || undefined} aria-label={empty ? prop.name : undefined}>
            {empty && variant === "field" ? (
              <Text size="sm" c="dimmed">
                {placeholder ?? t("Empty")}
              </Text>
            ) : (
              display
            )}
          </UnstyledButton>
        </Popover.Target>
        <Popover.Dropdown p="xs" onKeyDownCapture={(e) => e.key === "Escape" && setOpened(false)}>
          {prop.type === "date" ? (
            <BaseDatePicker
              value={dateValueOf(value)}
              includeTime={!!prop.typeOptions?.includeTime}
              onChange={(v, close) => {
                onChange(v);
                if (close) setOpened(false);
              }}
            />
          ) : prop.type === "person" ? (
            <PersonPicker
              spaceId={spaceId ?? ""}
              value={ids}
              multiple={!!prop.typeOptions?.multiple}
              onChange={(next) => {
                onChange(next.length ? next : null);
                if (!prop.typeOptions?.multiple) setOpened(false);
              }}
            />
          ) : (
            <SelectPicker
              prop={prop}
              value={ids}
              multiple={prop.type === "multiSelect"}
              actions={actions}
              onChange={(next) => {
                if (isSingleChoice(prop.type)) {
                  onChange(next[0] ?? null);
                  setOpened(false);
                } else onChange(next.length ? next : null);
              }}
            />
          )}
        </Popover.Dropdown>
      </Popover>
    );
  }

  if (prop.type === "longText") {
    const longText = typeof value === "string" ? value : "";
    const display = (
      <Text size="sm" truncate={variant === "table"} style={{ whiteSpace: variant === "field" ? "pre-wrap" : undefined }} w="100%">
        {variant === "table" ? longText.split("\n")[0] : longText}
      </Text>
    );
    if (!editable) return <div className={cls}>{display}</div>;
    return (
      <Popover opened={opened} onChange={setOpened} position="bottom-start" shadow="md" withinPortal trapFocus>
        <Popover.Target>
          <UnstyledButton className={cls} onClick={() => setOpened((o) => !o)} data-empty={!longText || undefined} aria-label={!longText ? prop.name : undefined}>
            {longText ? display : variant === "field" ? <Text size="sm" c="dimmed">{placeholder ?? t("Empty")}</Text> : null}
          </UnstyledButton>
        </Popover.Target>
        <Popover.Dropdown p="xs" onKeyDownCapture={(e) => e.key === "Escape" && setOpened(false)}>
          <LongTextEditor
            initial={longText}
            label={prop.name}
            onDone={(next) => {
              setOpened(false);
              if (next !== longText) onChange(next.trim() === "" ? null : next);
            }}
          />
        </Popover.Dropdown>
      </Popover>
    );
  }

  const text = value === undefined || value === null ? "" : String(value);
  if (editing && editable) {
    return (
      <InlineInput
        className={cls}
        initial={text}
        numeric={prop.type === "number"}
        onDone={(next) => {
          setEditing(false);
          if (next === text) return;
          if (next.trim() === "") return onChange(null);
          const parsed = parseTyped(prop.type, next);
          if (parsed === null) {
            notifications.show({ color: "red", message: t("\"{{value}}\" does not fit here. The previous value was kept.", { value: next.trim() }) });
          } else onChange(parsed);
        }}
      />
    );
  }
  return (
    <div
      className={cls}
      data-type={prop.type}
      role={editable ? "button" : undefined}
      tabIndex={editable ? 0 : undefined}
      aria-label={editable && !text ? prop.name : undefined}
      onClick={() => editable && setEditing(true)}
      onKeyDown={(e) => {
        if (editable && (e.key === "Enter" || e.key === "F2")) {
          e.preventDefault();
          setEditing(true);
        }
      }}
    >
      {text ? (
        prop.type === "url" || prop.type === "email" ? (
          <Anchor
            size="sm"
            href={prop.type === "email" ? `mailto:${text}` : safeUrl(text)}
            target="_blank"
            rel="noopener noreferrer"
            onClick={(e) => e.stopPropagation()}
            truncate
          >
            {text}
          </Anchor>
        ) : (
          <Text size="sm" truncate={variant === "table"} ta={prop.type === "number" ? "right" : undefined} w="100%" style={{ whiteSpace: variant === "field" ? "pre-wrap" : undefined }}>
            {prop.type === "number" ? formatNumber(Number(text), prop.typeOptions, i18n.language) : text}
          </Text>
        )
      ) : variant === "field" || placeholder ? (
        <Text size="sm" c="dimmed">
          {placeholder ?? t("Empty")}
        </Text>
      ) : null}
    </div>
  );
}

function InlineInput({
  initial,
  numeric,
  onDone,
  className,
}: {
  initial: string;
  numeric: boolean;
  onDone: (value: string) => void;
  className: string;
}) {
  const [draft, setDraft] = useState(initial);
  const done = useRef(false);
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    ref.current?.focus();
    ref.current?.select();
  }, []);
  const finish = (value: string) => {
    if (done.current) return;
    done.current = true;
    onDone(value);
  };
  return (
    <div className={className} data-editing>
      <TextInput
        ref={ref}
        variant="unstyled"
        size="sm"
        w="100%"
        inputMode={numeric ? "decimal" : undefined}
        value={draft}
        onChange={(e) => setDraft(e.currentTarget.value)}
        onBlur={() => finish(draft)}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            finish(draft);
          } else if (e.key === "Escape") {
            e.preventDefault();
            finish(initial);
          }
        }}
      />
    </div>
  );
}

function LongTextEditor({ initial, label, onDone }: { initial: string; label: string; onDone: (value: string) => void }) {
  const [draft, setDraft] = useState(initial);
  const done = useRef(false);
  const finish = (value: string) => {
    if (done.current) return;
    done.current = true;
    onDone(value);
  };
  return (
    <Textarea
      w={340}
      autosize
      minRows={4}
      maxRows={14}
      autoFocus
      maxLength={25000}
      aria-label={label}
      value={draft}
      onChange={(e) => setDraft(e.currentTarget.value)}
      onBlur={() => finish(draft)}
      onKeyDown={(e) => {
        if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
          e.preventDefault();
          finish(draft);
        } else if (e.key === "Escape") {
          e.preventDefault();
          finish(initial);
        }
      }}
    />
  );
}
