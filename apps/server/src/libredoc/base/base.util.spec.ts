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
  isFixedType,
  parseDate,
  parseDateTime,
  sanitizeCell,
  sanitizeTypeOptions,
  sanitizeViewConfig,
} from './base.util';

const opts = { options: [{ id: 'o1', name: 'Offen', color: 'blue' }, { id: 'o2', name: 'Fertig', color: 'green' }] };

describe('Texte', () => {
  it('entfernt Steuerzeichen (jsonb vertraegt kein \\u0000) und Richtungs-Umschalter', () => {
    expect(cleanText('a\u0000b\u0007c\u202Ed')).toBe('abcd');
    expect(cleanText('a\r\nb')).toBe('a\nb');
    expect(cleanText('Tab\tbleibt')).toBe('Tab\tbleibt');
  });

  it('kuerzt auf die Obergrenze', () => {
    expect(cleanText('x'.repeat(20000)).length).toBe(10000);
  });

  it('Textzellen: leer wird geleert, Zahlen werden zu Text', () => {
    expect(sanitizeCell('text', null, 'Notiz')).toBe('Notiz');
    expect(sanitizeCell('text', null, '')).toBeUndefined();
    expect(sanitizeCell('text', null, 42)).toBe('42');
  });
});

describe('Links', () => {
  it('erlaubt http, https, mailto, tel und Text ohne Schema', () => {
    for (const ok of ['https://example.org/a?b=1', 'http://example.org', 'mailto:a@b.de', 'tel:+4930123', 'example.org', 'Notiz zur Sache']) {
      expect(cleanUrl(ok)).toBe(ok);
    }
  });

  it('verwirft gefaehrliche Schemata und protokollrelative Adressen', () => {
    for (const bad of ['javascript:alert(1)', 'JaVaScRiPt:alert(1)', 'data:text/html,<script>', 'vbscript:x', 'file:///etc/passwd', '//evil.example/x', 'blob:abc']) {
      expect(cleanUrl(bad)).toBeUndefined();
      expect(sanitizeCell('url', null, bad)).toBeUndefined();
    }
  });
});

describe('Zellen', () => {
  it('Zahl: Komma, Grenzen, Muell', () => {
    expect(sanitizeCell('number', null, '3,5')).toBe(3.5);
    expect(sanitizeCell('number', null, 'abc')).toBeUndefined();
    expect(sanitizeCell('number', null, Infinity)).toBeUndefined();
    expect(sanitizeCell('number', null, 1e20)).toBeUndefined();
  });

  it('Checkbox nur true', () => {
    expect(sanitizeCell('checkbox', null, true)).toBe(true);
    expect(sanitizeCell('checkbox', null, false)).toBeUndefined();
    expect(sanitizeCell('checkbox', null, 'true')).toBeUndefined();
  });

  it('Auswahl nur mit bekannten Optionen', () => {
    expect(sanitizeCell('select', opts, 'o1')).toBe('o1');
    expect(sanitizeCell('select', opts, 'fremd')).toBeUndefined();
    expect(sanitizeCell('multiSelect', opts, ['o1', 'o2', 'o1', 'x'])).toEqual(['o1', 'o2']);
    expect(sanitizeCell('multiSelect', opts, 'o1')).toBeUndefined();
  });

  it('Datum: Formate, ungueltige Tage, Bereich', () => {
    expect(parseDate('2026-12-14')).toBe('2026-12-14');
    expect(parseDate('14.12.2026')).toBe('2026-12-14');
    expect(parseDate('2026-02-30')).toBeNull();
    expect(parseDate('morgen')).toBeNull();
    expect(parseDateTime('2026-12-14T09:30')).toBe('2026-12-14T09:30');
    expect(parseDateTime('2026-12-14T25:00')).toBeNull();
    expect(sanitizeCell('date', { includeTime: false }, { start: '2026-12-14', end: '2026-12-20' })).toEqual({ start: '2026-12-14', end: '2026-12-20' });
    expect(sanitizeCell('date', { includeTime: false }, { start: '2026-12-14', end: '2026-12-01' })).toEqual({ start: '2026-12-14' });
  });

  it('Formel ist ein Typ, ihr Wert laesst sich aber nie aus Eingaben schreiben', () => {
    expect((PROPERTY_TYPES as readonly string[]).includes('formula')).toBe(true);
    expect(sanitizeCell('formula' as any, null, '=1+1')).toBeUndefined();
    expect(sanitizeCell('formula' as any, null, 42)).toBeUndefined();
    expect(sanitizeCell('formula' as any, null, { err: 'x' })).toBeUndefined();
  });

  it('Zeilen sind in der Groesse begrenzt', () => {
    expect(() => assertRowSize({ a: 'x'.repeat(1000) })).not.toThrow();
    expect(() => assertRowSize({ a: 'x'.repeat(MAX_ROW_BYTES) })).toThrow(/at most/);
  });
});

