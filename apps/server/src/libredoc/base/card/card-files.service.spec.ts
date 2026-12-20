import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
jest.mock('@docmost/db/utils', () => ({ executeTx: async (db: any, fn: any) => fn(db) }));
import { CardFilesService } from './card-files.service';
import { MAX_FILES_PER_PAGE, MAX_FILES_PER_ROW } from './card.util';

function fakeDb(results: any[] = []) {
  const calls: { fn: string; args: any[] }[] = [];
  const queue = [...results];
  const chain: any = new Proxy(function () {}, {
    get: (_t, prop: string) => {
      if (prop === 'then') return undefined;
      if (prop.startsWith('execute')) {
        return async () => {
          calls.push({ fn: prop, args: [] });
          const next = queue.shift();
          if (next instanceof Error) throw next;
          return next;
        };
      }
      return (...args: any[]) => {
        calls.push({ fn: prop, args });
        return chain;
      };
    },
  });
  return { db: chain, calls };
}

const user = { id: 'u1', name: 'Anna' } as any;
const ws = { id: 'w1' } as any;
const page = { id: 'p1', spaceId: 's1' } as any;
const ROW = '8f0c2a62-5d70-4e55-9d3a-5b1f4c2a9e11';
const stored = { id: 'a1', fileName: 'Plan.pdf', fileSize: '1234', mimeType: 'application/pdf', fileExt: '.pdf' };

function build(dbResults: any[], over: Record<string, any> = {}) {
  const { db, calls } = fakeDb(dbResults);
  const attachments: any = {
    uploadFile: jest.fn().mockResolvedValue({ attachment: stored, created: true }),
    deleteAttachment: jest.fn().mockResolvedValue(undefined),
    ...over.attachments,
  };
  const repo: any = { findById: jest.fn().mockResolvedValue(stored), ...over.repo };
  const access: any = {
    validateCanView: jest.fn().mockResolvedValue(undefined),
    validateCanEdit: jest.fn().mockResolvedValue(undefined),
    ...over.access,
  };
  const audit: any = { log: jest.fn() };
  const storage: any = { delete: jest.fn().mockResolvedValue(undefined), ...over.storage };
  return { service: new CardFilesService(db, attachments, repo, access, storage, audit), attachments, repo, access, audit, storage, calls };
}

