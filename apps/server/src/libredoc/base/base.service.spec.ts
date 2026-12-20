import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { BaseService } from './base.service';

const WS = 'w1';
const user: any = { id: 'u1', workspaceId: WS, locale: 'de-DE' };
const basePage: any = { id: 'p1', slugId: 's1', title: 'Board', spaceId: 'sp', workspaceId: WS, isBase: true, deletedAt: null };

function build(page: any, opts: { canView?: boolean; canEdit?: boolean } = {}) {
  const pageRepo = { findById: jest.fn().mockResolvedValue(page) };
  const pageAccess = {
    validateCanView: jest.fn(async () => { if (opts.canView === false) throw new ForbiddenException(); }),
    validateCanEdit: jest.fn(async () => { if (opts.canEdit === false) throw new ForbiddenException(); }),
    validateCanViewWithPermissions: jest.fn(async () => { if (opts.canView === false) throw new ForbiddenException(); return { canEdit: opts.canEdit !== false }; }),
  };
  // sehr kleine Kysely-Attrappe: jede Abfrage liefert leere Ergebnisse
  const chain: any = new Proxy(function () {}, {
    get: (_t, prop) => {
      if (prop === 'execute') return async () => [];
      if (prop === 'executeTakeFirst') return async () => undefined;
      return () => chain;
    },
  });
  const db: any = { selectFrom: () => chain, insertInto: () => chain, updateTable: () => chain, deleteFrom: () => chain };
  const audit = { log: jest.fn() };
  const cardFiles = { deleteRows: jest.fn(async () => ({ deleted: 0, filePaths: [] })), removeFromStorage: jest.fn() };
  const svc = new BaseService(db, pageRepo as any, {} as any, pageAccess as any, {} as any, audit as any, cardFiles as any);
  return { svc, pageAccess, audit, cardFiles };
}

describe('BaseService: Seitenrechte und Zugriff', () => {
  it('Seite, die keine Base ist, gilt als nicht gefunden', async () => {
    const { svc } = build({ ...basePage, isBase: false });
    await expect(svc.info(user, WS, 'p1')).rejects.toThrow(NotFoundException);
    await expect(svc.rows(user, WS, 'p1')).rejects.toThrow(NotFoundException);
  });

  it('Seiten im Papierkorb, unbekannte und fremde Seiten: nicht gefunden', async () => {
    await expect(build({ ...basePage, deletedAt: new Date() }).svc.rows(user, WS, 'p1')).rejects.toThrow(NotFoundException);
    await expect(build(undefined).svc.rows(user, WS, 'p1')).rejects.toThrow(NotFoundException);
    await expect(build({ ...basePage, workspaceId: 'anderer' }).svc.rows(user, WS, 'p1')).rejects.toThrow(NotFoundException);
  });

  it('ohne Leserecht auf der Seite gibt es weder Info noch Zeilen', async () => {
    const { svc } = build(basePage, { canView: false });
    await expect(svc.info(user, WS, 'p1')).rejects.toThrow(ForbiddenException);
    await expect(svc.rows(user, WS, 'p1')).rejects.toThrow(ForbiddenException);
  });

  it('ohne Bearbeitungsrecht kann nichts geaendert werden', async () => {
    const { svc, audit } = build(basePage, { canEdit: false });
    await expect(svc.createRow(user, WS, { pageId: 'p1' } as any)).rejects.toThrow(ForbiddenException);
    await expect(svc.updateRow(user, WS, { pageId: 'p1', rowId: 'r', cells: {} } as any)).rejects.toThrow(ForbiddenException);
    await expect(svc.deleteRows(user, WS, 'p1', ['r'])).rejects.toThrow(ForbiddenException);
    await expect(svc.moveRow(user, WS, { pageId: 'p1', rowId: 'r' } as any)).rejects.toThrow(ForbiddenException);
    await expect(svc.createProperty(user, WS, { pageId: 'p1', name: 'x', type: 'text' } as any)).rejects.toThrow(ForbiddenException);
    await expect(svc.updateProperty(user, WS, { pageId: 'p1', propertyId: 'x' } as any)).rejects.toThrow(ForbiddenException);
    await expect(svc.deleteProperty(user, WS, 'p1', 'x')).rejects.toThrow(ForbiddenException);
    await expect(svc.createView(user, WS, { pageId: 'p1', name: 'x', type: 'table' } as any)).rejects.toThrow(ForbiddenException);
    await expect(svc.updateView(user, WS, { pageId: 'p1', viewId: 'v' } as any)).rejects.toThrow(ForbiddenException);
    await expect(svc.deleteView(user, WS, 'p1', 'v')).rejects.toThrow(ForbiddenException);
    expect(audit.log).not.toHaveBeenCalled();
  });

  it('Umwandeln: nur leere Seiten, nur mit Bearbeitungsrecht', async () => {
    const page = { ...basePage, isBase: false, content: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Inhalt' }] }] }, textContent: 'Inhalt' };
    await expect(build(page).svc.convert(user, WS, { pageId: 'p1' } as any)).rejects.toThrow(BadRequestException);
    await expect(build(page, { canEdit: false }).svc.convert(user, WS, { pageId: 'p1' } as any)).rejects.toThrow(ForbiddenException);
  });
});

describe('BaseService: Zeilen löschen mit Dateien an den Karten', () => {
  it('löscht über den Dateidienst, protokolliert und räumt danach den Speicher auf', async () => {
    const { svc, audit, cardFiles } = build(basePage);
    cardFiles.deleteRows.mockResolvedValueOnce({ deleted: 2, filePaths: ['x/1', 'x/2'] });
    await expect(svc.deleteRows(user, WS, 'p1', ['r1', 'r2'])).resolves.toEqual({ deleted: 2 });
    expect(cardFiles.deleteRows).toHaveBeenCalledWith('p1', ['r1', 'r2']);
    expect(cardFiles.removeFromStorage).toHaveBeenCalledWith(['x/1', 'x/2']);
    expect(audit.log).toHaveBeenCalledTimes(1);
  });

  it('nichts gelöscht: kein Audit, kein Speicherzugriff; ohne Zeilen-IDs gar kein Aufruf', async () => {
    const { svc, audit, cardFiles } = build(basePage);
    await expect(svc.deleteRows(user, WS, 'p1', ['r1'])).resolves.toEqual({ deleted: 0 });
    expect(audit.log).not.toHaveBeenCalled();
    expect(cardFiles.removeFromStorage).not.toHaveBeenCalled();
    await svc.deleteRows(user, WS, 'p1', []);
    expect(cardFiles.deleteRows).toHaveBeenCalledTimes(1);
  });
});

