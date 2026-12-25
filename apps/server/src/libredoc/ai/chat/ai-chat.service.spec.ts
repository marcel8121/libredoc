import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { AiChatService } from './ai-chat.service';

jest.mock('../ai-provider', () => {
  const actual = jest.requireActual('../ai-provider');
  return { ...actual, streamChat: jest.fn() };
});
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { streamChat } = require('../ai-provider');

function fakeDb(results: any[] = []) {
  const calls: { fn: string; args: any[] }[] = [];
  const queue = [...results];
  const chain: any = new Proxy(function () {}, {
    get: (_t, prop: string) => {
      if (prop === 'then') return undefined;
      if (prop.startsWith('execute')) {
        return async () => {
          calls.push({ fn: prop, args: [] });
          return queue.shift();
        };
      }
      return (...args: any[]) => {
        calls.push({ fn: prop, args });
        return chain;
      };
    },
  });
  return { db: { selectFrom: chain.selectFrom, insertInto: chain.insertInto, updateTable: chain.updateTable, deleteFrom: chain.deleteFrom } as any, calls };
}

const user = { id: 'u1' } as any;
const workspace = { id: 'w1' } as any;
const cfg = { level: 'local', baseUrl: 'http://x/v1', model: 'm', maxOutputTokens: 100, timeoutMs: 1000 };

function build(dbResults: any[], over: Partial<Record<string, any>> = {}) {
  const { db, calls } = fakeDb(dbResults);
  const ai: any = {
    prepareChat: jest.fn().mockResolvedValue({ cfg, pinned: { address: '10.0.0.1', family: 4 } }),
    logUsed: jest.fn(),
    ...over.ai,
  };
  const pageRepo: any = { findById: jest.fn(), ...over.pageRepo };
  const pagePermissionRepo: any = {
    filterAccessiblePageIds: jest.fn().mockImplementation(async ({ pageIds }) => pageIds),
    canUserAccessPage: jest.fn().mockResolvedValue(true),
    ...over.pagePermissionRepo,
  };
  const spaceMemberRepo: any = { getUserSpaceIdsQuery: jest.fn().mockReturnValue({}) };
  const spaceAbility: any = { createForUser: jest.fn().mockResolvedValue({ cannot: () => false }), ...over.spaceAbility };
  const service = new AiChatService(db, ai, pageRepo, pagePermissionRepo, spaceMemberRepo, spaceAbility);
  return { service, ai, pageRepo, pagePermissionRepo, spaceMemberRepo, spaceAbility, calls };
}

async function collect(gen: AsyncGenerator<any>) {
  const out: any[] = [];
  for await (const e of gen) out.push(e);
  return out;
}

describe('AiChatService.findPages', () => {
  it('searches nothing when the question has no search terms', async () => {
    const { service, calls } = build([]);
    expect(await service.findPages(user, workspace, [])).toEqual([]);
    expect(calls).toHaveLength(0);
  });

  it('uses only pages the person may read (page permissions)', async () => {
    const candidates = [
      { id: 'p1', slugId: 's1', title: 'Offen', icon: null, spaceSlug: 'a', rank: 0.9 },
      { id: 'p2', slugId: 's2', title: 'Eingeschränkt', icon: null, spaceSlug: 'a', rank: 0.8 },
    ];
    const intro = 'A'.repeat(400);
    const texts = [{ id: 'p1', intro, fragments: 'Treffer' }];
    const { service, pagePermissionRepo } = build([candidates, texts], {
      pagePermissionRepo: { filterAccessiblePageIds: jest.fn().mockResolvedValue(['p1']) },
    });
    const pages = await service.findPages(user, workspace, ['reise']);
    expect(pagePermissionRepo.filterAccessiblePageIds).toHaveBeenCalledWith({ pageIds: ['p1', 'p2'], userId: 'u1' });
    expect(pages.map((p) => p.id)).toEqual(['p1']);
    expect(pages[0].excerpt).toBe(`${intro}\n...\nTreffer`);
  });

  it('sends a short page only once', async () => {
    const page = { id: 'p1', slugId: 's1', title: 'Kurz', icon: null, spaceSlug: 'a', rank: 0.9 };
    const { service } = build([[page], [{ id: 'p1', intro: 'Ganze Seite', fragments: 'Ganze <b>Seite</b>' }]], {
      pagePermissionRepo: { filterAccessiblePageIds: jest.fn().mockResolvedValue(['p1']) },
    });
    expect((await service.findPages(user, workspace, ['seite']))[0].excerpt).toBe('Ganze Seite');
  });

  it('returns nothing when no page is readable', async () => {
    const { service } = build([[{ id: 'p2', slugId: 's', title: 'x', icon: null, spaceSlug: 'a', rank: 1 }]], {
      pagePermissionRepo: { filterAccessiblePageIds: jest.fn().mockResolvedValue([]) },
    });
    expect(await service.findPages(user, workspace, ['reise'])).toEqual([]);
  });
});

