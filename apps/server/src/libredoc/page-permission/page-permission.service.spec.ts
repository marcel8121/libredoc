import { BadRequestException } from '@nestjs/common';
import { PagePermissionService } from './page-permission.service';

function make(overrides: { writers?: number; users?: any[]; groups?: any[] } = {}) {
  const query = (rows: any[]) => {
    const q: any = {
      select: () => q,
      where: () => q,
      execute: async () => rows,
    };
    return q;
  };
  const db: any = {
    selectFrom: (t: string) =>
      query(t === 'users' ? (overrides.users ?? []) : (overrides.groups ?? [])),
  };
  const repo: any = {
    countWritersByPageAccessId: jest.fn().mockResolvedValue(overrides.writers ?? 1),
  };
  const service = new PagePermissionService(
    db,
    {} as any,
    repo,
    {} as any,
    { del: jest.fn() } as any,
    { log: jest.fn() } as any,
    { recheckAccess: jest.fn() } as any,
  ) as any;
  return service;
}

describe('PagePermissionService (Schutzregeln)', () => {
  it('requires exactly one target (person or group)', () => {
    const s = make();
    expect(() => s.assertSingleTarget({ pageId: 'p' })).toThrow(BadRequestException);
    expect(() =>
      s.assertSingleTarget({ pageId: 'p', userId: 'u', groupId: 'g' }),
    ).toThrow(BadRequestException);
    expect(() => s.assertSingleTarget({ pageId: 'p', userId: 'u' })).not.toThrow();
  });

  it('forbids removing or downgrading the last editor', async () => {
    await expect(make({ writers: 1 }).assertNotLastWriter('a', {})).rejects.toThrow(
      BadRequestException,
    );
    await expect(
      make({ writers: 2 }).assertNotLastWriter('a', {}),
    ).resolves.toBeUndefined();
  });

  it('rejects people and groups outside the workspace', async () => {
    await expect(
      make({ users: [] }).assertBelongToWorkspace(['u1'], [], 'w'),
    ).rejects.toThrow('Unknown user');
    await expect(
      make({ groups: [] }).assertBelongToWorkspace([], ['g1'], 'w'),
    ).rejects.toThrow('Unknown group');
  });

  it('provides names for the audit log when all targets are valid', async () => {
    const names = await make({
      users: [{ id: 'u1', name: 'Anna' }],
      groups: [{ id: 'g1', name: 'Team' }],
    }).assertBelongToWorkspace(['u1'], ['g1'], 'w');
    expect(names.get('u1')).toBe('Anna');
    expect(names.get('g1')).toBe('Team');
  });
});

describe('PagePermissionService: open editors', () => {
  const page = { id: 'p1', spaceId: 's1', title: 'T', workspaceId: 'w' };

  function setup(role: string, writers: number) {
    const repo: any = {
      findPagePermissionByUserId: jest.fn().mockResolvedValue({ role }),
      countWritersByPageAccessId: jest.fn().mockResolvedValue(writers),
      updatePagePermissionRole: jest.fn(),
      deletePagePermissionByUserId: jest.fn(),
      deletePageAccess: jest.fn(),
    };
    const collab = { recheckAccess: jest.fn() };
    const db: any = { transaction: () => ({ execute: (cb: any) => cb({}) }) };
    const s: any = new PagePermissionService(
      db, {} as any, repo, {} as any, { del: jest.fn().mockResolvedValue(undefined) } as any, { log: jest.fn() } as any, collab as any,
    );
    Object.assign(s, {
      loadPage: async () => page,
      assertCanManage: async () => undefined,
      requireAccess: async () => ({ id: 'a' }),
      findTarget: async () => ({ role }),
      descendantIds: async () => [],
      assertBelongToWorkspace: async () => new Map([['u1', 'Anna']]),
      getInfo: async () => ({}),
    });
    return { s, repo, collab };
  }

  it('checks open connections again after every change', async () => {
    const { s, collab } = setup('writer', 2);
    await s.removeMember({ pageId: 'p1', userId: 'u1' }, {}, 'w');
    await s.updateRole({ pageId: 'p1', userId: 'u1', role: 'reader' }, {}, 'w');
    await s.addMembers({ pageId: 'p1', userIds: ['u1'], role: 'reader' }, {}, 'w');
    await s.unrestrict('p1', {}, 'w');
    expect(collab.recheckAccess).toHaveBeenCalledTimes(4);
    expect(collab.recheckAccess).toHaveBeenCalledWith({ pageIds: ['p1'] });
  });

  it('does not downgrade the last editor by adding the person again as a reader', async () => {
    const { s, repo } = setup('writer', 1);
    await expect(s.addMembers({ pageId: 'p1', userIds: ['u1'], role: 'reader' }, {}, 'w')).rejects.toThrow(BadRequestException);
    expect(repo.updatePagePermissionRole).not.toHaveBeenCalled();
  });
});
