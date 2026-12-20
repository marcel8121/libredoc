import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { DummyDriver, Kysely, PostgresAdapter, PostgresIntrospector, PostgresQueryCompiler } from 'kysely';
import { BaseCsvService } from './base-csv.service';
import { CSV_MAX_BYTES } from './base-csv';

const WS = '99999999-9999-4999-8999-999999999999';
const SPACE = '11111111-1111-4111-8111-111111111111';
const PAGE = '22222222-2222-4222-8222-222222222222';
const user: any = { id: 'u1', workspaceId: WS, locale: 'de-DE' };

/** Echter Postgres-Compiler, kein Datenbankzugriff: merkt sich SQL und Parameter (auch in Transaktionen). */
function fakeDb() {
  const log: { sql: string; params: readonly unknown[] }[] = [];
  const driver = new (class extends DummyDriver {
    async acquireConnection() {
      return {
        async executeQuery(q: any) {
          log.push({ sql: q.sql, params: q.parameters });
          return { rows: [] };
        },
        async *streamQuery() {},
      } as any;
    }
  })();
  const db = new Kysely<any>({
    dialect: {
      createAdapter: () => new PostgresAdapter(),
      createDriver: () => driver,
      createIntrospector: (d) => new PostgresIntrospector(d),
      createQueryCompiler: () => new PostgresQueryCompiler(),
    },
  });
  return { db, log };
}

function build(over: { target?: any; canExport?: any } = {}) {
  const { db, log } = fakeDb();
  const bases: any = {
    findBasePage: jest.fn().mockResolvedValue({ id: PAGE, spaceId: SPACE, workspaceId: WS, title: 'Aufgaben' }),
    listProperties: jest.fn().mockResolvedValue([
      { id: 'p1', name: 'Name', type: 'text', typeOptions: null },
      { id: 'p2', name: 'Menge', type: 'number', typeOptions: null },
    ]),
    rows: jest.fn().mockResolvedValue({ items: [{ cells: { p1: '=EVIL()', p2: -3 } }, { cells: { p1: 'ok' } }] }),
    resolveCreateTarget: jest.fn().mockImplementation(over.target ?? (async () => SPACE)),
  };
  const pageService: any = {
    create: jest.fn().mockResolvedValue({ id: PAGE, slugId: 'slug', spaceId: SPACE, workspaceId: WS, title: 'daten' }),
  };
  const pageAccess: any = {
    validateCanView: jest.fn().mockResolvedValue(undefined),
    validateCanExport: jest.fn().mockImplementation(over.canExport ?? (async () => undefined)),
  };
  const audit = { log: jest.fn() };
  const svc = new BaseCsvService(db as any, bases, pageService, pageAccess, audit as any);
  return { svc, bases, pageService, pageAccess, audit, log };
}

const csv = (s: string) => Buffer.from(s, 'utf8');
// Der Test-Compiler kennt den camelCase-Adapter des Kerns nicht: Tabellen heissen hier wie im Code (baseRows)
const inserts = (log: any[], table: string) => log.filter((l) => new RegExp(`insert into "${table}"`, 'i').test(l.sql));

describe('BaseCsvService.exportCsv', () => {
  it('liefert die Datei mit Entschaerfung, schreibt Audit ohne Inhalt', async () => {
    const { svc, audit } = build();
    const r = await svc.exportCsv(user, WS, PAGE);
    expect(r.csv.startsWith('\uFEFF')).toBe(true);
    expect(r.csv).toContain("'=EVIL()");
    expect(r.csv).toContain('-3'.replace('.', ','));
    expect(audit.log).toHaveBeenCalledTimes(1);
    const entry = audit.log.mock.calls[0][0];
    expect(entry).toMatchObject({ event: 'base.exported', resourceId: PAGE, metadata: { format: 'csv', rows: 2 } });
    expect(JSON.stringify(entry)).not.toContain('EVIL');
  });

  it('bei gesperrtem Export: nichts gelesen, kein Audit', async () => {
    const { svc, bases, audit } = build({ canExport: async () => { throw new ForbiddenException(); } });
    await expect(svc.exportCsv(user, WS, PAGE)).rejects.toThrow(ForbiddenException);
    expect(bases.rows).not.toHaveBeenCalled();
    expect(audit.log).not.toHaveBeenCalled();
  });

  it('ohne Leserecht: nichts gelesen', async () => {
    const { svc, bases, pageAccess } = build();
    pageAccess.validateCanView.mockRejectedValue(new ForbiddenException());
    await expect(svc.exportCsv(user, WS, PAGE)).rejects.toThrow(ForbiddenException);
    expect(pageAccess.validateCanExport).not.toHaveBeenCalled();
    expect(bases.rows).not.toHaveBeenCalled();
  });
});

