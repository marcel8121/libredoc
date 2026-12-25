// LibreDoc (AGPL-3.0).
import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { InjectKysely } from 'nestjs-kysely';
import { Kysely, sql } from 'kysely';
import { KyselyDB } from '@docmost/db/types/kysely.types';
import { EnvironmentService } from '../../integrations/environment/environment.service';
import { decryptSecret, encryptSecret } from '../common/secret-crypto';

const COLUMNS = [
  { table: 'auth_providers', column: 'ldap_bind_password', purpose: 'ldap-bind' },
  { table: 'auth_providers', column: 'oidc_client_secret', purpose: 'sso-client' },
  { table: 'user_mfa', column: 'secret', purpose: 'mfa-totp' },
  { table: 'libredoc_system_settings', column: 'secret', purpose: 'system-settings:smtp-password', key: 'mail' },
  { table: 'libredoc_system_settings', column: 'secret', purpose: 'system-settings:ai-api-key', key: 'ai' },
];

/** The value encrypted with the new secret, or null if it already is. Throws if neither secret fits. */
export function reencrypt(
  stored: string,
  previous: string,
  current: string,
  purpose: string,
): string | null {
  try {
    decryptSecret(stored, current, purpose);
    return null;
  } catch {
    return encryptSecret(decryptSecret(stored, previous, purpose), current, purpose);
  }
}

@Injectable()
export class SecretRotationService implements OnApplicationBootstrap {
  private readonly logger = new Logger(SecretRotationService.name);

  constructor(
    @InjectKysely() private readonly db: KyselyDB,
    private readonly env: EnvironmentService,
  ) {}

  async onApplicationBootstrap() {
    const previous = process.env.APP_SECRET_PREVIOUS?.trim();
    const current = this.env.getAppSecret();
    if (!previous || previous === current) return;

    let changed = 0;
    let unreadable = 0;
    await (this.db as unknown as Kysely<any>).transaction().execute(async (trx) => {
      for (const { table, column, purpose, key } of COLUMNS) {
        const { rows } = await sql<{ ref: string; value: string }>`
          select ctid::text as ref, ${sql.ref(column)} as value from ${sql.table(table)}
          where ${sql.ref(column)} is not null ${key ? sql`and key = ${key}` : sql``}
          for update`.execute(trx);
        for (const row of rows) {
          let value: string | null;
          try {
            value = reencrypt(row.value, previous, current, purpose);
          } catch {
            unreadable++;
            continue;
          }
          if (!value) continue;
          // Backup codes are hashed with the old secret and cannot be converted.
          const extra = table === 'user_mfa' ? sql`, backup_codes = '{}'` : sql``;
          await sql`update ${sql.table(table)} set ${sql.ref(column)} = ${value}${extra}
            where ctid = ${row.ref}::tid`.execute(trx);
          changed++;
        }
      }
    });
    this.logger.log(
      `APP_SECRET changed: ${changed} stored secrets converted. APP_SECRET_PREVIOUS can be removed now.`,
    );
    if (unreadable) {
      this.logger.error(`${unreadable} stored secrets fit neither APP_SECRET nor APP_SECRET_PREVIOUS.`);
    }
  }
}
