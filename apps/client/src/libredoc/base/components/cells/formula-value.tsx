// LibreDoc (AGPL-3.0).
import { Checkbox, Text } from "@mantine/core";
import { useTranslation } from "react-i18next";
import { CellValue, IBaseProperty } from "../../types/base.types";
import { formatDateValue, formatNumber } from "../../base.utils";

const ERROR_TEXT: Record<string, string> = {
  DIV_BY_ZERO: "Division by zero",
  TYPE: "The values do not fit together",
  DATE: "The date is out of range",
  LIMIT: "The result is too large",
  REF: "A property used by the formula is missing",
  DEPENDENCY: "A formula it depends on has an error",
};

export function FormulaValue({ prop, value, locale }: { prop: IBaseProperty; value: CellValue; locale?: string }) {
  const { t } = useTranslation();
  if (value === undefined || value === null) return null;
  if (typeof value === "boolean") {
    return <Checkbox size="xs" checked={value} disabled aria-label={`${prop.name}: ${value ? t("Yes") : t("No")}`} />;
  }
  if (typeof value === "number") {
    return (
      <Text size="sm" ta="right" w="100%" truncate>
        {formatNumber(value, prop.typeOptions?.resultFormat ?? null, locale)}
      </Text>
    );
  }
  if (typeof value === "string") {
    return (
      <Text size="sm" truncate style={{ whiteSpace: "pre-wrap" }}>
        {value}
      </Text>
    );
  }
  if (typeof value === "object" && !Array.isArray(value)) {
    if ("err" in value) {
      const msg = t(ERROR_TEXT[value.err] ?? "The formula could not be calculated");
      return (
        <Text size="sm" c="red" title={msg} aria-label={`${prop.name}: ${msg}`}>
          #ERROR
        </Text>
      );
    }
    if ("start" in value) return <Text size="sm" truncate>{formatDateValue(value, locale)}</Text>;
  }
  return null;
}
