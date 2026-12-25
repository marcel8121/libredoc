// LibreDoc (AGPL-3.0). Derived from LT4-Docs (https://github.com/Lolotron4/LT4-Docs_a_Docmost-Fork, AGPL-3.0).
import { numberParserFor } from './loose-number';
import { randomBytes } from 'node:crypto';

export const PROPERTY_TYPES = [
  'text',
  'longText',
  'number',
  'select',
  'status',
  'multiSelect',
  'date',
  'person',
  'checkbox',
  'url',
  'email',
  'createdAt',
  'updatedAt',
  'lastEditedBy',
  'formula',
] as const;
export type PropertyType = (typeof PROPERTY_TYPES)[number];

export const COMPUTED_TYPES: readonly PropertyType[] = ['createdAt', 'updatedAt', 'lastEditedBy'];
export const isComputedType = (t: string) => (COMPUTED_TYPES as readonly string[]).includes(t);
export const isFixedType = (t: string) => t === 'person' || t === 'formula' || isComputedType(t);
export const isSingleChoice = (t: string) => t === 'select' || t === 'status';

export const OPTION_CATEGORIES = ['todo', 'inProgress', 'complete'] as const;
export type OptionCategory = (typeof OPTION_CATEGORIES)[number];

export const NUMBER_FORMATS = ['plain', 'separators', 'currency', 'percent'] as const;

export const VIEW_TYPES = ['table', 'kanban', 'calendar'] as const;
export type ViewType = (typeof VIEW_TYPES)[number];

export const OPTION_COLORS = [
  'gray',
  'red',
  'orange',
  'yellow',
  'green',
  'teal',
  'blue',
  'violet',
  'pink',
] as const;

export type SelectOption = { id: string; name: string; color: string; category?: OptionCategory };
export type TypeOptions = { options?: SelectOption[] } & Record<string, unknown>;
export type DateValue = { start: string; end?: string };

export const MAX_ROWS = 5000;
export const MAX_PROPERTIES = 100;
export const MAX_VIEWS = 30;
export const MAX_OPTIONS = 200;
export const MAX_TEXT = 10_000;
export const MAX_LONG_TEXT = 25_000;
export const MAX_PEOPLE = 100;
export const MAX_EMAIL = 254;
export const MAX_ROW_BYTES = 64 * 1024;

