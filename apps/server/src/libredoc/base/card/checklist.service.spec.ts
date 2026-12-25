import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import {
  MAX_CHECKLIST_ITEMS,
  applyChecklistChange,
  checklistProgress,
  cleanChecklistTitle,
  cleanItemText,
  readItems,
} from './card.util';

let n = 0;
const newId = () => 'i' + ++n;

describe('checklists: helpers', () => {
  it('cleans titles and items (whitespace, control and direction characters, length)', () => {
    expect(cleanChecklistTitle('  Vor \u202E der\n Reise  ')).toBe('Vor der Reise');
    expect(cleanChecklistTitle('   ', 'Checklist')).toBe('Checklist');
    expect(cleanChecklistTitle('x'.repeat(500))).toHaveLength(200);
    expect(cleanItemText(' Koffer\u0000 packen ')).toBe('Koffer packen');
    expect(cleanItemText('y'.repeat(900))).toHaveLength(300);
    expect(cleanItemText(5)).toBe('');
  });

  it('reads stored items only if they are valid', () => {
    expect(readItems(null)).toEqual([]);
    expect(readItems('x')).toEqual([]);
    expect(readItems([{ id: 'a', text: 'Eins', done: true }, { id: 5 }, null, { id: 'b', text: 'Zwei' }])).toEqual([
      { id: 'a', text: 'Eins', done: true },
      { id: 'b', text: 'Zwei', done: false },
    ]);
    expect(readItems(Array.from({ length: 500 }, (_, i) => ({ id: 'i' + i, text: 't' })))).toHaveLength(MAX_CHECKLIST_ITEMS);
  });

  it('adds, changes, ticks and removes items', () => {
    let items = applyChecklistChange([], { addItem: { text: '  Eins ' } }, newId).items;
    items = applyChecklistChange(items, { addItem: { text: 'Zwei' } }, newId).items;
    expect(items.map((i) => i.text)).toEqual(['Eins', 'Zwei']);
    const [a, b] = items;
    items = applyChecklistChange(items, { updateItem: { id: a.id, done: true } }, newId).items;
    items = applyChecklistChange(items, { updateItem: { id: b.id, text: 'Zwei neu' } }, newId).items;
    expect(items).toEqual([
      { id: a.id, text: 'Eins', done: true },
      { id: b.id, text: 'Zwei neu', done: false },
    ]);
    expect(checklistProgress(items)).toEqual({ total: 2, done: 1 });
    items = applyChecklistChange(items, { deleteItemId: a.id }, newId).items;
    expect(items.map((i) => i.id)).toEqual([b.id]);
  });

  it('reports errors instead of swallowing them silently, and changes nothing', () => {
    const start = [{ id: 'a', text: 'Eins', done: false }];
    expect(applyChecklistChange(start, { addItem: { text: '  \u0000 ' } }, newId).error).toBe('The item is empty');
    expect(applyChecklistChange(start, { updateItem: { id: 'x', done: true } }, newId).error).toBe('Item not found');
    expect(applyChecklistChange(start, { updateItem: { id: 'a', text: ' ' } }, newId).error).toBe('The item is empty');
    expect(applyChecklistChange(start, { deleteItemId: 'x' }, newId).error).toBe('Item not found');
    const full = Array.from({ length: MAX_CHECKLIST_ITEMS }, (_, i) => ({ id: 'i' + i, text: 't', done: false }));
    expect(applyChecklistChange(full, { addItem: { text: 'noch einer' } }, newId).error).toMatch(/Too many/);
    expect(start).toEqual([{ id: 'a', text: 'Eins', done: false }]);
  });

  it('input is not trusted: the tick is set only for a real true', () => {
    const r = applyChecklistChange([{ id: 'a', text: 'x', done: false }], { updateItem: { id: 'a', done: 'true' as any } }, newId);
    expect(r.items[0].done).toBe(false);
  });
});

jest.mock('@docmost/db/utils', () => ({ executeTx: async (db: any, fn: any) => fn(db) }));
import { BaseChecklistService } from './checklist.service';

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
  return { db: chain, calls };
}

const user = { id: 'u1' } as any;
const page = { id: 'p1' } as any;
const ROW = '8f0c2a62-5d70-4e55-9d3a-5b1f4c2a9e11';

function build(dbResults: any[], cards: Record<string, any> = {}) {
  const { db, calls } = fakeDb(dbResults);
  const bases: any = { findBasePage: jest.fn().mockResolvedValue(page) };
  const c: any = {
    readableRow: jest.fn().mockResolvedValue(page),
    assertReadable: jest.fn().mockResolvedValue(undefined),
    editableRow: jest.fn().mockResolvedValue(page),
    ...cards,
  };
  return { service: new BaseChecklistService(db, bases, c), cards: c, calls };
}