describe('BaseCsvService.importCsv', () => {
  it('legt Seite, Eigenschaften, Ansicht und Zeilen an; erste Spalte bleibt Text und Titel', async () => {
    const { svc, log, pageService, audit } = build();
    const r = await svc.importCsv(user, WS, {
      buffer: csv('Nummer;Menge;Fertig\n001;1,5;ja\n002;2.000;nein\n003;3;ja\n004;4;ja\n\n005;5;nein\n'),
      fileName: 'Daten 2026.csv',
      spaceId: SPACE,
    });
    expect(r).toMatchObject({ rows: 5, columns: 3, skippedRows: 0, truncatedRows: false, delimiter: ';', encoding: 'utf-8' });
    expect(pageService.create.mock.calls[0][2]).toMatchObject({ title: 'Daten 2026', spaceId: SPACE });
    const props = inserts(log, 'baseProperties');
    expect(props).toHaveLength(3);
    expect(props[0].params).toEqual(expect.arrayContaining(['Nummer', 'text', true]));
    expect(props[1].params).toEqual(expect.arrayContaining(['Menge', 'number']));
    expect(props[2].params).toEqual(expect.arrayContaining(['Fertig', 'checkbox']));
    expect(inserts(log, 'baseViews')).toHaveLength(1);
    const rows = inserts(log, 'baseRows');
    expect(rows.length).toBeGreaterThanOrEqual(1);
    // fuehrende Nullen bleiben erhalten (Text), Zahl mit Dezimalkomma wird Zahl
    const cellsJson = JSON.stringify(rows.flatMap((x) => x.params));
    expect(cellsJson).toContain('001');
    expect(cellsJson).toContain('1.5');
    // Audit: nur Mengen, nie Dateiname oder Zelleninhalt
    const entry = audit.log.mock.calls[0][0];
    expect(entry).toMatchObject({ event: 'base.created', metadata: { source: 'csv', rows: 5, properties: 3 } });
    expect(JSON.stringify(entry)).not.toMatch(/Daten 2026|001/);
  });

  it('Formeln werden als Text gespeichert, nie ausgewertet', async () => {
    const { svc, log } = build();
    await svc.importCsv(user, WS, { buffer: csv('Name\n=SUM(A1:A2)\n"=HYPERLINK(""http://x"")"\n'), fileName: 'f.csv', spaceId: SPACE });
    const all = JSON.stringify(inserts(log, 'baseRows').flatMap((x) => x.params));
    expect(all).toContain('=SUM(A1:A2)');
  });

  it('Recht wird vor dem Lesen der Datei geprueft', async () => {
    const { svc, log, pageService } = build({ target: async () => { throw new ForbiddenException(); } });
    await expect(svc.importCsv(user, WS, { buffer: csv('a\n1'), fileName: 'f.csv', spaceId: SPACE })).rejects.toThrow(ForbiddenException);
    expect(pageService.create).not.toHaveBeenCalled();
    expect(log).toHaveLength(0);
  });

  it('zu grosse, leere und kopflose Dateien werden abgelehnt', async () => {
    const { svc, pageService } = build();
    await expect(svc.importCsv(user, WS, { buffer: Buffer.alloc(CSV_MAX_BYTES + 1, 97), fileName: 'f.csv', spaceId: SPACE })).rejects.toThrow(/too large/);
    await expect(svc.importCsv(user, WS, { buffer: csv(''), fileName: 'f.csv', spaceId: SPACE })).rejects.toThrow(BadRequestException);
    await expect(svc.importCsv(user, WS, { buffer: csv('\n\n'), fileName: 'f.csv', spaceId: SPACE })).rejects.toThrow(BadRequestException);
    expect(pageService.create).not.toHaveBeenCalled();
  });

  it('Windows-1252 und Komma als Trennzeichen', async () => {
    const { svc } = build();
    const buf = Buffer.concat([Buffer.from('Name,Ort\nM', 'latin1'), Buffer.from([0xfc]), Buffer.from('ller,K', 'latin1'), Buffer.from([0xf6]), Buffer.from('ln\n', 'latin1')]);
    const r = await svc.importCsv(user, WS, { buffer: buf, fileName: 'x.csv', spaceId: SPACE });
    expect(r).toMatchObject({ encoding: 'windows-1252', delimiter: ',', rows: 1, columns: 2 });
  });

  it('mehr als 5000 Zeilen und 100 Spalten werden abgeschnitten und gemeldet', async () => {
    const { svc } = build();
    const header = Array.from({ length: 105 }, (_, i) => `c${i}`).join(';');
    const rows = Array.from({ length: 5100 }, (_, i) => `${i};x`).join('\n');
    const r = await svc.importCsv(user, WS, { buffer: csv(header + '\n' + rows), fileName: 'big.csv', spaceId: SPACE });
    expect(r).toMatchObject({ rows: 5000, columns: 100, truncatedRows: true, truncatedColumns: true });
  });

  it('zu grosse Zeilen werden uebersprungen und gezaehlt', async () => {
    const { svc } = build();
    const wide = Array.from({ length: 20 }, () => 'y'.repeat(5000)).join(';');
    const header = Array.from({ length: 20 }, (_, i) => `c${i}`).join(';');
    const r = await svc.importCsv(user, WS, { buffer: csv(`${header}\n${wide}\n${'a;'.repeat(19)}b\n`), fileName: 'w.csv', spaceId: SPACE });
    expect(r.skippedRows).toBe(1);
    expect(r.rows).toBe(1);
  });

  it('Titel: Angabe, sonst Dateiname ohne Endung; Steuerzeichen raus', async () => {
    const { svc, pageService } = build();
    await svc.importCsv(user, WS, { buffer: csv('a\n1'), fileName: 'liste.csv', spaceId: SPACE, title: 'Mein\u0000 Titel' });
    expect(pageService.create.mock.calls[0][2].title).toBe('Mein Titel');
  });
});