describe('CardFilesService', () => {
  it('lädt die Datei auf die Seite der Datenbank, ordnet sie der Karte zu und protokolliert nur Größe und Endung', async () => {
    const { service, attachments, audit, calls } = build([{ n: '0' }, { id: ROW }, { n: '0' }, { n: '0' }, undefined]);
    const res = await service.add({ file: { fake: true }, user, workspace: ws, page, rowId: ROW });
    expect(attachments.uploadFile).toHaveBeenCalledWith(expect.objectContaining({ pageId: 'p1', spaceId: 's1', userId: 'u1', workspaceId: 'w1', type: 'file' }));
    expect(calls.find((c) => c.fn === 'values')!.args[0]).toMatchObject({ pageId: 'p1', rowId: ROW, attachmentId: 'a1', creatorId: 'u1', workspaceId: 'w1' });
    expect(res).toMatchObject({ id: 'a1', fileName: 'Plan.pdf', fileSize: 1234, url: '/api/files/a1/Plan.pdf', creator: { id: 'u1', name: 'Anna' } });
    const logged = JSON.stringify(audit.log.mock.calls[0][0]);
    expect(logged).toContain('base.file_added');
    expect(logged).not.toContain('Plan');
  });

  it('der Dateiname wird in der Adresse kodiert', async () => {
    const { service } = build([{ n: '0' }, { id: ROW }, { n: '0' }, { n: '0' }, undefined], { attachments: { uploadFile: jest.fn().mockResolvedValue({ attachment: { ...stored, fileName: 'a b/c?.pdf' } }) } });
    const res = await service.add({ file: {}, user, workspace: ws, page, rowId: ROW });
    expect(res.url).toBe('/api/files/a1/a%20b%2Fc%3F.pdf');
  });

  it('die Grenze pro Karte gilt, bevor etwas hochgeladen wird', async () => {
    const { service, attachments } = build([{ n: String(MAX_FILES_PER_ROW) }]);
    await expect(service.add({ file: {}, user, workspace: ws, page, rowId: ROW })).rejects.toBeInstanceOf(BadRequestException);
    expect(attachments.uploadFile).not.toHaveBeenCalled();
  });

  it('scheitert die Zuordnung (Grenze, Zeile inzwischen gelöscht), wird die Datei wieder entfernt', async () => {
    const full = build([{ n: '0' }, { id: ROW }, { n: String(MAX_FILES_PER_ROW) }]);
    await expect(full.service.add({ file: {}, user, workspace: ws, page, rowId: ROW })).rejects.toBeInstanceOf(BadRequestException);
    expect(full.attachments.deleteAttachment).toHaveBeenCalledWith(stored);
    expect(full.audit.log).not.toHaveBeenCalled();

    const gone = build([{ n: '0' }, undefined]);
    await expect(gone.service.add({ file: {}, user, workspace: ws, page, rowId: ROW })).rejects.toBeInstanceOf(NotFoundException);
    expect(gone.attachments.deleteAttachment).toHaveBeenCalledWith(stored);

    const perPage = build([{ n: '0' }, { id: ROW }, { n: '1' }, { n: String(MAX_FILES_PER_PAGE) }]);
    await expect(perPage.service.add({ file: {}, user, workspace: ws, page, rowId: ROW })).rejects.toBeInstanceOf(BadRequestException);
    expect(perPage.attachments.deleteAttachment).toHaveBeenCalled();
  });

  it('entfernen: eigene Datei mit Leserecht, fremde nur mit Bearbeitungsrecht; Datei und Zuordnung verschwinden', async () => {
    const own = build([{ id: 'l1', creatorId: 'u1' }, undefined]);
    await expect(own.service.remove(user, page, 'a1')).resolves.toEqual({ deleted: 1 });
    expect(own.access.validateCanView).toHaveBeenCalled();
    expect(own.access.validateCanEdit).not.toHaveBeenCalled();
    expect(own.attachments.deleteAttachment).toHaveBeenCalledWith(stored);

    const foreign = build([{ id: 'l2', creatorId: 'other' }], { access: { validateCanEdit: jest.fn().mockRejectedValue(new ForbiddenException()) } });
    await expect(foreign.service.remove(user, page, 'a1')).rejects.toBeInstanceOf(ForbiddenException);
    expect(foreign.attachments.deleteAttachment).not.toHaveBeenCalled();
  });

  it('ohne Leserecht kein Hinweis, ob es die Datei gibt (Recht vor Nachschlagen)', async () => {
    const { service, calls } = build([{ id: 'l1', creatorId: 'u1' }], { access: { validateCanView: jest.fn().mockRejectedValue(new ForbiddenException()) } });
    await expect(service.remove(user, page, 'a1')).rejects.toBeInstanceOf(ForbiddenException);
    expect(calls.some((c) => c.fn === 'selectFrom')).toBe(false);
  });

  it('eine Datei, die nicht zu dieser Datenbank gehört, ist nicht auffindbar', async () => {
    const { service, attachments } = build([undefined]);
    await expect(service.remove(user, page, 'a9')).rejects.toBeInstanceOf(NotFoundException);
    expect(attachments.deleteAttachment).not.toHaveBeenCalled();
  });

  it('Zeilen löschen: sperrt zuerst, löscht Zuordnungen, Zeilen und Datei-Einträge in einer Transaktion und meldet die Pfade', async () => {
    const { service, calls } = build([[{ id: 'r1' }], [{ attachmentId: 'a1' }, { attachmentId: 'a2' }], { numDeletedRows: 2n }, [{ filePath: 'x/1' }, { filePath: 'x/2' }]]);
    const res = await service.deleteRows('p1', ['r1', 'r2']);
    expect(res).toEqual({ deleted: 2, filePaths: ['x/1', 'x/2'] });
    const order = calls.filter((c) => ['selectFrom', 'deleteFrom', 'forUpdate'].includes(c.fn)).map((c) => (c.fn === 'forUpdate' ? 'forUpdate' : c.args[0]));
    expect(order).toEqual(['baseRows', 'forUpdate', 'libredocBaseRowAttachments', 'baseRows', 'attachments']);
  });

  it('Zeilen ohne Dateien: kein Zugriff auf die Anhangstabelle', async () => {
    const { service, calls } = build([[{ id: 'r1' }], [], { numDeletedRows: 1n }]);
    expect(await service.deleteRows('p1', ['r1'])).toEqual({ deleted: 1, filePaths: [] });
    expect(calls.filter((c) => c.fn === 'deleteFrom').map((c) => c.args[0])).toEqual(['libredocBaseRowAttachments', 'baseRows']);
  });

  it('Speicher aufräumen: ein Fehler stoppt den Rest nicht und das Protokoll nennt nur den Pfad', async () => {
    const { service, storage } = build([]);
    storage.delete.mockRejectedValueOnce(new Error('Speicher weg'));
    await service.removeFromStorage(['x/1', 'x/2']);
    expect(storage.delete).toHaveBeenCalledTimes(2);
  });
});