const stored = (items: any[]) => ({ id: 'l1', rowId: ROW, title: 'Liste', items, createdAt: 'x', updatedAt: 'x' });

describe('BaseChecklistService', () => {
  it('reading needs read rights', async () => {
    const { service } = build([], { readableRow: jest.fn().mockRejectedValue(new ForbiddenException()) });
    await expect(service.list(user, 'w1', 'p1', ROW)).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('creating, changing and deleting need edit rights, checked before each change', async () => {
    const deny = { editableRow: jest.fn().mockRejectedValue(new ForbiddenException()) };
    const a = build([], deny);
    await expect(a.service.create(user, 'w1', 'p1', ROW, 'x')).rejects.toBeInstanceOf(ForbiddenException);
    expect(a.calls.some((c) => c.fn === 'insertInto')).toBe(false);
    const b = build([{ rowId: ROW }], deny);
    await expect(b.service.update(user, 'w1', 'p1', 'l1', { addItem: { text: 'x' } })).rejects.toBeInstanceOf(ForbiddenException);
    expect(b.calls.some((c) => c.fn === 'updateTable')).toBe(false);
    const c = build([{ rowId: ROW }], deny);
    await expect(c.service.remove(user, 'w1', 'p1', 'l1')).rejects.toBeInstanceOf(ForbiddenException);
    expect(c.calls.some((x) => x.fn === 'deleteFrom')).toBe(false);
  });

  it('a checklist from another database cannot be found', async () => {
    const { service } = build([undefined]);
    await expect(service.update(user, 'w1', 'p1', 'l1', { title: 'x' })).rejects.toBeInstanceOf(NotFoundException);
    const r = build([undefined]);
    await expect(r.service.remove(user, 'w1', 'p1', 'l1')).rejects.toBeInstanceOf(NotFoundException);
  });

  it('limit: at most 20 checklists per card', async () => {
    const { service, calls } = build([{ id: ROW }, { n: '20' }]);
    await expect(service.create(user, 'w1', 'p1', ROW, 'x')).rejects.toBeInstanceOf(BadRequestException);
    expect(calls.some((c) => c.fn === 'forUpdate')).toBe(true);
    const perPage = build([{ id: ROW }, { n: '1' }, { n: '5000' }]);
    await expect(perPage.service.create(user, 'w1', 'p1', ROW, 'x')).rejects.toBeInstanceOf(BadRequestException);
    expect(perPage.calls.some((c) => c.fn === 'insertInto')).toBe(false);
  });

  it('a new title is cleaned, empty gives the default title', async () => {
    const { service, calls } = build([{ id: ROW }, { n: '0' }, { n: '0' }, stored([])]);
    await service.create(user, 'w1', 'p1', ROW, '  \u0000 ');
    expect(calls.find((c) => c.fn === 'values')!.args[0]).toMatchObject({ title: 'Checklist', creatorId: 'u1', rowId: ROW, workspaceId: 'w1' });
  });

  it('changing saves the new items; an error (e.g. empty item) returns 400 and saves nothing', async () => {
    const ok = build([{ rowId: ROW }, stored([{ id: 'a', text: 'Eins', done: false }]), stored([])]);
    await ok.service.update(user, 'w1', 'p1', 'l1', { updateItem: { id: 'a', done: true } });
    const set = ok.calls.find((c) => c.fn === 'set')!.args[0];
    const node = (set.items as any).toOperationNode();
    expect(JSON.parse(node.parameters[0].value)).toEqual([{ id: 'a', text: 'Eins', done: true }]);
    expect(node.sqlFragments.join('?')).toContain('::text::jsonb');
    expect(ok.calls.some((c) => c.fn === 'forUpdate')).toBe(true);

    const bad = build([{ rowId: ROW }, stored([])]);
    await expect(bad.service.update(user, 'w1', 'p1', 'l1', { addItem: { text: ' ' } })).rejects.toBeInstanceOf(BadRequestException);
    expect(bad.calls.some((c) => c.fn === 'updateTable')).toBe(false);
  });

  it('without read rights no hint whether the checklist exists (rights before lookup)', async () => {
    const deny = { assertReadable: jest.fn().mockRejectedValue(new ForbiddenException()) };
    const a = build([{ rowId: ROW }], deny);
    await expect(a.service.update(user, 'w1', 'p1', 'l1', { title: 'x' })).rejects.toBeInstanceOf(ForbiddenException);
    await expect(a.service.remove(user, 'w1', 'p1', 'l1')).rejects.toBeInstanceOf(ForbiddenException);
    expect(a.calls.some((c) => c.fn === 'selectFrom')).toBe(false);
  });
});
