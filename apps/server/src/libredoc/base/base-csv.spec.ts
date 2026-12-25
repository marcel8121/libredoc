import {
  buildCsv,
  csvCell,
  decodeCsv,
  detectDelimiter,
  inferColumnType,
  neutralizeCsvCell,
  parseCsv,
  parseLooseNumber,
  serializeCsv,
  typeColumn,
  uniqueNames,
  unneutralize,
} from './base-csv';

const P = (type: any, typeOptions: any = null) => ({ id: 'p1', name: 'N', type, typeOptions });

describe('CSV export: formula injection', () => {
  it.each(['=1+1', '+1', '-2+3', '@SUM(A1)', '\t=1', '\r=1', ' =1+1', '=HYPERLINK("http://x","y")'])(
    'entschaerft %j',
    (v) => expect(neutralizeCsvCell(v)).toBe(`'${v}`),
  );
  it.each(['Hallo', '1=1', 'a-b', 'mail@example.org', '', "'schon"])('leaves %j unchanged', (v) =>
    expect(neutralizeCsvCell(v)).toBe(v),
  );

  it('text cells, option names, URLs and column headers are neutralised, numbers are not', () => {
    const opts = { options: [{ id: 'o1', name: '=evil', color: 'gray' }, { id: 'o2', name: '-x', color: 'gray' }] };
    expect(csvCell(P('text'), '=cmd|calc', ';')).toBe("'=cmd|calc");
    expect(csvCell(P('url'), '@evil', ';')).toBe("'@evil");
    expect(csvCell(P('select', opts), 'o1', ';')).toBe("'=evil");
    expect(csvCell(P('multiSelect', opts), ['o1', 'o2'], ';')).toBe("'=evil, -x");
    expect(csvCell(P('number'), -5, ',')).toBe('-5');
    const csv = buildCsv([{ id: 'p1', name: '=Spalte', type: 'text', typeOptions: null }], [{ cells: { p1: '+1' } }], ';', false);
    expect(csv).toBe("'=Spalte\r\n'+1\r\n");
  });

  it('numbers with decimal comma for ";", point for ","', () => {
    expect(csvCell(P('number'), 1.5, ';')).toBe('1,5');
    expect(csvCell(P('number'), 1.5, ',')).toBe('1.5');
  });

  it('checkbox, date, range', () => {
    expect(csvCell(P('checkbox'), true, ';')).toBe('true');
    expect(csvCell(P('checkbox'), undefined, ';')).toBe('false');
    expect(csvCell(P('date'), { start: '2026-12-24' }, ';')).toBe('2026-12-24');
    expect(csvCell(P('date'), { start: '2026-12-24', end: '2026-12-26' }, ';')).toBe('2026-12-24/2026-12-26');
  });

  it('BOM and quotation marks', () => {
    const csv = buildCsv([{ id: 'p1', name: 'A;B', type: 'text', typeOptions: null }], [{ cells: { p1: 'sagt "hi"\nneu' } }]);
    expect(csv.startsWith('\uFEFF')).toBe(true);
    expect(csv).toContain('"A;B"');
    expect(csv).toContain('"sagt ""hi""\nneu"');
  });
});

describe('CSV lesen', () => {
  it('RFC 4180: quotes, line break inside a field, CRLF, empty lines', () => {
    const r = parseCsv('a;b\r\n"x;1";"zeile1\nzeile2"\r\n\r\n"q""q";\r\n', ';');
    expect(r.rows).toEqual([['a', 'b'], ['x;1', 'zeile1\nzeile2'], ['q"q', '']]);
  });

  it('without a trailing line break', () => {
    expect(parseCsv('a,b\n1,2', ',').rows).toEqual([['a', 'b'], ['1', '2']]);
  });

  it('limits: rows and columns are cut off and reported', () => {
    const rows = Array.from({ length: 20 }, (_, i) => `${i},x,y,z`).join('\n');
    const r = parseCsv(rows, ',', { maxRows: 5, maxCols: 2 });
    expect(r.rows).toHaveLength(5);
    expect(r.rows.every((x) => x.length === 2)).toBe(true);
    expect(r.truncatedRows).toBe(true);
    expect(r.truncatedColumns).toBe(true);
  });

  it('cell length is limited', () => {
    const r = parseCsv('a\n' + 'x'.repeat(50_000), ',', { maxRows: 10, maxCols: 5, maxCell: 100 });
    expect(r.rows[1][0]).toHaveLength(100);
  });

  it('round trip: export and import yield the same values', () => {
    const rows = [['Name', 'Wert'], ['a;b', 'sagt "hi"'], ['zeile\nzwei', '']];
    expect(parseCsv(serializeCsv(rows, ';'), ';').rows).toEqual(rows);
  });
});