describe('Typ-Optionen', () => {
  it('bereinigt Optionen und entfernt Doppelte und Leere', () => {
    const r = sanitizeTypeOptions('select', { options: [{ id: 'a', name: 'A', color: 'red' }, { id: 'a', name: 'B', color: 'red' }, { id: 'b', name: '  ', color: 'red' }, { id: 'c', name: 'C', color: 'neon' }] });
    expect(r?.options).toEqual([{ id: 'a', name: 'A', color: 'red' }, { id: 'c', name: 'C', color: 'gray' }]);
  });

  it('begrenzt die Zahl der Optionen', () => {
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

  it('Zahl <-> Checkbox, Text -> Datum', () => {
    expect(convertCells({ type: 'number', typeOptions: null }, { type: 'checkbox', typeOptions: null }, [0, 3]).values).toEqual([undefined, true]);
    expect(convertCells({ type: 'text', typeOptions: null }, { type: 'date', typeOptions: null }, ['14.12.2026']).values).toEqual([{ start: '2026-12-14' }]);
  });
});

describe('Ansichts-Konfiguration', () => {
  it('behaelt nur bekannte Felder und kuerzt Listen', () => {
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

describe('BaseController: Zugriffsregeln', () => {
  const READ = ['info', 'rows', 'export-csv', 'people']; // export-csv: Lesen, Seitenrechte und Export-Sperre gelten
  const proto = BaseController.prototype as any;
  const handlers = Object.getOwnPropertyNames(proto).filter(
    (n) => n !== 'constructor' && Reflect.getMetadata(PATH_METADATA, proto[n]) !== undefined && Reflect.getMetadata(METHOD_METADATA, proto[n]) !== undefined,
  );

  it('alle Endpunkte hinter Anmeldung', () => {
    expect(handlers.length).toBeGreaterThanOrEqual(14);
    expect(Reflect.getMetadata(GUARDS_METADATA, BaseController)).toBeTruthy();
  });

  it('Lesen mit nur lesendem Schluessel erlaubt, Schreiben nur mit Sitzung', () => {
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

describe('Neue Eigenschaftstypen', () => {
  const U1 = '0194a1b2-1111-7000-8000-aaaaaaaaaaaa';
  const U2 = '0194a1b2-2222-7000-8000-bbbbbbbbbbbb';

  it('E-Mail: nur gueltige, einzeilige Adressen', () => {
    expect(sanitizeCell('email', null, ' anna.mueller@amt.example.de ')).toBe('anna.mueller@amt.example.de');
    for (const bad of ['kein-at', 'a@b', 'a b@c.de', 'a@b.de\nb@c.de', 'a@b.de, c@d.de', '<a@b.de>', 'a@b.de;c@d.de', '"x"@b.de', 'a@@b.de', 'x'.repeat(260) + '@b.de'])
      expect(sanitizeCell('email', null, bad)).toBeUndefined();
    expect(sanitizeCell('email', null, 42)).toBeUndefined();
  });

  it('Langtext: Zeilenumbrueche bleiben, Steuerzeichen nicht, Grenze 25.000', () => {
    expect(sanitizeCell('longText', null, 'a\r\nb\u0000c')).toBe('a\nbc');
    expect(sanitizeCell('longText', null, 'x'.repeat(30000))).toHaveLength(25000);
    expect(sanitizeCell('longText', null, '   ')).toBeUndefined();
  });

  it('Status wie Auswahl: nur bekannte Optionen', () => {
    const t = { options: [{ id: 'o1', name: 'Offen', color: 'gray', category: 'todo' }] };
    expect(sanitizeCell('status', t, 'o1')).toBe('o1');
    expect(sanitizeCell('status', t, 'x')).toBeUndefined();
  });

  it('Status-Optionen bekommen Stufen, Auswahl-Optionen keine', () => {
    const input = { options: [{ id: 'o1', name: 'A', color: 'gray' }, { id: 'o2', name: 'B', color: 'red', category: 'complete' }, { id: 'o3', name: 'C', color: 'red', category: 'boese' }] };
    expect((sanitizeTypeOptions('status', input) as any).options.map((o: any) => o.category)).toEqual(['todo', 'complete', 'todo']);
    expect((sanitizeTypeOptions('select', input) as any).options.every((o: any) => !('category' in o))).toBe(true);
  });

  it('Person: nur gueltige Kennungen, eindeutig, Einzelwert ohne "multiple"', () => {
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

  it('Zahlenformat: nur bekannte Formate, Waehrung als ISO-Code, Nachkommastellen begrenzt', () => {
    expect(sanitizeTypeOptions('number', { format: 'currency', currency: 'USD', decimals: 2 })).toEqual({ decimals: 2, format: 'currency', currency: 'USD' });
    expect(sanitizeTypeOptions('number', { format: 'currency', currency: '<x>' })).toEqual({ format: 'currency', currency: 'EUR' });
    expect(sanitizeTypeOptions('number', { format: 'percent', decimals: 99 })).toEqual({ decimals: 6, format: 'percent' });
    expect(sanitizeTypeOptions('number', { format: 'evil', currency: 'USD' })).toBeNull();
    expect(sanitizeTypeOptions('number', { format: 'plain' })).toBeNull();
  });

  it('Person-Optionen', () => {
    expect(sanitizeTypeOptions('person', { multiple: true })).toEqual({ multiple: true });
    expect(sanitizeTypeOptions('person', { multiple: 'ja' })).toEqual({ multiple: false });
  });

  it('Typwechsel Auswahl <-> Status behaelt Werte und Optionen', () => {
    const sel = { options: [{ id: 'o1', name: 'Offen', color: 'blue' }] };
    const r = convertCells({ type: 'select', typeOptions: sel }, { type: 'status', typeOptions: null }, ['o1', undefined]);
    expect(r.values).toEqual(['o1', undefined]);
    expect((r.typeOptions as any).options).toEqual([{ id: 'o1', name: 'Offen', color: 'blue', category: 'todo' }]);
    const back = convertCells({ type: 'status', typeOptions: r.typeOptions }, { type: 'select', typeOptions: null }, ['o1']);
    expect(back.values).toEqual(['o1']);
    expect((back.typeOptions as any).options[0]).not.toHaveProperty('category');
  });

  it('Text -> E-Mail: ungueltige Werte fallen nach der Pruefung weg', () => {
    const r = convertCells({ type: 'text', typeOptions: null }, { type: 'email', typeOptions: null }, ['a@b.de', 'kein mail']);
    expect(r.values.map((v) => sanitizeCell('email', null, v))).toEqual(['a@b.de', undefined]);
  });

  it('Personen und Systemfelder werden nie umgewandelt', () => {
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

describe('applyOptionOp: einzelne Änderung an Spalten', () => {
  const o = (id: string, name: string, color = 'gray') => ({ id, name, color });
  const base = [o('a', 'Offen'), o('b', 'Läuft'), o('c', 'Fertig')];
  let n = 0;
  const newId = () => 'neu' + ++n;

  it('hängt eine Spalte hinten an (Name bereinigt, Farbe reihum, bei Status Stufe "todo")', () => {
    const r = applyOptionOp(base, { op: 'add', name: '  Pau\u0000siert  ' }, { status: false, newId });
    expect(r.options.map((x) => x.name)).toEqual(['Offen', 'Läuft', 'Fertig', 'Pausiert']);
    expect(r.options[3].id).toMatch(/^neu/);
    expect(r.options[3].category).toBeUndefined();
    expect(applyOptionOp(base, { op: 'add', name: 'X' }, { status: true, newId }).options[3].category).toBe('todo');
    expect(applyOptionOp(base, { op: 'add', name: 'X', color: 'unbekannt' }, { status: false, newId }).options[3].color).not.toBe('unbekannt');
  });

  it('gleichzeitige Änderungen verschiedener Personen gehen nicht verloren (jede wirkt auf den aktuellen Stand)', () => {
    const afterA = applyOptionOp(base, { op: 'add', name: 'Von Anna' }, { status: false, newId }).options;
    const afterB = applyOptionOp(afterA, { op: 'add', name: 'Von Ben' }, { status: false, newId }).options;
    expect(afterB.map((x) => x.name)).toEqual(['Offen', 'Läuft', 'Fertig', 'Von Anna', 'Von Ben']);
  });

  it('benennt um, verschiebt (Ränder bleiben) und entfernt', () => {
    expect(applyOptionOp(base, { op: 'rename', optionId: 'b', name: ' In Arbeit ' }).options[1].name).toBe('In Arbeit');
    expect(applyOptionOp(base, { op: 'move', optionId: 'a', direction: 1 }).options.map((x) => x.id)).toEqual(['b', 'a', 'c']);
    expect(applyOptionOp(base, { op: 'move', optionId: 'a', direction: -1 }).options.map((x) => x.id)).toEqual(['a', 'b', 'c']);
    expect(applyOptionOp(base, { op: 'move', optionId: 'c', direction: 1 }).options.map((x) => x.id)).toEqual(['a', 'b', 'c']);
    expect(applyOptionOp(base, { op: 'remove', optionId: 'b' }).options.map((x) => x.id)).toEqual(['a', 'c']);
  });

  it('Fehler ohne Änderung: leerer Name, unbekannte Option, zu viele Optionen; die Eingabe bleibt unverändert', () => {
    expect(applyOptionOp(base, { op: 'add', name: ' \u0000 ' }).error).toBe('The name is empty');
    expect(applyOptionOp(base, { op: 'rename', optionId: 'a', name: '  ' }).error).toBe('The name is empty');
    const missing = applyOptionOp(base, { op: 'remove', optionId: 'x' });
    expect(missing.error).toBe('Option not found');
    expect(missing.notFound).toBe(true);
    const full = Array.from({ length: 200 }, (_, i) => o('i' + i, 'n' + i));
    expect(applyOptionOp(full, { op: 'add', name: 'zu viel' }).error).toBe('Too many options');
    expect(base.map((x) => x.name)).toEqual(['Offen', 'Läuft', 'Fertig']);
  });

  it('lange Namen werden gekürzt', () => {
    expect(applyOptionOp(base, { op: 'add', name: 'x'.repeat(200) }).options[3].name).toHaveLength(60);
  });
});

