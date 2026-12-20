// LibreDoc (AGPL-3.0). Derived from LT4-Docs (https://github.com/Lolotron4/LT4-Docs_a_Docmost-Fork, AGPL-3.0).
import dayjs from "dayjs";
import {
  CellValue,
  IDateValue,
  IBaseProperty,
  IBaseRow,
  IPerson,
  ISelectOption,
  IViewConfig,
  IViewFilter,
  OPTION_COLORS,
} from "./types/base.types";
import { isPersonLike, isSingleChoice } from "./property-kinds";

type People = Map<string, IPerson>;

export function cellValueOf(row: IBaseRow, prop: IBaseProperty): CellValue {
  switch (prop.type) {
    case "createdAt":
      return row.createdAt || undefined;
    case "updatedAt":
      return row.updatedAt || undefined;
    case "lastEditedBy":
      return row.lastUpdatedById ? [row.lastUpdatedById] : undefined;
    default:
      return row.cells[prop.id];
  }
}

export function formatNumber(value: number, typeOptions: IBaseProperty["typeOptions"], locale?: string): string {
  const decimals = typeOptions?.decimals;
  const digits = typeof decimals === "number" ? { minimumFractionDigits: decimals, maximumFractionDigits: decimals } : {};
  try {
    switch (typeOptions?.format) {
      case "currency":
        return value.toLocaleString(locale || undefined, { style: "currency", currency: typeOptions.currency || "EUR", ...digits });
      case "percent":
        return `${value.toLocaleString(locale || undefined, digits)} %`;
      case "separators":
        return value.toLocaleString(locale || undefined, { useGrouping: true, ...digits });
      default:
        return value.toLocaleString(locale || undefined, { useGrouping: false, maximumFractionDigits: 15, ...digits });
    }
  } catch {
    return String(value);
  }
}