describe('encoding and delimiters', () => {
  it('UTF-8 with BOM', () => {
    expect(decodeCsv(Buffer.from('\uFEFFÄpfel;Birnen', 'utf8'))).toEqual({ text: 'Äpfel;Birnen', encoding: 'utf-8' });
  });
  it('Windows-1252 (Excel) is detected', () => {
    const buf = Buffer.from([0x4d, 0xfc, 0x6c, 0x6c, 0x65, 0x72]);
    expect(decodeCsv(buf)).toEqual({ text: 'Müller', encoding: 'windows-1252' });
  });
  it('delimiters: semicolon, comma, tab; commas in quotes do not count', () => {
    expect(detectDelimiter('a;b;c\n1;2;3')).toBe(';');
    expect(detectDelimiter('a,b,c\n1,2,3')).toBe(',');
    expect(detectDelimiter('a\tb\n1\t2')).toBe('\t');
    expect(detectDelimiter('"a,b";c\n"1,2";3')).toBe(';');
    expect(detectDelimiter('nurein Wert')).toBe(';');
  });
});

describe('Zahlen', () => {
  it.each([
    ['1', 1], ['-3', -3], ['1,5', 1.5], ['3.14', 3.14], ['1.234,56', 1234.56], ['1,234.56', 1234.56],
    ['1.234', 1234], ['1.234.567', 1234567], ['1,234,567', 1234567], ['0,5', 0.5], ['0', 0], ['1 234,5', 1234.5], ['-1.234,5', -1234.5], ['0.5', 0.5],
  ])('%s -> %s', (s, n) => expect(parseLooseNumber(s)).toBe(n));
  it.each(['0123', '+49 170', '+5', '0049 170 123', '12 34', '12a', '', 'abc', '1e5', '1.2.3,4', '1,23,456', '--1', '1.234,5,6', '12345678901234567890123456'])(
    '%j ist keine Zahl',
    (s) => expect(parseLooseNumber(s)).toBeNull(),
  );
});

describe('detect type', () => {
  it('number, date, date with time, URL, checkbox, select, text', () => {
    expect(inferColumnType(['1', '2,5', '', '1.000'])).toEqual({ type: 'number' });
    expect(inferColumnType(['24.12.2026', '2026-12-25'])).toEqual({ type: 'date', includeTime: false });
    expect(inferColumnType(['2026-12-24 10:30', '24.12.2026'])).toEqual({ type: 'date', includeTime: true });
    expect(inferColumnType(['https://a.example', 'http://b.example'])).toEqual({ type: 'url' });
    expect(inferColumnType(['ja', 'nein', 'Ja', ''])).toEqual({ type: 'checkbox' });
    expect(inferColumnType(['offen', 'erledigt', 'offen', 'erledigt', 'offen', 'offen'])).toEqual({ type: 'select' });
    expect(inferColumnType(['a', 'b', 'c', 'd', 'e'])).toEqual({ type: 'text' });
    expect(inferColumnType([])).toEqual({ type: 'text' });
  });
  it('0/1 are numbers, not checkboxes; postcodes with a leading zero stay text', () => {
    expect(inferColumnType(['0', '1', '1'])).toEqual({ type: 'number' });
    expect(inferColumnType(['01067', '80331'])).toEqual({ type: 'text' });
  });
  it('javascript: links are not URLs', () => {
    expect(inferColumnType(['javascript:alert(1)', 'https://a.example']).type).not.toBe('url');
  });
});

describe('convert column', () => {
  it('Zahl', () => {
    expect(typeColumn(['1,5', '', 'x'], { type: 'number' }).values).toEqual([1.5, undefined, undefined]);
  });
  it('date and date with time', () => {
    expect(typeColumn(['24.12.2026', 'kaputt'], { type: 'date', includeTime: false }).values).toEqual([{ start: '2026-12-24' }, undefined]);
    expect(typeColumn(['2026-12-24 10:30'], { type: 'date', includeTime: true }).values).toEqual([{ start: '2026-12-24T10:30' }]);
  });
  it('checkbox only for true values', () => {
    expect(typeColumn(['ja', 'nein', 'wahr', ''], { type: 'checkbox' }).values).toEqual([true, undefined, true, undefined]);
  });
  it('select creates options, same names case-insensitively', () => {
    const c = typeColumn(['Offen', 'offen', 'Fertig'], { type: 'select' });
    const opts = (c.typeOptions as any).options;
    expect(opts.map((o: any) => o.name)).toEqual(['Offen', 'Fertig']);
    expect(c.values[0]).toBe(c.values[1]);
    expect(c.values[0]).toBe(opts[0].id);
  });
  it('text: control characters removed, round trip of neutralising', () => {
    expect(typeColumn(["'=1+1", 'a\u0000b\u202ec', ''], { type: 'text' }).values).toEqual(['=1+1', 'abc', undefined]);
    expect(unneutralize("'=1")).toBe('=1');
    expect(unneutralize("'hallo")).toBe("'hallo");
  });
  it('URL: disallowed schemes are rejected', () => {
    expect(typeColumn(['javascript:alert(1)', 'https://ok.example'], { type: 'url' }).values).toEqual([undefined, 'https://ok.example']);
  });
  it('formulas are never evaluated, only stored as text', () => {
    expect(typeColumn(['=SUM(A1:A2)'], { type: 'text' }).values).toEqual(['=SUM(A1:A2)']);
  });
});