describe('AiChatService.prepareSend', () => {
  it('refuses without permission or switch before anything is saved', async () => {
    const { service, calls } = build([], { ai: { prepareChat: jest.fn().mockRejectedValue(new ForbiddenException()) } });
    await expect(service.prepareSend(user, workspace, { content: 'Hallo' })).rejects.toBeInstanceOf(ForbiddenException);
    expect(calls).toHaveLength(0);
  });

  it('does not find conversations of other people', async () => {
    const { service } = build([undefined]);
    await expect(
      service.prepareSend(user, workspace, { content: 'Hallo', chatId: '8f0c2a62-5d70-4e55-9d3a-5b1f4c2a9e11' }),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('rejects a page without read permission', async () => {
    const { service } = build([], {
      pageRepo: { findById: jest.fn().mockResolvedValue({ id: 'p', workspaceId: 'w1', spaceId: 's', deletedAt: null, textContent: 'geheim' }) },
      pagePermissionRepo: { canUserAccessPage: jest.fn().mockResolvedValue(false) },
    });
    await expect(service.prepareSend(user, workspace, { content: 'Hallo', contextPageId: 'p' })).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('treats a deleted page or one from another workspace as missing', async () => {
    for (const page of [{ id: 'p', workspaceId: 'other', spaceId: 's', deletedAt: null }, { id: 'p', workspaceId: 'w1', spaceId: 's', deletedAt: new Date() }]) {
      const { service } = build([], { pageRepo: { findById: jest.fn().mockResolvedValue(page) } });
      await expect(service.prepareSend(user, workspace, { content: 'Hallo', contextPageId: 'p' })).rejects.toBeInstanceOf(NotFoundException);
    }
  });

  it('streams the answer with sources, saves it and logs only numbers', async () => {
    streamChat.mockImplementation(async function* () {
      yield 'Das ';
      yield 'gilt [1].';
    });
    const candidates = [{ id: 'p1', slugId: 's1', title: 'Reisekosten', icon: null, spaceSlug: 'a', rank: 1 }];
    const texts = [{ id: 'p1', intro: 'Reisekosten werden erstattet', fragments: '' }];
    const { service, ai, calls } = build([{ id: 'c1' }, undefined, candidates, texts, { id: 'm2' }]);
    const run = await service.prepareSend(user, workspace, { content: 'Was gilt bei Reisekosten?' });
    const events = await collect(run(new AbortController().signal));

    expect(events.map((e) => e.type)).toEqual(['chat_created', 'sources', 'content', 'content', 'done']);
    expect(events[0].chatId).toBe('c1');
    expect(events[1].sources).toEqual([{ id: 'p1', slugId: 's1', title: 'Reisekosten', spaceSlug: 'a', icon: null }]);
    expect(events[4].messageId).toBe('m2');

    const sent = streamChat.mock.calls[0][0].messages;
    expect(sent[sent.length - 1].content).toContain('Question: Was gilt bei Reisekosten?');
    expect(sent[sent.length - 1].content).toContain('Reisekosten werden erstattet');

    expect(ai.logUsed).toHaveBeenCalledTimes(1);
    const logged = JSON.stringify(ai.logUsed.mock.calls[0]);
    expect(logged).not.toContain('Was gilt');
    expect(logged).not.toContain('Reisekosten');
    expect(ai.logUsed.mock.calls[0][1]).toMatchObject({ action: 'chat', pages: 1, withPage: false, level: 'local' });

    const saved = calls.find((c) => c.fn === 'values' && c.args[0]?.role === 'assistant')!;
    expect(saved.args[0]).toMatchObject({ chatId: 'c1', userId: 'u1', content: 'Das gilt [1].' });
    expect(saved.args[0].metadata.sources).toHaveLength(1);
  });

  it('saves what was there on abort or error and passes the error on', async () => {
    streamChat.mockImplementation(async function* () {
      yield 'Anfang';
      throw new Error('boom');
    });
    const { service, calls } = build([{ id: 'c1' }, undefined, [], { id: 'm2' }]);
    const run = await service.prepareSend(user, workspace, { content: 'Frage ohne Treffer' });
    await expect(collect(run(new AbortController().signal))).rejects.toThrow('boom');
    const saved = calls.find((c) => c.fn === 'values' && c.args[0]?.role === 'assistant')!;
    expect(saved.args[0].content).toBe('Anfang');
    expect(saved.args[0].metadata.partial).toBe(true);
  });

  it('saves a partial answer as aborted when the person stops it, without "done"', async () => {
    const controller = new AbortController();
    streamChat.mockImplementation(async function* () {
      yield 'Teil';
      controller.abort();
    });
    const { service, calls } = build([{ id: 'c1' }, undefined, [], { id: 'm2' }]);
    const run = await service.prepareSend(user, workspace, { content: 'Frage ohne Treffer' });
    const events = await collect(run(controller.signal));
    expect(events.map((e) => e.type)).not.toContain('done');
    const saved = calls.find((c) => c.fn === 'values' && c.args[0]?.role === 'assistant')!;
    expect(saved.args[0].content).toBe('Teil');
    expect(saved.args[0].metadata.partial).toBe(true);
  });
});
