import { ConflictException } from '@nestjs/common';
import { RoleService } from './role.service';
import { clearRoleCache, setWorkspaceRoles } from './role-store';

const row = (permissions: string[]) => ({
  key: 'hr', name: 'HR', description: null, position: 50, permissions: JSON.stringify(permissions), isSystem: false,
});

function make(stored: any[]) {
  const inserted: string[] = [];
  const chain: any = new Proxy({}, {
    get: (_t, prop) => {
      if (prop === 'execute') return async () => stored;
      if (prop === 'then') return undefined;
      return (arg: any) => {
        if (prop === 'values') inserted.push(arg.key);
        return chain;
      };
    },
  });
  const executor: any = { transformQuery: (n: any) => n, compileQuery: () => ({}), executeQuery: async () => ({ rows: [] }), provideConnection: async (cb: any) => cb({}) };
  const db: any = { selectFrom: () => chain, insertInto: () => chain, getExecutor: () => executor };
  db.transaction = () => ({ execute: (cb: any) => cb(db) });
  const service = new RoleService(db, { log: jest.fn() } as any);
  jest.spyOn(service, 'list').mockResolvedValue({} as any);
  return { service, inserted };
}

describe('RoleService: two administrators at the same time', () => {
  const owner: any = { id: 'o', role: 'owner', workspaceId: 'w' };
  const cached = { ...row([]), permissions: ['members'] as any };
  beforeEach(() => clearRoleCache());

  it('does not restore a right that was withdrawn meanwhile', async () => {
    setWorkspaceRoles('w', [cached]);
    const { service, inserted } = make([row([])]);
    await expect(service.create(owner, { name: 'New', permissions: [] } as any)).rejects.toThrow(ConflictException);
    expect(inserted).toEqual([]);
  });

  it('saves when nothing has changed', async () => {
    setWorkspaceRoles('w', [cached]);
    const { service, inserted } = make([row(['members'])]);
    await service.create(owner, { name: 'New', permissions: [] } as any);
    expect(inserted).toContain('hr');
  });
});
