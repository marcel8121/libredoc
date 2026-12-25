// LibreDoc (AGPL-3.0).
import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { InjectKysely } from 'nestjs-kysely';
import { sql } from 'kysely';
import { KyselyDB } from '@docmost/db/types/kysely.types';
import { executeTx } from '@docmost/db/utils';
import { pagesWithVolatileFormulas, recomputeBase } from './base-formula';
import { PropInfo } from './formula/formula.compile';

const INTERVAL_MS = 60 * 60 * 1000;
const FIRST_RUN_MS = Math.max(1000, Number(process.env.LIBREDOC_FORMULA_REFRESH_FIRST_RUN_MS) || 2 * 60 * 1000);
const LOCK_KEY = 7_424_001;

@Injectable()
export class BaseFormulaRefreshService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger('BaseFormulaRefresh');
  private timer?: NodeJS.Timeout;
  private first?: NodeJS.Timeout;

  constructor(@InjectKysely() private readonly db: KyselyDB) {}

  onModuleInit() {
    this.timer = setInterval(() => void this.run(), INTERVAL_MS);
    this.timer.unref?.();
    this.first = setTimeout(() => void this.run(), FIRST_RUN_MS);
    this.first.unref?.();
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
    if (this.first) clearTimeout(this.first);
  }

  async run(now = new Date()): Promise<number> {
    let refreshed = 0;
    try {
      for (const pageId of await pagesWithVolatileFormulas(this.db)) {
        try {
          const done = await executeTx(this.db, async (trx) => {
            // Another instance may already be working on this base.
            const got = await sql<{ ok: boolean }>`SELECT pg_try_advisory_xact_lock(${LOCK_KEY}, hashtext(${pageId})) AS ok`.execute(trx);
            if (!got.rows[0]?.ok) return false;
            const props = (await trx
              .selectFrom('baseProperties')
              .select(['id', 'name', 'type', 'typeOptions'])
              .where('pageId', '=', pageId)
              .where('deletedAt', 'is', null)
              .execute()) as PropInfo[];
            await recomputeBase(trx, pageId, props, now);
            return true;
          });
          if (done) refreshed++;
        } catch (err) {
          this.logger.warn(`Formula refresh skipped for ${pageId}: ${(err as Error).message}`);
        }
      }
    } catch (err) {
      this.logger.warn(`Formula refresh failed: ${(err as Error).message}`);
    }
    return refreshed;
  }
}