describe('column names', () => {
  it('unique, never empty, without neutralisation', () => {
    expect(uniqueNames(['A', 'a', '', "'=x", 'A'])).toEqual(['A', 'a 2', 'Column 3', '=x', 'A 3']);
  });
});

describe('CSV with new types', () => {
  const U1 = '0194a1b2-1111-7000-8000-aaaaaaaaaaaa';
  const people = new Map([[U1, '=Anna Muster'], ['0194a1b2-2222-7000-8000-bbbbbbbbbbbb', 'Ben Beispiel']]);

  it('person: names instead of identifiers, neutralised; unknown ones dropped', () => {
    const p = { id: 'p', name: 'Zustaendig', type: 'person' as const, typeOptions: { multiple: true } };
    expect(csvCell(p, [U1, '0194a1b2-2222-7000-8000-bbbbbbbbbbbb', 'unbekannt'], ';', { people })).toBe("'=Anna Muster, Ben Beispiel");
    expect(csvCell(p, undefined, ';', { people })).toBe('');
  });

  it('system fields come from the row, "changed by" as name', () => {
    const row = { createdAt: new Date('2026-01-02T03:04:05Z'), updatedAt: '2026-02-03T04:05:06.000Z', lastUpdatedById: '0194a1b2-2222-7000-8000-bbbbbbbbbbbb' };
    expect(csvCell({ id: 'a', name: 'A', type: 'createdAt', typeOptions: null }, undefined, ';', { row })).toBe('2026-01-02T03:04:05.000Z');
    expect(csvCell({ id: 'a', name: 'A', type: 'updatedAt', typeOptions: null }, undefined, ';', { row })).toBe('2026-02-03T04:05:06.000Z');
    expect(csvCell({ id: 'a', name: 'A', type: 'lastEditedBy', typeOptions: null }, undefined, ';', { row, people })).toBe('Ben Beispiel');
    expect(csvCell({ id: 'a', name: 'A', type: 'lastEditedBy', typeOptions: null }, undefined, ';', { row: {}, people })).toBe('');
  });

  it('long text and email are neutralised, status like select', () => {
    expect(csvCell({ id: 'a', name: 'A', type: 'longText', typeOptions: null }, '=1+1\nzweite', ';')).toBe("'=1+1\nzweite");
    expect(csvCell({ id: 'a', name: 'A', type: 'email', typeOptions: null }, 'a@b.de', ';')).toBe('a@b.de');
    const t = { options: [{ id: 'o1', name: 'Erledigt', color: 'green', category: 'complete' }] };
    expect(csvCell({ id: 'a', name: 'A', type: 'status', typeOptions: t }, 'o1', ';')).toBe('Erledigt');
  });

  it('import detects email and long text', () => {
    expect(inferColumnType(['a@b.de', 'c@d.org'])).toEqual({ type: 'email' });
    expect(inferColumnType(['a@b.de', 'kein mail', 'x', 'y'])).toEqual({ type: 'text' });
    expect(inferColumnType(['kurz', 'mehrzeilig\nText'])).toEqual({ type: 'longText' });
    expect(inferColumnType(['x'.repeat(600), 'y'])).toEqual({ type: 'longText' });
  });

  it('long-text column keeps line breaks, email column validates', () => {
    expect(typeColumn(['a\nb', ''], { type: 'longText' }).values).toEqual(['a\nb', undefined]);
    expect(typeColumn(['a@b.de', 'kaputt'], { type: 'email' }).values).toEqual(['a@b.de', undefined]);
  });
});

describe('notation of numbers and separators', () => {
  it('finds the delimiter although a cell spans several lines', () => {
    const text = 'name,note\na,"line1\nline2; more"\nb,x\n';
    expect(detectDelimiter(text)).toBe(',');
    expect(parseCsv(text, ',').rows).toEqual([['name', 'note'], ['a', 'line1\nline2; more'], ['b', 'x']]);
  });

  it('never treats a leading zero as a thousands group', () => {
    expect(parseLooseNumber('0.125')).toBe(0.125);
    expect(parseLooseNumber('1.000')).toBe(1000);
  });

  it('decides from the whole column what a dot means', () => {
    expect(typeColumn(['3.141', '2.5'], { type: 'number' }).values).toEqual([3.141, 2.5]);
    expect(typeColumn(['3.141', '2,5'], { type: 'number' }).values).toEqual([3141, 2.5]);
    expect(typeColumn(['1.500', '2.000'], { type: 'number' }).values).toEqual([1500, 2000]);
  });
});
