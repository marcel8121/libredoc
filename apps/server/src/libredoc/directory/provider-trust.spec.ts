import { ForbiddenException } from '@nestjs/common';
import { DummyDriver, Kysely, PostgresAdapter, PostgresIntrospector, PostgresQueryCompiler } from 'kysely';
import { AuthService } from '../../core/auth/services/auth.service';
import { UserTokenType } from '../../core/auth/auth.constants';
import { DEFAULT_GROUP_CONFIG } from '../ldap/ldap.util';
import { clearRoleCache, setGroupRoleData } from '../roles/role-store';
import {
  assertGroupConfigAssignable,
  assertMayMoveProvider,
  mayLinkByEmail,
} from './provider-trust';

const WS = 'w';
const person = (id: string, role: string) => ({ id, role, workspaceId: WS });

function dbWith(rows: Record<string, unknown[]>) {
  const driver = new DummyDriver();
  driver.acquireConnection = async () =>
    ({
      executeQuery: async (q: any) => ({
        rows: Object.entries(rows).find(([table]) => q.sql.includes(`from "${table}"`))?.[1] ?? [],
      }),
    }) as any;
  return new Kysely<any>({
    dialect: {
      createAdapter: () => new PostgresAdapter(),
      createDriver: () => driver,
      createIntrospector: (db) => new PostgresIntrospector(db),
      createQueryCompiler: () => new PostgresQueryCompiler(),
    },
  }) as any;
}

beforeEach(() => clearRoleCache());
afterAll(() => clearRoleCache());

describe('linking by email', () => {
  it('always works for people without special rights', () => {
    expect(mayLinkByEmail(undefined, person('m', 'member'))).toBe(true);
    expect(mayLinkByEmail(person('a', 'admin'), person('m', 'member'))).toBe(true);
  });

  it('never reaches an account at or above the editor of the provider', () => {
    expect(mayLinkByEmail(person('a', 'admin'), person('o', 'owner'))).toBe(false);
    expect(mayLinkByEmail(person('a', 'admin'), person('b', 'admin'))).toBe(false);
    expect(mayLinkByEmail(undefined, person('o', 'owner'))).toBe(false);
  });

  it('works for the editor and for providers saved by an owner', () => {
    expect(mayLinkByEmail(person('a', 'admin'), person('a', 'admin'))).toBe(true);
    expect(mayLinkByEmail(person('o', 'owner'), person('b', 'admin'))).toBe(true);
  });

  it('counts rights that come from a group', () => {
    setGroupRoleData(new Map([['g', 'admin']]), new Map([['m', ['admin']]]));
    expect(mayLinkByEmail(person('a', 'admin'), person('m', 'member'))).toBe(false);
  });
});

describe('changing a provider', () => {
  it('refuses a new address while higher accounts are connected', async () => {
    const db = dbWith({ authAccounts: [person('o', 'owner')] });
    await expect(assertMayMoveProvider(db, WS, 'p', person('a', 'admin'))).rejects.toThrow(ForbiddenException);
    await expect(assertMayMoveProvider(db, WS, 'p', person('o', 'owner'))).resolves.toBeUndefined();
  });

  it('refuses groups that carry a higher role', async () => {
    setGroupRoleData(new Map([['g', 'admin']]), new Map());
    const groups = { ...DEFAULT_GROUP_CONFIG, sync: true };
    const save = (extra: object, role = 'admin') =>
      assertGroupConfigAssignable(dbWith({ groups: [{ id: 'g' }] }), WS, person('a', role), { ...groups, ...extra });
    await expect(save({ defaultGroupIds: ['g'] })).rejects.toThrow(ForbiddenException);
    await expect(save({ mappings: [{ ldapGroup: 'x', groupId: 'g' }] })).rejects.toThrow(ForbiddenException);
    await expect(save({ createGroups: true })).rejects.toThrow(ForbiddenException);
    await expect(save({ defaultGroupIds: ['other'] })).resolves.toBeUndefined();
    await expect(save({ defaultGroupIds: ['g'] }, 'owner')).resolves.toBeUndefined();
  });
});

describe('password reset of a directory account', () => {
  const build = (linked: boolean) => {
    const sendToQueue = jest.fn();
    const updateUser = jest.fn();
    const user = { id: 'u', email: 'u@example.org', name: 'U', workspaceId: WS };
    const service: any = Object.create(AuthService.prototype);
    Object.assign(service, {
      db: dbWith({ authAccounts: linked ? [{ id: 'link' }] : [] }),
      userRepo: { findByEmail: async () => user, findById: async () => user, updateUser },
      userTokenRepo: {
        insertUserToken: jest.fn(),
        findById: async () => ({
          type: UserTokenType.FORGOT_PASSWORD,
          userId: 'u',
          expiresAt: new Date(Date.now() + 60_000),
        }),
      },
      domainService: { getUrl: () => 'https://docs.example.org' },
      mailService: { sendToQueue },
      auditService: { log: jest.fn() },
    });
    return { service, sendToQueue, updateUser };
  };

  it('sends no link', async () => {
    const linked = build(true);
    await linked.service.forgotPassword({ email: 'u@example.org' }, { id: WS });
    expect(linked.sendToQueue).not.toHaveBeenCalled();
    const normal = build(false);
    await normal.service.forgotPassword({ email: 'u@example.org' }, { id: WS });
    expect(normal.sendToQueue).toHaveBeenCalledTimes(1);
  });

  it('ignores a link that was sent earlier', async () => {
    const { service, updateUser } = build(true);
    await expect(
      service.passwordReset({ token: 't', newPassword: 'Long-enough-1' }, { id: WS }),
    ).rejects.toThrow('Invalid or expired token');
    expect(updateUser).not.toHaveBeenCalled();
  });
});
