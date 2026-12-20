// LibreDoc (AGPL-3.0).
import { sql } from 'kysely';
import { KyselyTransaction } from '@docmost/db/types/kysely.types';

export const DELETED_PLACEHOLDER = 'Deleted user';

export const likeEscape = (s: string) => s.replace(/[\\%_]/g, (c) => '\\' + c);

export type PurgeSubject = {
  id: string;
  workspaceId?: string | null;
  email?: string | null;
  name?: string | null;
};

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
    const like = '%' + likeEscape(user.email) + '%';
    for (const column of ['changes', 'metadata']) {
      await sql`UPDATE audit SET ${sql.ref(column)} = replace(${sql.ref(column)}::text, ${user.email}, ${DELETED_PLACEHOLDER})::jsonb
                WHERE workspace_id = ${workspaceId}::uuid AND ${sql.ref(column)} IS NOT NULL
                  AND ${sql.ref(column)}::text LIKE ${like} ESCAPE '\\'`.execute(trx);
    }
  }
  if (user.name && user.name.trim().length >= 2) {
    const nameJson = JSON.stringify(user.name);
    const placeholderJson = JSON.stringify(DELETED_PLACEHOLDER);
    for (const column of ['changes', 'metadata']) {
      await sql`UPDATE audit SET ${sql.ref(column)} = replace(${sql.ref(column)}::text, ${nameJson}, ${placeholderJson})::jsonb
                WHERE workspace_id = ${workspaceId}::uuid AND resource_type = 'user' AND resource_id = ${userId}::uuid
                  AND ${sql.ref(column)} IS NOT NULL`.execute(trx);
    }
  }
}
