// LibreDoc (AGPL-3.0).
import { useEffect, useRef, useState } from "react";
import { Alert, Badge, Button, Group, Menu, Modal, NativeSelect, Stack, Text, Textarea, TextInput } from "@mantine/core";
import { IconAlertCircle, IconMathFunction } from "@tabler/icons-react";
import { useTranslation } from "react-i18next";
import { IBaseProperty, NumberFormat } from "../types/base.types";
import { BaseActions } from "../queries/base-query";
import { FORMULA_READABLE, FORMULA_REFERENCE } from "./formula-reference";
import { PROPERTY_LABELS, PropertyIcon } from "./cells/property-icon";

interface Props {
  opened: boolean;
  onClose: () => void;
  prop?: IBaseProperty;
  properties: IBaseProperty[];
  actions: BaseActions;
}

const FORMATS: { value: NumberFormat; label: string }[] = [
  { value: "plain", label: "Plain" },
  { value: "separators", label: "With separators" },
  { value: "currency", label: "Currency (EUR)" },
  { value: "percent", label: "Percent" },
];

export function FormulaModal({ opened, onClose, prop, properties, actions }: Props) {
  const { t } = useTranslation();
  const [name, setName] = useState("");
  const [source, setSource] = useState("");
  const [format, setFormat] = useState<NumberFormat>("plain");
  const [decimals, setDecimals] = useState("auto");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const area = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (!opened) return;
    setError(null);
    setName(prop?.name ?? t("Formula"));
    setSource(prop?.typeOptions?.source ?? "");
    setFormat(prop?.typeOptions?.resultFormat?.format ?? "plain");
    setDecimals(typeof prop?.typeOptions?.resultFormat?.decimals === "number" ? String(prop.typeOptions.resultFormat.decimals) : "auto");
  }, [opened, prop]);

  const insert = (text: string) => {
    const el = area.current;
    const start = el?.selectionStart ?? source.length;
    const end = el?.selectionEnd ?? source.length;
    setSource((s) => s.slice(0, start) + text + s.slice(end));
    const caret = start + (text.indexOf("(") >= 0 && text.endsWith(")") ? text.indexOf("(") + 1 : text.length);
    requestAnimationFrame(() => {
      el?.focus();
      el?.setSelectionRange(caret, caret);
    });
  };

  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      const fmt =
        format === "plain" && decimals === "auto"
          ? null
          : { format, ...(decimals === "auto" ? {} : { decimals: Number(decimals) }) };
      await actions.saveFormula(prop?.id ?? null, {
        ...(prop ? (name.trim() && name.trim() !== prop.name ? { name: name.trim() } : {}) : { name: name.trim() || t("Formula") }),
        typeOptions: { source, resultFormat: fmt },
      });
      onClose();
    } catch (err: any) {
      const m = err?.response?.data?.message;
      setError(String(Array.isArray(m) ? m[0] : m ?? t("Could not save")));
    } finally {
      setSaving(false);
    }
  };

  const readable = properties.filter((p) => FORMULA_READABLE.has(p.type) && p.id !== prop?.id);

  return (
    <Modal opened={opened} onClose={onClose} title={prop ? t("Edit formula") : t("New formula")} centered size={620}>
      <Stack gap="sm">
        <TextInput label={t("Property name")} value={name} onChange={(e) => setName(e.currentTarget.value)} maxLength={200} />
        <Textarea
          ref={area}
          label={t("Formula")}
          description={t('Example: prop("Price") * prop("Quantity")')}
          value={source}
          onChange={(e) => setSource(e.currentTarget.value)}
          minRows={4}
          autosize
          maxLength={2000}
          styles={{ input: { fontFamily: "var(--mantine-font-family-monospace)" } }}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? "formula-error" : undefined}
          data-autofocus
        />
        {error && (
          <Alert id="formula-error" color="red" icon={<IconAlertCircle size={16} />} role="alert">
            {error}
          </Alert>
        )}

        <Group gap={6}>
          <Menu position="bottom-start" withinPortal>
            <Menu.Target>
              <Button size="xs" variant="default" leftSection={<IconMathFunction size={14} />}>
                {t("Insert property")}
              </Button>
            </Menu.Target>
            <Menu.Dropdown mah={280} style={{ overflowY: "auto" }}>
              {readable.length === 0 && <Menu.Label>{t("No properties available")}</Menu.Label>}
              {readable.map((p) => (
                <Menu.Item key={p.id} leftSection={<PropertyIcon type={p.type} />} onClick={() => insert(`prop("${p.name.replace(/"/g, '\\"')}")`)}>
                  {p.name}
                </Menu.Item>
              ))}
            </Menu.Dropdown>
          </Menu>
          <Menu position="bottom-start" withinPortal>
            <Menu.Target>
              <Button size="xs" variant="default">
                {t("Insert function")}
              </Button>
            </Menu.Target>
            <Menu.Dropdown mah={320} style={{ overflowY: "auto" }}>
              {FORMULA_REFERENCE.map((g) => (
                <div key={g.group}>
                  <Menu.Label>{t(g.group)}</Menu.Label>
                  {g.items.map((f) => (
                    <Menu.Item key={f.signature} onClick={() => insert(f.insert)}>
                      <Text size="sm" ff="monospace">
                        {f.signature}
                      </Text>
                      <Text size="xs" c="dimmed">
                        {t(f.description)}
                      </Text>
                    </Menu.Item>
                  ))}
                </div>
              ))}
            </Menu.Dropdown>
          </Menu>
        </Group>

        <Group gap="sm" align="flex-end">
          <NativeSelect
            label={t("Number format of the result")}
            size="xs"
            value={format}
            onChange={(e) => setFormat(e.currentTarget.value as NumberFormat)}
            data={FORMATS.map((f) => ({ value: f.value, label: t(f.label) }))}
          />
          <NativeSelect
            label={t("Decimal places")}
            size="xs"
            value={decimals}
            onChange={(e) => setDecimals(e.currentTarget.value)}
            data={[{ value: "auto", label: t("Automatic") }, ...[0, 1, 2, 3, 4].map((d) => ({ value: String(d), label: String(d) }))]}
          />
        </Group>

        <Text size="xs" c="dimmed">
          {t(
            "The result is calculated for every row and saved. Formulas can read text, numbers, dates, choices and checkboxes of the same row, but not people. Functions with today() and now() are updated hourly.",
          )}
        </Text>
        {prop?.typeOptions?.volatile && (
          <Badge size="sm" variant="light" color="blue" tt="none">
            {t("Updated hourly")}
          </Badge>
        )}

        <Group justify="flex-end">
          <Button variant="default" onClick={onClose}>
            {t("Cancel")}
          </Button>
          <Button onClick={save} loading={saving} disabled={!source.trim()}>
            {t("Save")}
          </Button>
        </Group>
      </Stack>
    </Modal>
  );
}
