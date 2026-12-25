import 'reflect-metadata';
import { GUARDS_METADATA, METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { REQUIRE_SESSION_AUTH_KEY } from '../../common/decorators/require-session-auth.decorator';
import { API_KEY_SCOPE_KEY } from '../../common/decorators/api-key-scope.decorator';
import { BaseController } from './base.controller';
import {
  MAX_ROW_BYTES,
  applyOptionOp,
  PROPERTY_TYPES,
  assertRowSize,
  cleanText,
  cleanUrl,
  convertCells,
  isComputedType,
  keepUnknownOptions,
  isFixedType,
  parseDate,
  parseDateTime,
  sanitizeCell,
  sanitizeTypeOptions,
  sanitizeViewConfig,
} from './base.util';

const opts = { options: [{ id: 'o1', name: 'Offen', color: 'blue' }, { id: 'o2', name: 'Fertig', color: 'green' }] };

describe('Texte', () => {
  it('removes control characters (jsonb does not accept \\u0000) and direction switches', () => {
    expect(cleanText('a\u0000b\u0007c\u202Ed')).toBe('abcd');
    expect(cleanText('a\r\nb')).toBe('a\nb');
    expect(cleanText('Tab\tbleibt')).toBe('Tab\tbleibt');
  });

  it('truncates to the upper limit', () => {
    expect(cleanText('x'.repeat(20000)).length).toBe(10000);
  });

  it('text cells: empty is cleared, numbers become text', () => {
    expect(sanitizeCell('text', null, 'Notiz')).toBe('Notiz');
    expect(sanitizeCell('text', null, '')).toBeUndefined();
    expect(sanitizeCell('text', null, 42)).toBe('42');
  });
});

describe('Links', () => {
  it('allows http, https, mailto, tel and text without a scheme', () => {
    for (const ok of ['https://example.org/a?b=1', 'http://example.org', 'mailto:a@b.de', 'tel:+4930123', 'example.org', 'Notiz zur Sache']) {
      expect(cleanUrl(ok)).toBe(ok);
    }
  });

  it('rejects dangerous schemes and protocol-relative addresses', () => {
    for (const bad of ['javascript:alert(1)', 'JaVaScRiPt:alert(1)', 'data:text/html,<script>', 'vbscript:x', 'file:///etc/passwd', '//evil.example/x', 'blob:abc']) {
      expect(cleanUrl(bad)).toBeUndefined();
      expect(sanitizeCell('url', null, bad)).toBeUndefined();
    }
  });
});

describe('Zellen', () => {
  it('number: comma, limits, junk', () => {
    expect(sanitizeCell('number', null, '3,5')).toBe(3.5);
    expect(sanitizeCell('number', null, 'abc')).toBeUndefined();
    expect(sanitizeCell('number', null, Infinity)).toBeUndefined();
    expect(sanitizeCell('number', null, 1e20)).toBeUndefined();
  });

  it('checkbox only true', () => {
    expect(sanitizeCell('checkbox', null, true)).toBe(true);
    expect(sanitizeCell('checkbox', null, false)).toBeUndefined();
    expect(sanitizeCell('checkbox', null, 'true')).toBeUndefined();
  });

  it('select only with known options', () => {
    expect(sanitizeCell('select', opts, 'o1')).toBe('o1');
    expect(sanitizeCell('select', opts, 'fremd')).toBeUndefined();
    expect(sanitizeCell('multiSelect', opts, ['o1', 'o2', 'o1', 'x'])).toEqual(['o1', 'o2']);
    expect(sanitizeCell('multiSelect', opts, 'o1')).toBeUndefined();
  });

  it('date: formats, invalid days, range', () => {
    expect(parseDate('2026-12-14')).toBe('2026-12-14');
    expect(parseDate('14.12.2026')).toBe('2026-12-14');
    expect(parseDate('2026-02-30')).toBeNull();
    expect(parseDate('morgen')).toBeNull();
    expect(parseDateTime('2026-12-14T09:30')).toBe('2026-12-14T09:30');
    expect(parseDateTime('2026-12-14T25:00')).toBeNull();
    expect(sanitizeCell('date', { includeTime: false }, { start: '2026-12-14', end: '2026-12-20' })).toEqual({ start: '2026-12-14', end: '2026-12-20' });
    expect(sanitizeCell('date', { includeTime: false }, { start: '2026-12-14', end: '2026-12-01' })).toEqual({ start: '2026-12-14' });
  });

  it('formula is a type, but its value can never be written from input', () => {
    expect((PROPERTY_TYPES as readonly string[]).includes('formula')).toBe(true);
    expect(sanitizeCell('formula' as any, null, '=1+1')).toBeUndefined();
    expect(sanitizeCell('formula' as any, null, 42)).toBeUndefined();
    expect(sanitizeCell('formula' as any, null, { err: 'x' })).toBeUndefined();
  });

  it('rows are size-limited', () => {
    expect(() => assertRowSize({ a: 'x'.repeat(1000) })).not.toThrow();
    expect(() => assertRowSize({ a: 'x'.repeat(MAX_ROW_BYTES) })).toThrow(/at most/);
  });
});

describe('type options', () => {
  it('cleans options and removes duplicates and empties', () => {
    const r = sanitizeTypeOptions('select', { options: [{ id: 'a', name: 'A', color: 'red' }, { id: 'a', name: 'B', color: 'red' }, { id: 'b', name: '  ', color: 'red' }, { id: 'c', name: 'C', color: 'neon' }] });
    expect(r?.options).toEqual([{ id: 'a', name: 'A', color: 'red' }, { id: 'c', name: 'C', color: 'gray' }]);
  });

  it('limits the number of options', () => {
    const many = Array.from({ length: 300 }, (_, i) => ({ id: `o${i}`, name: `N${i}`, color: 'gray' }));
    expect(sanitizeTypeOptions('multiSelect', { options: many })?.options).toHaveLength(200);
  });
});

describe('Typwechsel', () => {
  it('Text -> Auswahl legt Optionen an', () => {
    const r = convertCells({ type: 'text', typeOptions: null }, { type: 'select', typeOptions: null }, ['Offen', 'Fertig', 'offen', undefined]);
    expect(r.typeOptions?.options).toHaveLength(2);
    expect(r.values[0]).toBe(r.values[2]);
    expect(r.values[3]).toBeUndefined();
  });

  it('number <-> checkbox, text -> date', () => {
    expect(convertCells({ type: 'number', typeOptions: null }, { type: 'checkbox', typeOptions: null }, [0, 3]).values).toEqual([undefined, true]);
    expect(convertCells({ type: 'text', typeOptions: null }, { type: 'date', typeOptions: null }, ['14.12.2026']).values).toEqual([{ start: '2026-12-14' }]);
  });
});

describe('Ansichts-Konfiguration', () => {
  it('keeps only known fields and truncates lists', () => {
    const c = sanitizeViewConfig({
      sorts: [{ propertyId: 'p1', direction: 'bogus' }, { propertyId: '' }],
      filters: [{ propertyId: 'p1', operator: 'hack', value: 'x'.repeat(900) }],
      groupByPropertyId: 'p2',
      scheduleMode: 'weekly',
      dependencies: [{ from: 'a', to: 'b' }],
      propertyWidths: { p1: 20, p2: 300 },
      evil: '<script>',
    });
    expect(c.sorts).toEqual([{ propertyId: 'p1', direction: 'asc' }]);
    expect((c.filters as any)[0].operator).toBe('contains');
    expect(((c.filters as any)[0].value as string).length).toBe(500);
    expect(c.groupByPropertyId).toBe('p2');
    expect(c.propertyWidths).toEqual({ p2: 300 });
    expect(c).not.toHaveProperty('scheduleMode');
    expect(c).not.toHaveProperty('dependencies');
    expect(c).not.toHaveProperty('evil');
  });
});

describe('BaseController: access rules', () => {
  const READ = ['info', 'rows', 'export-csv', 'people'];
  const proto = BaseController.prototype as any;
  const handlers = Object.getOwnPropertyNames(proto).filter(
    (n) => n !== 'constructor' && Reflect.getMetadata(PATH_METADATA, proto[n]) !== undefined && Reflect.getMetadata(METHOD_METADATA, proto[n]) !== undefined,
  );

  it('all endpoints behind sign-in', () => {
    expect(handlers.length).toBeGreaterThanOrEqual(14);
    expect(Reflect.getMetadata(GUARDS_METADATA, BaseController)).toBeTruthy();
  });

  it('reading with a read-only key is allowed, writing only with a session', () => {
    for (const name of handlers) {
      const path = Reflect.getMetadata(PATH_METADATA, proto[name]);
      const readOnly = READ.includes(path);
      const session = !!Reflect.getMetadata(REQUIRE_SESSION_AUTH_KEY, proto[name]);
      const scope = Reflect.getMetadata(API_KEY_SCOPE_KEY, proto[name]);
      if (readOnly) {
        expect(scope).toBe('read');
        expect(session).toBe(false);
      } else {
        expect(session).toBe(true);
      }
    }
  });
});

describe('new property types', () => {
  const U1 = '0194a1b2-1111-7000-8000-aaaaaaaaaaaa';
  const U2 = '0194a1b2-2222-7000-8000-bbbbbbbbbbbb';

  it('email: only valid, single-line addresses', () => {
    expect(sanitizeCell('email', null, ' anna.mueller@amt.example.de ')).toBe('anna.mueller@amt.example.de');
    for (const bad of ['kein-at', 'a@b', 'a b@c.de', 'a@b.de\nb@c.de', 'a@b.de, c@d.de', '<a@b.de>', 'a@b.de;c@d.de', '"x"@b.de', 'a@@b.de', 'x'.repeat(260) + '@b.de'])
      expect(sanitizeCell('email', null, bad)).toBeUndefined();
    expect(sanitizeCell('email', null, 42)).toBeUndefined();
  });

  it('long text: line breaks stay, control characters do not, limit 25,000', () => {
    expect(sanitizeCell('longText', null, 'a\r\nb\u0000c')).toBe('a\nbc');
    expect(sanitizeCell('longText', null, 'x'.repeat(30000))).toHaveLength(25000);
    expect(sanitizeCell('longText', null, '   ')).toBeUndefined();
  });

  it('status like select: only known options', () => {
    const t = { options: [{ id: 'o1', name: 'Offen', color: 'gray', category: 'todo' }] };
    expect(sanitizeCell('status', t, 'o1')).toBe('o1');
    expect(sanitizeCell('status', t, 'x')).toBeUndefined();
  });

  it('status options get levels, select options do not', () => {
    const input = { options: [{ id: 'o1', name: 'A', color: 'gray' }, { id: 'o2', name: 'B', color: 'red', category: 'complete' }, { id: 'o3', name: 'C', color: 'red', category: 'boese' }] };
    expect((sanitizeTypeOptions('status', input) as any).options.map((o: any) => o.category)).toEqual(['todo', 'complete', 'todo']);
    expect((sanitizeTypeOptions('select', input) as any).options.every((o: any) => !('category' in o))).toBe(true);
  });

  it('person: only valid identifiers, unique, single value without "multiple"', () => {
    expect(sanitizeCell('person', { multiple: true }, [U1, U2, U1, 'kein-uuid', 5])).toEqual([U1, U2]);
    expect(sanitizeCell('person', { multiple: false }, [U1, U2])).toEqual([U1]);
    expect(sanitizeCell('person', null, U2)).toEqual([U2]);
    expect(sanitizeCell('person', null, ['../etc', '<script>'])).toBeUndefined();
    expect(sanitizeCell('person', { multiple: true }, Array.from({ length: 300 }, (_, i) => `0194a1b2-1111-7000-8000-${String(i).padStart(12, '0')}`))).toHaveLength(100);
  });

  it('Systemfelder lassen sich nie schreiben', () => {
    for (const t of ['createdAt', 'updatedAt', 'lastEditedBy'] as const) {
      expect(sanitizeCell(t, null, '2020-01-01')).toBeUndefined();
      expect(sanitizeCell(t, null, [U1])).toBeUndefined();
      expect(isComputedType(t)).toBe(true);
      expect(isFixedType(t)).toBe(true);
    }
    expect(isFixedType('person')).toBe(true);
    expect(isFixedType('text')).toBe(false);
  });

  it('number format: only known formats, currency as ISO code, decimal places limited', () => {
    expect(sanitizeTypeOptions('number', { format: 'currency', currency: 'USD', decimals: 2 })).toEqual({ decimals: 2, format: 'currency', currency: 'USD' });
    expect(sanitizeTypeOptions('number', { format: 'currency', currency: '<x>' })).toEqual({ format: 'currency', currency: 'EUR' });
    expect(sanitizeTypeOptions('number', { format: 'percent', decimals: 99 })).toEqual({ decimals: 6, format: 'percent' });
    expect(sanitizeTypeOptions('number', { format: 'evil', currency: 'USD' })).toBeNull();
    expect(sanitizeTypeOptions('number', { format: 'plain' })).toBeNull();
  });

  it('person options', () => {
    expect(sanitizeTypeOptions('person', { multiple: true })).toEqual({ multiple: true });
    expect(sanitizeTypeOptions('person', { multiple: 'ja' })).toEqual({ multiple: false });
  });

  it('type change select <-> status keeps values and options', () => {
    const sel = { options: [{ id: 'o1', name: 'Offen', color: 'blue' }] };
    const r = convertCells({ type: 'select', typeOptions: sel }, { type: 'status', typeOptions: null }, ['o1', undefined]);
    expect(r.values).toEqual(['o1', undefined]);
    expect((r.typeOptions as any).options).toEqual([{ id: 'o1', name: 'Offen', color: 'blue', category: 'todo' }]);
    const back = convertCells({ type: 'status', typeOptions: r.typeOptions }, { type: 'select', typeOptions: null }, ['o1']);
    expect(back.values).toEqual(['o1']);
    expect((back.typeOptions as any).options[0]).not.toHaveProperty('category');
  });

  it('text -> email: invalid values are dropped after validation', () => {
    const r = convertCells({ type: 'text', typeOptions: null }, { type: 'email', typeOptions: null }, ['a@b.de', 'kein mail']);
    expect(r.values.map((v) => sanitizeCell('email', null, v))).toEqual(['a@b.de', undefined]);
  });

  it('people and system fields are never converted', () => {
    expect(convertCells({ type: 'person', typeOptions: null }, { type: 'text', typeOptions: null }, [[U1]]).values).toEqual([undefined]);
    expect(convertCells({ type: 'text', typeOptions: null }, { type: 'person', typeOptions: null }, [U1]).values).toEqual([undefined]);
  });

  it('Text -> Status legt fehlende Stufen an', () => {
    const r = convertCells({ type: 'text', typeOptions: null }, { type: 'status', typeOptions: null }, ['Neu', 'neu']);
    expect((r.typeOptions as any).options).toHaveLength(1);
    expect((r.typeOptions as any).options[0].category).toBe('todo');
    expect(r.values[0]).toBe(r.values[1]);
  });
});

describe('applyOptionOp: single change to columns', () => {
  const o = (id: string, name: string, color = 'gray') => ({ id, name, color });
  const base = [o('a', 'Offen'), o('b', 'Läuft'), o('c', 'Fertig')];
  let n = 0;
  const newId = () => 'neu' + ++n;

  it('appends a column at the end (name cleaned, colour in rotation, status level "todo")', () => {
    const r = applyOptionOp(base, { op: 'add', name: '  Pau\u0000siert  ' }, { status: false, newId });
    expect(r.options.map((x) => x.name)).toEqual(['Offen', 'Läuft', 'Fertig', 'Pausiert']);
    expect(r.options[3].id).toMatch(/^neu/);
    expect(r.options[3].category).toBeUndefined();
    expect(applyOptionOp(base, { op: 'add', name: 'X' }, { status: true, newId }).options[3].category).toBe('todo');
    expect(applyOptionOp(base, { op: 'add', name: 'X', color: 'unbekannt' }, { status: false, newId }).options[3].color).not.toBe('unbekannt');
  });

  it('concurrent changes by different people are not lost (each applies to the current state)', () => {
    const afterA = applyOptionOp(base, { op: 'add', name: 'Von Anna' }, { status: false, newId }).options;
    const afterB = applyOptionOp(afterA, { op: 'add', name: 'Von Ben' }, { status: false, newId }).options;
    expect(afterB.map((x) => x.name)).toEqual(['Offen', 'Läuft', 'Fertig', 'Von Anna', 'Von Ben']);
  });

  it('renames, moves (edges stay) and removes', () => {
    expect(applyOptionOp(base, { op: 'rename', optionId: 'b', name: ' In Arbeit ' }).options[1].name).toBe('In Arbeit');
    expect(applyOptionOp(base, { op: 'move', optionId: 'a', direction: 1 }).options.map((x) => x.id)).toEqual(['b', 'a', 'c']);
    expect(applyOptionOp(base, { op: 'move', optionId: 'a', direction: -1 }).options.map((x) => x.id)).toEqual(['a', 'b', 'c']);
    expect(applyOptionOp(base, { op: 'move', optionId: 'c', direction: 1 }).options.map((x) => x.id)).toEqual(['a', 'b', 'c']);
    expect(applyOptionOp(base, { op: 'remove', optionId: 'b' }).options.map((x) => x.id)).toEqual(['a', 'c']);
  });

  it('errors without change: empty name, unknown option, too many options; the input stays unchanged', () => {
    expect(applyOptionOp(base, { op: 'add', name: ' \u0000 ' }).error).toBe('The name is empty');
    expect(applyOptionOp(base, { op: 'rename', optionId: 'a', name: '  ' }).error).toBe('The name is empty');
    const missing = applyOptionOp(base, { op: 'remove', optionId: 'x' });
    expect(missing.error).toBe('Option not found');
    expect(missing.notFound).toBe(true);
    const full = Array.from({ length: 200 }, (_, i) => o('i' + i, 'n' + i));
    expect(applyOptionOp(full, { op: 'add', name: 'zu viel' }).error).toBe('Too many options');
    expect(base.map((x) => x.name)).toEqual(['Offen', 'Läuft', 'Fertig']);
  });

  it('long names are truncated', () => {
    expect(applyOptionOp(base, { op: 'add', name: 'x'.repeat(200) }).options[3].name).toHaveLength(60);
  });
});


describe('conversion keeps what it can', () => {
  const convert = (from: any, to: any, values: unknown[], opts: any = {}) =>
    convertCells({ type: from, typeOptions: opts }, { type: to, typeOptions: opts }, values).values;

  it('text to number reads German and English notation', () => {
    expect(convert('text', 'number', ['1.000', '1.234,50', '7', 'x'])).toEqual([1000, 1234.5, 7, undefined]);
    expect(convert('text', 'number', ['1.234', '0.5'])).toEqual([1.234, 0.5]);
  });

  it('a date range survives the way to text and back', () => {
    const range = { start: '2026-12-01', end: '2026-12-05' };
    const text = convert('date', 'text', [range]);
    expect(text).toEqual(['2026-12-01 – 2026-12-05']);
    expect(convert('text', 'date', text)).toEqual([range]);
  });
});

describe('options changed by two people at the same time', () => {
  const o = (id: string) => ({ id, name: id.toUpperCase(), color: 'blue' });

  it('keeps an option the editor never saw, but removes one the editor deleted', () => {
    const stored = { options: [o('a'), o('b'), o('new')] };
    const merged: any = keepUnknownOptions(stored, { options: [o('a'), o('mine')] }, ['a', 'b']);
    expect(merged.options.map((x: any) => x.id)).toEqual(['a', 'mine', 'new']);
  });

  it('replaces the list when nothing is known about the editor', () => {
    expect(keepUnknownOptions({ options: [o('a')] }, { options: [] }, undefined)).toEqual({ options: [] });
  });
});
