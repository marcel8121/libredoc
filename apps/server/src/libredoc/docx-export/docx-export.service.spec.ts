import { DocxExportService, withTitle } from './docx-export.service';

const page: any = { id: 'p1', workspaceId: 'w1', spaceId: 's1' };
const user: any = { id: 'u1' };

function svc(opts: { other?: any; view?: boolean; exportOk?: boolean }) {
  const pageRepo = { findById: jest.fn().mockResolvedValue(opts.other) };
  const pageAccess = {
    validateCanView: jest.fn(async () => {
      if (opts.view === false) throw new Error('forbidden');
    }),
    validateCanExport: jest.fn(async () => {
      if (opts.exportOk === false) throw new Error('export disabled');
    }),
  };
  return new DocxExportService({} as any, {} as any, pageRepo as any, pageAccess as any);
}

describe('withTitle', () => {
  it('stellt den Titel als Ueberschrift voran', () => {
    const doc = withTitle({ type: 'doc', content: [{ type: 'paragraph' }] }, ' Bericht ');
    expect(doc.content[0]).toEqual({ type: 'heading', attrs: { level: 1 }, content: [{ type: 'text', text: 'Bericht' }] });
    expect(doc.content).toHaveLength(2);
  });

  it('kommt mit leerem Inhalt und ohne Titel zurecht', () => {
    expect(withTitle(null, null)).toEqual({ type: 'doc', content: [{ type: 'paragraph' }] });
  });
});

describe('mayEmbed', () => {
  it('Bilder der eigenen Seite immer', async () => {
    expect(await svc({}).mayEmbed({ filePath: 'x', fileSize: 1, pageId: 'p1' }, page, user)).toBe(true);
  });

  it('nichts ohne Seite', async () => {
    expect(await svc({}).mayEmbed(undefined, page, user)).toBe(false);
    expect(await svc({}).mayEmbed({ filePath: 'x', fileSize: 1, pageId: null }, page, user)).toBe(false);
  });

  it('Bilder anderer Seiten nur mit Lese- und Exportrecht dort', async () => {
    const other = { id: 'p2', workspaceId: 'w1', spaceId: 's2' };
    const att = { filePath: 'x', fileSize: 1, pageId: 'p2' };
    expect(await svc({ other }).mayEmbed(att, page, user)).toBe(true);
    expect(await svc({ other, view: false }).mayEmbed(att, page, user)).toBe(false);
    expect(await svc({ other, exportOk: false }).mayEmbed(att, page, user)).toBe(false);
  });

  it('keine Bilder aus anderem Arbeitsbereich oder geloeschten Seiten', async () => {
    const att = { filePath: 'x', fileSize: 1, pageId: 'p2' };
    expect(await svc({ other: { id: 'p2', workspaceId: 'w2', spaceId: 's1' } }).mayEmbed(att, page, user)).toBe(false);
    expect(await svc({ other: { id: 'p2', workspaceId: 'w1', spaceId: 's1', deletedAt: new Date() } }).mayEmbed(att, page, user)).toBe(false);
    expect(await svc({ other: undefined }).mayEmbed(att, page, user)).toBe(false);
  });
});
