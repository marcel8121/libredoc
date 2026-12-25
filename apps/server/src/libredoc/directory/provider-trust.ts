// LibreDoc (AGPL-3.0).
import { ForbiddenException } from '@nestjs/common';
import { KyselyDB } from '@docmost/db/types/kysely.types';
import {
  assertGroupRolesAssignable,
  canActOnUser,
  permissionsOf,
} from '../roles/role-store';
import { GroupConfig } from '../ldap/ldap.util';

type Person = { id: string; role?: string | null; workspaceId?: string | null };

const personById = (db: KyselyDB, workspaceId: string, id: string) =>
  db
    .selectFrom('users')
    .select(['id', 'role', 'workspaceId'])
    .where('id', '=', id)
    .where('workspaceId', '=', workspaceId)
    .executeTakeFirst();

/** Whoever controls a provider decides who it signs in, so it must not reach accounts above its editor. */
export function mayLinkByEmail(editor: Person | undefined, target: Person): boolean {
  if (target.role !== 'owner' && permissionsOf(target).length === 0) return true;
  return !!editor && (editor.id === target.id || canActOnUser(editor, target));
}

/** An account created with an unconfirmed address may belong to someone else than its email says. */
export const hasUnprovenEmail = (user: {
  hasGeneratedPassword?: boolean | null;
  emailVerifiedAt?: Date | null;
}) => !!user.hasGeneratedPassword && !user.emailVerifiedAt;

export async function providerMayLink(
  db: KyselyDB,
  workspaceId: string,
  providerId: string,
  target: Person,
): Promise<boolean> {
  const provider = await db
    .selectFrom('authProviders')
    .select('creatorId')
    .where('id', '=', providerId)
    .where('workspaceId', '=', workspaceId)
    .executeTakeFirst();
  const editor = provider?.creatorId
    ? await personById(db, workspaceId, provider.creatorId)
    : undefined;
  return mayLinkByEmail(editor, target);
}

/** A different server could claim the identity of every account that is already connected. */
export async function assertMayMoveProvider(
  db: KyselyDB,
  workspaceId: string,
  providerId: string,
  editor: Person,
) {
  const linked = await db
    .selectFrom('authAccounts')
    .innerJoin('users', 'users.id', 'authAccounts.userId')
    .select(['users.id', 'users.role', 'users.workspaceId'])
    .where('authAccounts.authProviderId', '=', providerId)
    .where('authAccounts.workspaceId', '=', workspaceId)
    .execute();
  if (linked.some((user) => !mayLinkByEmail(editor, user))) {
    throw new ForbiddenException(
      'Accounts with a role above or equal to your own are connected to this provider. Only an owner can change its address.',
    );
  }
}

export async function assertGroupConfigAssignable(
  db: KyselyDB,
  workspaceId: string,
  editor: Person,
  groups: GroupConfig,
) {
  if (!groups.sync) return;
  const ids = [...groups.mappings.map((m) => m.groupId), ...groups.defaultGroupIds];
  if (groups.createGroups) {
    const external = await db
      .selectFrom('groups')
      .select('id')
      .where('workspaceId', '=', workspaceId)
      .where('isExternal', '=', true)
      .where('deletedAt', 'is', null)
      .execute();
    ids.push(...external.map((g) => g.id));
  }
  assertGroupRolesAssignable(editor, ids);
}

export async function isDirectoryAccount(
  db: KyselyDB,
  userId: string,
  workspaceId: string,
): Promise<boolean> {
  const row = await db
    .selectFrom('authAccounts')
    .innerJoin('authProviders', 'authProviders.id', 'authAccounts.authProviderId')
    .select('authAccounts.id')
    .where('authAccounts.userId', '=', userId)
    .where('authAccounts.workspaceId', '=', workspaceId)
    .where('authProviders.type', '=', 'ldap')
    .where('authAccounts.deletedAt', 'is', null)
    .executeTakeFirst();
  return !!row;
}