const ALNUM = 'abcdefghijklmnopqrstuvwxyz0123456789';
export function shortId(prefix = ''): string {
  const bytes = randomBytes(10);
  let out = prefix;
  for (const b of bytes) out += ALNUM[b % ALNUM.length];
  return out;
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

export function cleanText(value: string, max = MAX_TEXT): string {
  return (
    value
      .replace(/\r\n?/g, '\n')
      // eslint-disable-next-line no-control-regex
      .replace(/[\u0000-\u0008\u000B-\u001F\u007F\u202A-\u202E\u2066-\u2069]/g, '')
      .slice(0, max)
  );
}

const URL_SCHEMES = new Set(['http', 'https', 'mailto', 'tel']);

export function cleanUrl(value: string): string | undefined {
  const v = cleanText(value, 2000).trim();
  if (!v) return undefined;
  const m = /^([a-z][a-z0-9+.-]*):/i.exec(v);
  if (m && !URL_SCHEMES.has(m[1].toLowerCase())) return undefined;
  if (v.startsWith('//')) return undefined;
  return v;
}

export function getOptions(typeOptions: unknown): SelectOption[] {
  const raw = (typeOptions as TypeOptions)?.options;
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((o) => o && typeof o.id === 'string' && typeof o.name === 'string')
    .map((o) => ({
      id: cleanText(o.id, 40),
      name: cleanText(o.name, 200),
      color: OPTION_COLORS.includes(o.color as any) ? o.color : 'gray',
      ...(OPTION_CATEGORIES.includes((o as any).category) ? { category: (o as any).category as OptionCategory } : {}),
    }));
}

export function sanitizeTypeOptions(type: PropertyType, input: unknown): TypeOptions | null {
  const raw = (input ?? {}) as Record<string, unknown>;
  if (type === 'date') {
    return { includeTime: raw.includeTime === true };
  }
  if (type === 'number') {
    const out: TypeOptions = {};
    if (Number.isInteger(raw.decimals)) out.decimals = Math.min(Math.max(raw.decimals as number, 0), 6);
    if ((NUMBER_FORMATS as readonly string[]).includes(raw.format as string) && raw.format !== 'plain') {
      out.format = raw.format;
      if (raw.format === 'currency') out.currency = /^[A-Z]{3}$/.test(String(raw.currency)) ? raw.currency : 'EUR';
    }
    return Object.keys(out).length ? out : null;
  }
  if (type === 'select' || type === 'status' || type === 'multiSelect') {
    const seen = new Set<string>();
    const options = getOptions(input).filter((o) => {
      if (!o.id || !o.name.trim() || seen.has(o.id)) return false;
      seen.add(o.id);
      return true;
    });
    const withCategory = options.map((o) =>
      type === 'status'
        ? { ...o, category: o.category ?? ('todo' as OptionCategory) }
        : (({ category, ...rest }) => rest)(o),
    );
    return { options: withCategory.slice(0, MAX_OPTIONS) };
  }
  if (type === 'person') {
    return { multiple: raw.multiple === true };
  }
  return null;
}

export function parseDate(value: unknown): string | null {
  if (value && typeof value === 'object' && 'start' in (value as any)) {
    return parseDate((value as any).start);
  }
  if (typeof value !== 'string') return null;
  const v = value.trim();
  if (ISO_DATE.test(v)) return validDate(v);
  const iso = v.match(/^(\d{4}-\d{2}-\d{2})[T ]/);
  if (iso) return validDate(iso[1]);
  const de = v.match(/^(\d{1,2})\.(\d{1,2})\.(\d{4})$/);
  if (de) {
    return validDate(`${de[3]}-${de[2].padStart(2, '0')}-${de[1].padStart(2, '0')}`);
  }
  return null;
}

const DATE_TIME = /^(\d{4}-\d{2}-\d{2})[T ](\d{2}):(\d{2})/;

export function parseDateTime(value: unknown): string | null {
  if (typeof value !== 'string') return parseDate(value);
  const m = value.trim().match(DATE_TIME);
  if (m) {
    const day = validDate(m[1]);
    const h = Number(m[2]);
    const min = Number(m[3]);
    if (!day || h > 23 || min > 59) return null;
    return `${day}T${m[2]}:${m[3]}`;
  }
  const de = value.trim().match(/^(\d{1,2})\.(\d{1,2})\.(\d{4}),?\s+(\d{1,2}):(\d{2})$/);
  if (de) {
    return parseDateTime(
      `${de[3]}-${de[2].padStart(2, '0')}-${de[1].padStart(2, '0')}T${de[4].padStart(2, '0')}:${de[5]}`,
    );
  }
  return parseDate(value);
}

function validDate(v: string): string | null {
  const d = new Date(`${v}T00:00:00Z`);
  return !isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v ? v : null;
}

export function cleanEmail(value: string): string | undefined {
  const v = cleanText(value, MAX_EMAIL + 1).trim();
  if (!v || v.length > MAX_EMAIL || /[\s\n]/.test(v)) return undefined;
  return /^[^\s@<>()[\]\\,;:"]+@[^\s@<>()[\]\\,;:"]+\.[^\s@<>()[\]\\,;:"]{2,}$/.test(v) ? v : undefined;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function sanitizeCell(type: PropertyType, typeOptions: unknown, value: unknown): unknown {
  if (value === null || value === undefined || value === '') return undefined;
  switch (type) {
    case 'text': {
      const t = cleanText(typeof value === 'string' ? value : String(value));
      return t === '' ? undefined : t;
    }
    case 'longText': {
      const t = cleanText(typeof value === 'string' ? value : String(value), MAX_LONG_TEXT);
      return t.trim() === '' ? undefined : t;
    }
    case 'url':
      return typeof value === 'string' ? cleanUrl(value) : undefined;
    case 'email':
      return typeof value === 'string' ? cleanEmail(value) : undefined;
    case 'person': {
      const list = (Array.isArray(value) ? value : [value]).filter((v) => typeof v === 'string' && UUID.test(v)) as string[];
      const multiple = (typeOptions as any)?.multiple === true;
      const out = [...new Set(list.map((v) => v.toLowerCase()))].slice(0, multiple ? MAX_PEOPLE : 1);
      return out.length ? out : undefined;
    }
    case 'createdAt':
    case 'updatedAt':
    case 'lastEditedBy':
    case 'formula':
      return undefined;
    case 'number': {
      const n = typeof value === 'number' ? value : Number(String(value).replace(',', '.'));
      return Number.isFinite(n) && Math.abs(n) <= 1e15 ? n : undefined;
    }
    case 'checkbox':
      return value === true ? true : undefined;
    case 'select':
    case 'status': {
      const ids = new Set(getOptions(typeOptions).map((o) => o.id));
      return typeof value === 'string' && ids.has(value) ? value : undefined;
    }
    case 'multiSelect': {
      if (!Array.isArray(value)) return undefined;
      const ids = new Set(getOptions(typeOptions).map((o) => o.id));
      const out = [...new Set(value.filter((v) => typeof v === 'string' && ids.has(v)))];
      return out.length ? out : undefined;
    }
    case 'date': {
      const obj = value && typeof value === 'object' ? (value as Record<string, unknown>) : { start: value };
      const withTime = (typeOptions as any)?.includeTime === true;
      const parse = (v: unknown) => (withTime ? parseDateTime(v) : parseDate(v));
      const start = parse(obj.start);
      if (!start) return undefined;
      const end = obj.end !== undefined && obj.end !== null && obj.end !== '' ? parse(obj.end) : null;
      return end && end > start ? { start, end } : { start };
    }
  }
  return undefined;
}

export function assertRowSize(cells: unknown): void {
  const size = Buffer.byteLength(JSON.stringify(cells ?? {}), 'utf8');
  if (size > MAX_ROW_BYTES) {
    throw new RangeError(`A row may hold at most ${MAX_ROW_BYTES / 1024} KB of data`);
  }
}

export function cellToText(type: PropertyType, typeOptions: unknown, value: unknown): string {
  if (value === undefined || value === null) return '';
  const options = getOptions(typeOptions);
  const name = (id: unknown) => options.find((o) => o.id === id)?.name ?? '';
  switch (type) {
    case 'select':
    case 'status':
      return name(value);
    case 'person':
    case 'createdAt':
    case 'updatedAt':
    case 'lastEditedBy':
    case 'formula':
      return '';
    case 'multiSelect':
      return Array.isArray(value) ? value.map(name).filter(Boolean).join(', ') : '';
    case 'date':
      return parseDateTime((value as any)?.start ?? value) ?? '';
    case 'checkbox':
      return value === true ? 'true' : '';
    default:
      return String(value);
  }
}

const TRUTHY = new Set(['true', '1', 'x', 'ja', 'yes', 'y', 'j', '✓', '✔']);

export function convertCells(
  from: { type: PropertyType; typeOptions: unknown },
  to: { type: PropertyType; typeOptions: unknown },
  values: unknown[],
): { values: unknown[]; typeOptions: TypeOptions | null } {
  if (isFixedType(from.type) || isFixedType(to.type)) {
    return { values: values.map(() => undefined), typeOptions: sanitizeTypeOptions(to.type, to.typeOptions) };
  }
  const options = [...getOptions(to.typeOptions)];
  const isChoice = (t: string) => isSingleChoice(t) || t === 'multiSelect';
  if (isChoice(from.type) && isChoice(to.type) && options.length === 0) {
    options.push(...getOptions(from.typeOptions));
  }
  const optionFor = (label: string): string | undefined => {
    const name = cleanText(label, 200).trim();
    if (!name) return undefined;
    const found = options.find((o) => o.name.toLowerCase() === name.toLowerCase());
    if (found) return found.id;
    if (options.length >= MAX_OPTIONS) return undefined;
    const opt = { id: shortId('o'), name, color: OPTION_COLORS[options.length % OPTION_COLORS.length] };
    options.push(opt);
    return opt.id;
  };

  const toNumber = numberParserFor(values.filter((v): v is string => typeof v === 'string'));
  const out = values.map((value) => {
    if (value === undefined || value === null) return undefined;
    if (from.type === to.type) return value;
    if (isSingleChoice(from.type) && isSingleChoice(to.type)) return value;
    if (isSingleChoice(from.type) && to.type === 'multiSelect') return [value];
    if (from.type === 'multiSelect' && isSingleChoice(to.type)) {
      return Array.isArray(value) ? value[0] : undefined;
    }
    const text = cellToText(from.type, from.typeOptions, value);
    switch (to.type) {
      case 'text':
      case 'longText':
      case 'url':
      case 'email':
        if (from.type === 'date' && (value as any)?.end) return `${text} – ${(value as any).end}`;
        return text || undefined;
      case 'number': {
        if (from.type === 'checkbox') return value === true ? 1 : undefined;
        const n = toNumber(text) ?? (/^[+-]?\d+(\.\d+)?(e[+-]?\d+)?$/i.test(text) ? Number(text) : NaN);
        return Number.isFinite(n) ? n : undefined;
      }
      case 'checkbox':
        if (from.type === 'number') return value !== 0 ? true : undefined;
        return TRUTHY.has(text.trim().toLowerCase()) ? true : undefined;
      case 'select':
      case 'status':
        return optionFor(from.type === 'multiSelect' ? text.split(',')[0] : text);
      case 'multiSelect': {
        const ids = text.split(',').map(optionFor).filter(Boolean);
        return ids.length ? [...new Set(ids)] : undefined;
      }
      case 'date': {
        const parse = (to.typeOptions as any)?.includeTime ? parseDateTime : parseDate;
        const [first, last] = text.split(' – ');
        const start = parse(first);
        const end = last ? parse(last) : null;
        if (!start || (last && !end)) return undefined;
        return end ? { start, end } : { start };
      }
    }
    return undefined;
  });

  const typeOptions = isChoice(to.type)
    ? sanitizeTypeOptions(to.type, { options })
    : sanitizeTypeOptions(to.type, to.typeOptions);
  return { values: out, typeOptions };
}

const FILTER_OPERATORS = ['contains', 'is', 'isNot', 'isEmpty', 'isNotEmpty', 'checked', 'unchecked'];

export function sanitizeViewConfig(input: unknown): Record<string, unknown> {
  const c = (input && typeof input === 'object' ? input : {}) as Record<string, any>;
  const str = (v: unknown, max = 60) => (typeof v === 'string' ? cleanText(v, max) : undefined);
  const out: Record<string, unknown> = {};
  if (Array.isArray(c.sorts)) {
    out.sorts = c.sorts
      .slice(0, 5)
      .map((s: any) => ({ propertyId: str(s?.propertyId), direction: s?.direction === 'desc' ? 'desc' : 'asc' }))
      .filter((s: any) => s.propertyId);
  }
  if (Array.isArray(c.filters)) {
    out.filters = c.filters
      .slice(0, 10)
      .map((f: any) => ({
        propertyId: str(f?.propertyId),
        operator: FILTER_OPERATORS.includes(f?.operator) ? f.operator : 'contains',
        value:
          typeof f?.value === 'string' || typeof f?.value === 'number'
            ? cleanText(String(f.value), 500)
            : undefined,
      }))
      .filter((f: any) => f.propertyId);
  }
  if (Array.isArray(c.hiddenPropertyIds)) {
    out.hiddenPropertyIds = c.hiddenPropertyIds.map((v: unknown) => str(v)).filter(Boolean).slice(0, 200);
  }
  if (c.propertyWidths && typeof c.propertyWidths === 'object') {
    const widths: Record<string, number> = {};
    for (const [k, v] of Object.entries(c.propertyWidths).slice(0, 200)) {
      if (typeof v === 'number' && v >= 60 && v <= 1200) widths[cleanText(k, 60)] = Math.round(v);
    }
    out.propertyWidths = widths;
  }
  for (const key of ['groupByPropertyId', 'datePropertyId', 'colorPropertyId', 'endPropertyId']) {
    if (typeof c[key] === 'string') out[key] = str(c[key]);
  }
  if (Array.isArray(c.hiddenGroups)) {
    out.hiddenGroups = c.hiddenGroups.map((v: unknown) => str(v)).filter(Boolean).slice(0, 200);
  }
  return out;
}

export function keepUnknownOptions(
  current: unknown,
  wanted: Record<string, unknown>,
  knownIds: string[] | undefined,
): Record<string, unknown> {
  if (!knownIds || !Array.isArray(wanted.options)) return wanted;
  const seen = new Set([...knownIds, ...wanted.options.map((o: any) => o?.id)]);
  return { ...wanted, options: [...wanted.options, ...getOptions(current).filter((o) => !seen.has(o.id))] };
}

export type OptionOp =
  | { op: 'add'; name: string; color?: string }
  | { op: 'rename'; optionId: string; name: string }
  | { op: 'move'; optionId: string; direction: -1 | 1 }
  | { op: 'remove'; optionId: string };

export const MAX_OPTION_NAME = 60;

export function applyOptionOp(
  options: SelectOption[],
  change: OptionOp,
  opts: { status: boolean; newId?: () => string } = { status: false },
): { options: SelectOption[]; error?: string; notFound?: boolean } {
  const newId = opts.newId ?? (() => shortId('o'));
  const next = options.map((o) => ({ ...o }));
  if (change.op === 'add') {
    const name = cleanText(change.name ?? '', MAX_OPTION_NAME).replace(/\s+/g, ' ').trim();
    if (!name) return { options, error: 'The name is empty' };
    if (next.length >= MAX_OPTIONS) return { options, error: 'Too many options' };
    const color = OPTION_COLORS.includes(change.color as any) ? (change.color as string) : OPTION_COLORS[next.length % OPTION_COLORS.length];
    next.push({ id: newId(), name, color, ...(opts.status ? { category: 'todo' as OptionCategory } : {}) });
    return { options: next };
  }
  const index = next.findIndex((o) => o.id === change.optionId);
  if (index < 0) return { options, error: 'Option not found', notFound: true };
  if (change.op === 'rename') {
    const name = cleanText(change.name ?? '', MAX_OPTION_NAME).replace(/\s+/g, ' ').trim();
    if (!name) return { options, error: 'The name is empty' };
    next[index].name = name;
  } else if (change.op === 'move') {
    const to = index + (change.direction === -1 ? -1 : 1);
    if (to >= 0 && to < next.length) [next[index], next[to]] = [next[to], next[index]];
  } else if (change.op === 'remove') {
    next.splice(index, 1);
  }
  return { options: next };
}