export function formatTimestamp(iso: string | undefined | null, locale?: string): string {
  if (!iso) return "";
  const d = new Date(iso);
  return isNaN(+d)
    ? ""
    : d.toLocaleString(locale || undefined, { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
}

export function optionsOf(prop: IBaseProperty): ISelectOption[] {
  return prop.typeOptions?.options ?? [];
}

export function dateValueOf(value: CellValue): IDateValue | null {
  if (value && typeof value === "object" && !Array.isArray(value) && "start" in value) {
    return value;
  }
  return null;
}

export function dateOf(value: CellValue): string | null {
  return dateValueOf(value)?.start.slice(0, 10) ?? null;
}

export function timeOf(iso: string | undefined | null): string | null {
  return iso && iso.length > 10 ? iso.slice(11, 16) : null;
}

export function formatDate(iso: string | null, locale?: string) {
  if (!iso) return "";
  return new Date(`${iso.slice(0, 10)}T00:00:00`).toLocaleDateString(locale || undefined, {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
}

export function formatDateValue(value: CellValue, locale?: string): string {
  const d = dateValueOf(value);
  if (!d) return "";
  let out = formatDate(d.start, locale);
  const t1 = timeOf(d.start);
  if (t1) out += `, ${t1}`;
  if (d.end) {
    const sameDay = d.end.slice(0, 10) === d.start.slice(0, 10);
    const t2 = timeOf(d.end);
    out += sameDay && t2 ? `–${t2}` : ` – ${formatDate(d.end, locale)}${t2 ? `, ${t2}` : ""}`;
  }
  return out;
}

export function cellText(prop: IBaseProperty, value: CellValue, people?: People): string {
  if (value === undefined || value === null) return "";
  const opts = optionsOf(prop);
  switch (prop.type) {
    case "select":
    case "status":
      return opts.find((o) => o.id === value)?.name ?? "";
    case "person":
    case "lastEditedBy":
      return Array.isArray(value)
        ? value.map((id) => people?.get(id)?.name ?? "").filter(Boolean).join(", ")
        : "";
    case "createdAt":
    case "updatedAt":
      return typeof value === "string" ? value : "";
    case "formula":
      return formulaText(value);
    case "multiSelect":
      return Array.isArray(value)
        ? value.map((id) => opts.find((o) => o.id === id)?.name ?? "").filter(Boolean).join(", ")
        : "";
    case "date":
      return dateValueOf(value)?.start ?? "";
    case "checkbox":
      return value === true ? "✓" : "";
    default:
      return String(value);
  }
}

export function formulaText(value: CellValue): string {
  if (value === undefined || value === null) return "";
  if (typeof value === "boolean") return value ? "✓" : "";
  if (typeof value === "object" && !Array.isArray(value)) return "start" in value ? value.start : "";
  return String(value);
}

function isEmpty(value: CellValue) {
  return value === undefined || value === null || value === "" || (Array.isArray(value) && !value.length);
}

function matchesFilter(prop: IBaseProperty, row: IBaseRow, f: IViewFilter, people?: People) {
  const value = cellValueOf(row, prop);
  const needle = (f.value ?? "").toLowerCase();
  switch (f.operator) {
    case "isEmpty":
      return isEmpty(value);
    case "isNotEmpty":
      return !isEmpty(value);
    case "checked":
      return value === true;
    case "unchecked":
      return value !== true;
    case "is":
    case "isNot": {
      let hit: boolean;
      if (isSingleChoice(prop.type)) hit = value === f.value;
      else if (prop.type === "multiSelect" || isPersonLike(prop.type)) hit = Array.isArray(value) && value.includes(f.value ?? "");
      else hit = cellText(prop, value, people).toLowerCase() === needle;
      return f.operator === "is" ? hit : !hit;
    }
    default:
      return !needle || cellText(prop, value, people).toLowerCase().includes(needle);
  }
}

function compare(prop: IBaseProperty, a: CellValue, b: CellValue, people?: People) {
  if (isEmpty(a) && isEmpty(b)) return 0;
  if (isEmpty(a)) return 1;
  if (isEmpty(b)) return -1;
  if (prop.type === "number" || (prop.type === "formula" && typeof a === "number" && typeof b === "number")) {
    return (a as number) - (b as number);
  }
  if (prop.type === "checkbox") return (a === true ? 0 : 1) - (b === true ? 0 : 1);
  if (isSingleChoice(prop.type)) {
    const order = optionsOf(prop).map((o) => o.id);
    return order.indexOf(a as string) - order.indexOf(b as string);
  }
  return cellText(prop, a, people).localeCompare(cellText(prop, b, people), undefined, { numeric: true, sensitivity: "base" });
}

export function applyView(
  rows: IBaseRow[],
  properties: IBaseProperty[],
  config: IViewConfig,
  search: string,
  people?: People,
): IBaseRow[] {
  const byId = new Map(properties.map((p) => [p.id, p]));
  let out = rows;
  for (const f of config.filters ?? []) {
    const prop = byId.get(f.propertyId);
    if (prop) out = out.filter((r) => matchesFilter(prop, r, f, people));
  }
  const q = search.trim().toLowerCase();
  if (q) {
    out = out.filter((r) =>
      properties.some((p) => cellText(p, cellValueOf(r, p), people).toLowerCase().includes(q)),
    );
  }
  const sorts = (config.sorts ?? []).filter((s) => byId.has(s.propertyId));
  if (sorts.length) {
    out = [...out].sort((a, b) => {
      for (const s of sorts) {
        const prop = byId.get(s.propertyId)!;
        const va = cellValueOf(a, prop);
        const vb = cellValueOf(b, prop);
        if (isEmpty(va) !== isEmpty(vb)) return isEmpty(va) ? 1 : -1;
        const c = compare(prop, va, vb, people);
        if (c !== 0) return s.direction === "desc" ? -c : c;
      }
      return 0;
    });
  }
  return out;
}

export function nextOptionColor(options: ISelectOption[]) {
  return OPTION_COLORS[(options.length + 1) % OPTION_COLORS.length];
}

export function newOptionId() {
  return "o" + Math.random().toString(36).slice(2, 12);
}

export function todayIso() {
  return dayjs().format("YYYY-MM-DD");
}

export function labelPropertyOf(properties: IBaseProperty[]): IBaseProperty | undefined {
  return properties.find((p) => p.type === "multiSelect");
}

export function labelsOf(prop: IBaseProperty | undefined, row: IBaseRow): ISelectOption[] {
  if (!prop) return [];
  const raw = row.cells[prop.id];
  const ids = Array.isArray(raw) ? raw : [];
  return optionsOf(prop).filter((o) => ids.includes(o.id));
}
