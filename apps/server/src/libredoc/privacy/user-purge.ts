// LibreDoc (AGPL-3.0).
import { sql } from 'kysely';
import { KyselyTransaction } from '@docmost/db/types/kysely.types';

export const DELETED_PLACEHOLDER = 'Deleted user';

const PERMISSION_EVENTS = 'page.permission\\_%';

/** Matches the address only as a whole, so that a@b.de leaves anna.a@b.de alone. */
export const emailPattern = (email: string) =>
  `(?<![A-Za-z0-9._%+-])${email.replace(/[^A-Za-z0-9@]/g, '\\$&')}(?![A-Za-z0-9-]|\\.[A-Za-z0-9])`;

export type PurgeSubject = {
  id: string;
  workspaceId?: string | null;
  email?: string | null;
  name?: string | null;
};

/** Removes everything that identifies the person; pages, comments and the audit events themselves stay. */
export async function purgeDeletedUser(
  trx: KyselyTransaction,
  user: PurgeSubject,
  workspaceId: string,
): Promise<void> {
  const userId = user.id;
  const db: any = trx;

  await db
    .updateTable('users')
    .set({
      password: null,
      hasGeneratedPassword: false,
      emailVerifiedAt: null,
      lastLoginAt: null,
      lastActiveAt: null,
      locale: null,
      scimExternalId: null,
    })
    .where('id', '=', userId)
    .where('workspaceId', '=', workspaceId)
    .execute();
  for (const table of ['userMfa', 'userTokens', 'userSessions']) {
    await db.deleteFrom(table).where('userId', '=', userId).execute();
  }
  await db
    .updateTable('apiKeys')
    .set({ deletedAt: new Date() })
    .where('creatorId', '=', userId)
    .where('deletedAt', 'is', null)
    .execute();
  for (const table of ['oauthAuthorizationCodes', 'oauthGrants', 'notifications', 'aiChatMessages']) {
    await db.deleteFrom(table).where('userId', '=', userId).execute();
  }
  await db.deleteFrom('aiChats').where('creatorId', '=', userId).execute();
  if (user.email) {
    await db
      .deleteFrom('workspaceInvitations')
      .where('workspaceId', '=', workspaceId)
      .where(sql`lower(email)`, '=', user.email.toLowerCase())
      .execute();
  }

  await sql`UPDATE audit SET ip_address = NULL, user_agent = NULL
            WHERE workspace_id = ${workspaceId}::uuid AND actor_id = ${userId}::uuid`.execute(trx);
  if (user.email) {
    const pattern = emailPattern(user.email);
    for (const column of ['changes', 'metadata']) {
      await sql`UPDATE audit SET ${sql.ref(column)} = regexp_replace(${sql.ref(column)}::text, ${pattern}, ${DELETED_PLACEHOLDER}, 'gi')::jsonb
                WHERE workspace_id = ${workspaceId}::uuid AND ${sql.ref(column)} IS NOT NULL
                  AND ${sql.ref(column)}::text ~* ${pattern}`.execute(trx);
    }
  }
  if (user.name && user.name.trim().length >= 2) {
    const nameJson = JSON.stringify(user.name);
    const placeholderJson = JSON.stringify(DELETED_PLACEHOLDER);
    for (const column of ['changes', 'metadata']) {
      await sql`UPDATE audit SET ${sql.ref(column)} = replace(${sql.ref(column)}::text, ${nameJson}, ${placeholderJson})::jsonb
                WHERE workspace_id = ${workspaceId}::uuid AND ${sql.ref(column)} IS NOT NULL
                  AND ((resource_type = 'user' AND resource_id = ${userId}::uuid)
                    OR (event LIKE ${PERMISSION_EVENTS} AND ${sql.ref(column)}::text LIKE '%"target"%'))`.execute(trx);
    }
  }

  const spaceName = `Personal: ${DELETED_PLACEHOLDER}`;
  for (const column of ['changes', 'metadata']) {
    await sql`UPDATE audit a SET ${sql.ref(column)} = replace(a.${sql.ref(column)}::text, to_jsonb(s.name)::text, ${JSON.stringify(spaceName)})::jsonb
              FROM spaces s
              WHERE s.is_personal AND s.creator_id = ${userId}::uuid AND s.workspace_id = ${workspaceId}::uuid AND s.name IS NOT NULL
                AND a.workspace_id = s.workspace_id AND (a.space_id = s.id OR a.resource_id = s.id)
                AND a.${sql.ref(column)} IS NOT NULL`.execute(trx);
  }
  await sql`UPDATE spaces SET name = ${spaceName}
            WHERE is_personal AND creator_id = ${userId}::uuid AND workspace_id = ${workspaceId}::uuid`.execute(trx);
}
