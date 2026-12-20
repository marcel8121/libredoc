// LibreDoc (AGPL-3.0). Derived from LT4-Docs (https://github.com/Lolotron4/LT4-Docs_a_Docmost-Fork, AGPL-3.0).
import { HttpException, HttpStatus, Injectable, Logger } from '@nestjs/common';
import { RedisService } from '@nestjs-labs/nestjs-ioredis';
import type Redis from 'ioredis';
import { InjectKysely } from 'nestjs-kysely';
import { KyselyDB } from '@docmost/db/types/kysely.types';
import {
  LOGIN_FAIL_PREFIX,
  loginFailKey,
  loginIpLimit,
  loginLockAttempts,
  loginLockMinutes,
} from './login-limits';

export type LockedAccount = {
  userId: string;
  name: string | null;
  email: string | null;
  role: string | null;
  failures: number;
  locked: boolean;
  expiresInSeconds: number;
};

@Injectable()
export class LoginGuardService {
  private readonly logger = new Logger(LoginGuardService.name);

  constructor(
    private readonly redisService: RedisService,
    @InjectKysely() private readonly db: KyselyDB,
  ) {}

  private get redis(): Redis {
    return this.redisService.getOrThrow();
  }

  async assertNotLocked(workspaceId: string, lockId: string) {
    const max = loginLockAttempts();
    if (max <= 0) return;
    let failures = 0;
    try {
      failures = Number(
        (await this.redis.get(loginFailKey(workspaceId, lockId))) ?? 0,
      );
    } catch (err: any) {
      this.logger.warn(`Lock state unavailable: ${err?.message ?? err}`);
      return;
    }
    if (failures >= max) {
      throw new HttpException(
        `Too many failed login attempts. Please wait ${loginLockMinutes()} minutes and try again.`,
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
  }

  async registerFailure(
    workspaceId: string,
    lockId: string,
  ): Promise<{ failures: number; justLocked: boolean }> {
    const max = loginLockAttempts();
    if (max <= 0) return { failures: 0, justLocked: false };
    const key = loginFailKey(workspaceId, lockId);
    try {
      const res = await this.redis
        .multi()
        .incr(key)
        .pexpire(key, loginLockMinutes() * 60_000)
        .exec();
      const failures = Number(res?.[0]?.[1] ?? 0);
      return { failures, justLocked: failures === max };
    } catch (err: any) {
      this.logger.warn(`Failed attempt not counted: ${err?.message ?? err}`);
      return { failures: 0, justLocked: false };
    }
  }

  async registerSuccess(workspaceId: string, lockId: string) {
    await this.redis.del(loginFailKey(workspaceId, lockId)).catch(() => undefined);
  }

  async listLocked(workspaceId: string): Promise<LockedAccount[]> {
    const prefix = `${LOGIN_FAIL_PREFIX}${workspaceId}:`;
    const keys: string[] = [];
    let cursor = '0';
    do {
      const [next, batch] = await this.redis.scan(
        cursor,
        'MATCH',
        `${prefix.replace(/[\\*?[\]^]/g, (c) => `\\${c}`)}*`,
        'COUNT',
        500,
      );
      cursor = next;
      keys.push(...batch);
    } while (cursor !== '0' && keys.length < 5000);

    const items: { userId: string; failures: number; ttl: number }[] = [];
    for (const k of keys) {
      const id = k.slice(prefix.length);
      if (id.startsWith('h:')) continue;
      const [v, ttl] = await Promise.all([this.redis.get(k), this.redis.pttl(k)]);
      const failures = Number(v ?? 0);
      if (failures > 0) items.push({ userId: id, failures, ttl });
    }
    if (items.length === 0) return [];

    const users = await this.db
      .selectFrom('users')
      .select(['id', 'name', 'email', 'role'])
      .where('workspaceId', '=', workspaceId)
      .where('id', 'in', items.map((i) => i.userId))
      .execute();
    const byId = new Map(users.map((u) => [u.id, u]));
    const max = loginLockAttempts();
    return items
      .filter((i) => byId.has(i.userId))
      .map((i) => {
        const u = byId.get(i.userId);
        return {
          userId: i.userId,
          name: u.name,
          email: u.email,
          role: u.role,
          failures: i.failures,
          locked: max > 0 && i.failures >= max,
          expiresInSeconds: i.ttl > 0 ? Math.ceil(i.ttl / 1000) : 0,
        };
      })
      .sort(
        (a, b) => Number(b.locked) - Number(a.locked) || b.failures - a.failures,
      );
  }

  async unlock(workspaceId: string, userId: string) {
    await this.redis.del(loginFailKey(workspaceId, userId));
  }

  limits() {
    return {
      ipPerMinute: loginIpLimit(),
      lockAttempts: loginLockAttempts(),
      lockMinutes: loginLockMinutes(),
    };
  }
}
