// LibreDoc (AGPL-3.0).
import { Injectable, Logger } from '@nestjs/common';
import { InjectKysely } from 'nestjs-kysely';
import { Kysely, sql } from 'kysely';
import { KyselyDB } from '@docmost/db/types/kysely.types';
import { EnvironmentService } from '../../integrations/environment/environment.service';
import { decryptSecret, encryptSecret } from '../common/secret-crypto';

export type SettingKey = 'mail' | 'ai';

export interface StoredSetting<T> {
  value: T;
  secret: string | null;
}

type SettingsDb = {
  libredocSystemSettings: {
    workspaceId: string;
    key: string;
    value: unknown;
    secret: string | null;
    updatedAt: Date;
    updatedBy: string | null;
  };
  workspaces: { id: string; createdAt: Date; deletedAt: Date | null };
};

const purpose = (key: SettingKey) =>
  key === 'mail' ? 'system-settings:smtp-password' : 'system-settings:ai-api-key';

@Injectable()
export class SystemSettingsStore {
  private readonly logger = new Logger(SystemSettingsStore.name);

  constructor(
    @InjectKysely() private readonly kysely: KyselyDB,
    private readonly env: EnvironmentService,
  ) {}

  private get db() {
    return this.kysely as unknown as Kysely<SettingsDb>;
  }

  async get<T>(workspaceId: string, key: SettingKey): Promise<StoredSetting<T> | null> {
    const row = await this.db
      .selectFrom('libredocSystemSettings')
      .select(['value', 'secret'])
      .where('workspaceId', '=', workspaceId)
      .where('key', '=', key)
      .executeTakeFirst();
    return row ? this.open<T>(key, row) : null;
  }

  /** For callers without a workspace context: the oldest workspace is the instance. */
  async getForInstance<T>(key: SettingKey): Promise<StoredSetting<T> | null> {
    const row = await this.db
      .selectFrom('libredocSystemSettings')
      .select(['value', 'secret'])
      .where('key', '=', key)
      .where('workspaceId', '=', (eb) =>
        eb.selectFrom('workspaces').select('id').where('deletedAt', 'is', null).orderBy('createdAt', 'asc').limit(1),
      )
      .executeTakeFirst();
    return row ? this.open<T>(key, row) : null;
  }

  /** `secret` undefined keeps the stored one, null removes it. */
  async save(workspaceId: string, key: SettingKey, value: object, secret: string | null | undefined, userId: string) {
    const encrypted = secret ? encryptSecret(secret, this.env.getAppSecret(), purpose(key)) : null;
    const json = sql`${JSON.stringify(value)}::text::jsonb`;
    await this.db
      .insertInto('libredocSystemSettings')
      .values({ workspaceId, key, value: json, secret: encrypted, updatedAt: new Date(), updatedBy: userId })
      .onConflict((oc) =>
        oc.columns(['workspaceId', 'key']).doUpdateSet({
          value: json,
          updatedAt: new Date(),
          updatedBy: userId,
          ...(secret === undefined ? {} : { secret: encrypted }),
        }),
      )
      .execute();
  }

  async remove(workspaceId: string, key: SettingKey) {
    await this.db
      .deleteFrom('libredocSystemSettings')
      .where('workspaceId', '=', workspaceId)
      .where('key', '=', key)
      .execute();
  }

  private open<T>(key: SettingKey, row: { value: unknown; secret: string | null }): StoredSetting<T> {
    let secret: string | null = null;
    if (row.secret) {
      try {
        secret = decryptSecret(row.secret, this.env.getAppSecret(), purpose(key));
      } catch {
        this.logger.error(`Stored secret for "${key}" cannot be decrypted (APP_SECRET changed?)`);
      }
    }
    return { value: row.value as T, secret };
  }
}
