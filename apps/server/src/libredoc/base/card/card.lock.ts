// LibreDoc (AGPL-3.0).
import { NotFoundException } from '@nestjs/common';
import { executeTx } from '@docmost/db/utils';
import { KyselyDB } from '@docmost/db/types/kysely.types';
import { libredocDb, LibredocDB } from '../../database/types';

export async function withLockedRow<T>(
  db: KyselyDB,
  pageId: string,
  rowId: string,
  fn: (tx: LibredocDB) => Promise<T>,
): Promise<T> {
  return executeTx(db, async (trx) => {
    const tx = libredocDb(trx);
    const row = await tx
      .selectFrom('baseRows')
      .select('id')
      .where('id', '=', rowId)
      .where('pageId', '=', pageId)
      .where('deletedAt', 'is', null)
      .forUpdate()
      .executeTakeFirst();
    if (!row) throw new NotFoundException('Row not found');
    return fn(tx);
  });
}

export async function countWhere(
  tx: LibredocDB,
  table: 'libredocBaseRowComments' | 'libredocBaseRowChecklists' | 'libredocBaseRowAttachments',
  column: 'rowId' | 'pageId',
  value: string,
): Promise<number> {
  const res = await tx
    .selectFrom(table)
    .select((eb) => eb.fn.countAll<string>().as('n'))
    .where(column as any, '=', value)
    .executeTakeFirst();
  return Number((res as any)?.n ?? 0);
}
