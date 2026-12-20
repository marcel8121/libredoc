// LibreDoc (AGPL-3.0).
import {
  MAX_OPTIONS,
  MAX_PROPERTIES,
  MAX_ROWS,
  MAX_TEXT,
  PropertyType,
  cleanEmail,
  cleanText,
  cleanUrl,
  convertCells,
  getOptions,
  parseDate,
  parseDateTime,
  sanitizeCell,
} from './base.util';

export const CSV_MAX_BYTES = 5 * 1024 * 1024;
export type CsvDelimiter = ';' | ',' | '\t';
export const DELIMITERS: CsvDelimiter[] = [';', ',', '\t'];

export function neutralizeCsvCell(value: string): string {
  return /^\s*[=+\-@\t\r]/.test(value) ? `'${value}` : value;
}

export function serializeCsv(rows: string[][], delimiter: CsvDelimiter = ';'): string {
  const quote = (f: string) =>
    /["\r\n]/.test(f) || f.includes(delimiter) || /^\s|\s$/.test(f) ? `"${f.replace(/"/g, '""')}"` : f;
  return rows.map((r) => r.map(quote).join(delimiter)).join('\r\n') + '\r\n';
}

type ExportProp = { id: string; name: string; type: PropertyType; typeOptions: unknown };
export interface CsvRowContext {
  row?: { createdAt?: unknown; updatedAt?: unknown; lastUpdatedById?: string | null };
  people?: Map<string, string>;
}

const isoOf = (v: unknown): string => {
  if (!v) return '';
  const d = v instanceof Date ? v : new Date(v as any);
  return isNaN(+d) ? '' : d.toISOString();
};

export function csvCell(prop: ExportProp, value: unknown, delimiter: CsvDelimiter, ctx: CsvRowContext = {}): string {
  if (prop.type === 'createdAt') return isoOf(ctx.row?.createdAt);
  if (prop.type === 'updatedAt') return isoOf(ctx.row?.updatedAt);
  if (prop.type === 'lastEditedBy') {
    return neutralizeCsvCell(ctx.people?.get(ctx.row?.lastUpdatedById ?? '') ?? '');
  }
  if (prop.type === 'person') {
    const names = (Array.isArray(value) ? value : []).map((id) => ctx.people?.get(String(id))).filter(Boolean);
    return neutralizeCsvCell(names.join(', '));
  }
  if (prop.type === 'formula') {
    if (value === undefined || value === null) return '';
    if (typeof value === 'number') return delimiter === ';' ? String(value).replace('.', ',') : String(value);
    if (typeof value === 'boolean') return value ? 'true' : 'false';
    if (typeof value === 'string') return neutralizeCsvCell(value);
    const v = value as { start?: unknown; err?: unknown };
    if (typeof v.start === 'string') return v.start;
    return typeof v.err === 'string' ? '#ERROR' : '';
  }
  if (prop.type === 'checkbox') return value === true ? 'true' : 'false';
  if (value === undefined || value === null) return '';
  switch (prop.type) {
    case 'number': {
      const s = typeof value === 'number' && Number.isFinite(value) ? String(value) : '';
      return delimiter === ';' ? s.replace('.', ',') : s;
    }
    case 'date': {
      const v = value as { start?: string; end?: string };
      if (!v || typeof v !== 'object' || typeof v.start !== 'string') return '';
      return v.end ? `${v.start}/${v.end}` : v.start;
    }
    case 'select':
    case 'status': {
      const name = getOptions(prop.typeOptions).find((o) => o.id === value)?.name ?? '';
      return neutralizeCsvCell(name);
    }
    case 'multiSelect': {
      const opts = getOptions(prop.typeOptions);
      const names = Array.isArray(value)
        ? value.map((id) => opts.find((o) => o.id === id)?.name).filter(Boolean)
        : [];
      return neutralizeCsvCell(names.join(', '));
    }
    default:
      return neutralizeCsvCell(typeof value === 'string' ? value : String(value));
  }
}

export function buildCsv(
  props: ExportProp[],
  rows: { cells: unknown; createdAt?: unknown; updatedAt?: unknown; lastUpdatedById?: string | null }[],
  delimiter: CsvDelimiter = ';',
  withBom = true,
  people?: Map<string, string>,
): string {
  const header = props.map((p) => neutralizeCsvCell(p.name));
  const body = rows.map((r) =>
    props.map((p) => csvCell(p, ((r.cells ?? {}) as Record<string, unknown>)[p.id], delimiter, { row: r, people })),
  );
  return (withBom ? '\uFEFF' : '') + serializeCsv([header, ...body], delimiter);
}

export function decodeCsv(buf: Buffer): { text: string; encoding: 'utf-8' | 'windows-1252' } {
  const bytes = buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf ? buf.subarray(3) : buf;
  try {
    return { text: new TextDecoder('utf-8', { fatal: true }).decode(bytes), encoding: 'utf-8' };
  } catch {
    return { text: new TextDecoder('windows-1252').decode(bytes), encoding: 'windows-1252' };
  }
}

function countOutsideQuotes(line: string, ch: string): number {
  let inQuotes = false;
  let n = 0;
  for (const c of line) {
    if (c === '"') inQuotes = !inQuotes;
    else if (!inQuotes && c === ch) n++;
  }
  return n;
}

export function detectDelimiter(text: string): CsvDelimiter {
  const lines = text.split(/\r\n|\n|\r/).filter((l) => l.trim() !== '').slice(0, 10);
  let best: CsvDelimiter = ';';
  let bestScore = 0;
  for (const d of DELIMITERS) {
    const counts = lines.map((l) => countOutsideQuotes(l, d));
    const min = Math.min(...counts);
    if (counts.length && min > 0 && min > bestScore) {
      best = d;
      bestScore = min;
    }
  }
  return best;
}

export interface ParsedCsv {
  rows: string[][];
  truncatedRows: boolean;
  truncatedColumns: boolean;
}

export function parseCsv(
  text: string,
  delimiter: CsvDelimiter,
  limits: { maxRows: number; maxCols: number; maxCell?: number } = { maxRows: MAX_ROWS + 1, maxCols: MAX_PROPERTIES },
): ParsedCsv {
  const maxCell = limits.maxCell ?? MAX_TEXT;
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;
  let wasQuoted = false;
  let truncatedRows = false;
  let truncatedColumns = false;

  const endField = () => {
    if (row.length < limits.maxCols) row.push(field);
    else truncatedColumns = true;
    field = '';
    wasQuoted = false;
  };
  const endRow = () => {
    endField();
    if (!(row.length === 1 && row[0] === '' && !wasQuoted)) {
      if (rows.length < limits.maxRows) rows.push(row);
      else truncatedRows = true;
    }
    row = [];
  };

  for (let i = 0; i < text.length; i++) {
    if (truncatedRows) break;
    const c = text[i];
    if (inQuotes) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          if (field.length < maxCell) field += '"';
          i++;
        } else inQuotes = false;
      } else if (field.length < maxCell) field += c;
    } else if (c === '"' && field === '') {
      inQuotes = true;
      wasQuoted = true;
    } else if (c === delimiter) {
      endField();
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      endRow();
    } else if (field.length < maxCell) field += c;
  }
  if (!truncatedRows && (field !== '' || row.length > 0 || wasQuoted)) endRow();
  return { rows, truncatedRows, truncatedColumns };
}

export function parseLooseNumber(raw: string): number | null {
  let s = raw.trim().replace(/\u00A0/g, ' ');
  if (!s || s.length > 24 || s.startsWith('+')) return null;
  const negative = s.startsWith('-');
  if (negative) s = s.slice(1);
  if (/\s/.test(s)) {
    if (!/^\d{1,3}( \d{3})+([.,]\d+)?$/.test(s)) return null;
    s = s.replace(/ /g, '');
  }
  if (!/^[\d.,]+$/.test(s) || /^0\d/.test(s)) return null;
  const dots = (s.match(/\./g) ?? []).length;
  const commas = (s.match(/,/g) ?? []).length;
  let normalized: string | null = null;
  if (dots && commas) {
    const dec = s.lastIndexOf('.') > s.lastIndexOf(',') ? '.' : ',';
    const thou = dec === '.' ? ',' : '.';
    const [int, frac] = [s.slice(0, s.lastIndexOf(dec)), s.slice(s.lastIndexOf(dec) + 1)];
    const group = new RegExp(`^\\d{1,3}(\\${thou}\\d{3})+$`);
    if (group.test(int) && /^\d+$/.test(frac)) normalized = int.split(thou).join('') + '.' + frac;
  } else if (commas) {
    if (commas > 1) normalized = /^\d{1,3}(,\d{3})+$/.test(s) ? s.replace(/,/g, '') : null;
    else normalized = /^\d+,\d+$/.test(s) ? s.replace(',', '.') : null;
  } else if (dots) {
    if (dots > 1) normalized = /^\d{1,3}(\.\d{3})+$/.test(s) ? s.replace(/\./g, '') : null;
    else if (/^\d{1,3}\.\d{3}$/.test(s)) normalized = s.replace('.', '');
    else normalized = /^\d+\.\d+$/.test(s) ? s : null;
  } else normalized = /^\d+$/.test(s) ? s : null;
  if (normalized === null) return null;
  const n = Number(normalized) * (negative ? -1 : 1);
  return Number.isFinite(n) && Math.abs(n) <= 1e15 ? n : null;
}

const BOOL_WORDS = new Set(['true', 'false', 'ja', 'nein', 'yes', 'no', 'wahr', 'falsch', 'x', 'j', 'n', 'y']);
const BOOL_TRUE = new Set(['true', 'ja', 'yes', 'wahr', 'x', 'j', 'y', '1']);
const HAS_TIME = /[T ]\d{1,2}:\d{2}/;

export interface ColumnGuess {
  type: PropertyType;
  includeTime?: boolean;
}

export function inferColumnType(values: string[]): ColumnGuess {
  const filled = values.map((v) => v.trim()).filter((v) => v !== '');
  if (filled.length === 0) return { type: 'text' };
  const lower = filled.map((v) => v.toLowerCase());
  if (lower.every((v) => BOOL_WORDS.has(v) || v === '0' || v === '1') && lower.some((v) => BOOL_WORDS.has(v))) {
    return { type: 'checkbox' };
  }
  if (filled.every((v) => parseLooseNumber(v) !== null)) return { type: 'number' };
  if (filled.every((v) => parseDateTime(v) !== null)) {
    return { type: 'date', includeTime: filled.some((v) => HAS_TIME.test(v)) };
  }
  if (filled.every((v) => /^https?:\/\//i.test(v) && cleanUrl(v) !== undefined)) return { type: 'url' };
  if (filled.every((v) => cleanEmail(v) !== undefined)) return { type: 'email' };
  const distinct = new Set(lower);
  if (filled.length >= 4 && distinct.size <= 12 && distinct.size * 2 <= filled.length && filled.every((v) => v.length <= 60)) {
    return { type: 'select' };
  }
  if (values.some((v) => v.includes('\n') || v.length > 500)) return { type: 'longText' };
  return { type: 'text' };
}

export function unneutralize(value: string): string {
  return /^'\s*[=+\-@\t\r]/.test(value) ? value.slice(1) : value;
}

export interface TypedColumn {
  type: PropertyType;
  typeOptions: Record<string, unknown> | null;
  values: unknown[];
}

export function typeColumn(rawValues: string[], guess: ColumnGuess): TypedColumn {
  const texts = rawValues.map((v) => cleanText(unneutralize(v)).trim());
  let values: unknown[];
  let typeOptions: Record<string, unknown> | null = null;
  switch (guess.type) {
    case 'number':
      values = texts.map((t) => parseLooseNumber(t) ?? undefined);
      break;
    case 'date':
      typeOptions = { includeTime: guess.includeTime === true };
      values = texts.map((t) => (guess.includeTime ? parseDateTime(t) : parseDate(t)) ?? undefined).map((s) => (s ? { start: s } : undefined));
      break;
    case 'checkbox':
      values = texts.map((t) => (BOOL_TRUE.has(t.toLowerCase()) ? true : undefined));
      break;
    case 'select':
    case 'multiSelect': {
      const conv = convertCells(
        { type: 'text', typeOptions: null },
        { type: guess.type, typeOptions: { options: [] } },
        texts,
      );
      values = conv.values;
      typeOptions = conv.typeOptions as Record<string, unknown>;
      if (getOptions(typeOptions).length >= MAX_OPTIONS) return typeColumn(rawValues, { type: 'text' });
      break;
    }
    case 'url':
      values = texts.map((t) => cleanUrl(t));
      break;
    case 'email':
      values = texts.map((t) => cleanEmail(t));
      break;
    case 'longText':
      values = rawValues.map((v) => cleanText(unneutralize(v), 25_000).trim() || undefined);
      break;
    default:
      values = texts.map((t) => (t === '' ? undefined : t));
  }
  const checked = values.map((v) => sanitizeCell(guess.type, typeOptions, v));
  return { type: guess.type, typeOptions, values: checked };
}

export function uniqueNames(headers: string[]): string[] {
  const seen = new Set<string>();
  return headers.map((raw, i) => {
    const base = cleanText(unneutralize(raw)).replace(/\s+/g, ' ').trim().slice(0, 200) || `Column ${i + 1}`;
    let name = base;
    for (let n = 2; seen.has(name.toLowerCase()); n++) name = `${base} ${n}`.slice(0, 200);
    seen.add(name.toLowerCase());
    return name;
  });
}
