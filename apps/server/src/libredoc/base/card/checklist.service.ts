// LibreDoc (AGPL-3.0).
import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectKysely } from 'nestjs-kysely';
import { sql } from 'kysely';
import { KyselyDB } from '@docmost/db/types/kysely.types';
import { executeTx } from '@docmost/db/utils';
import { User } from '@docmost/db/types/entity.types';
import { libredocDb } from '../../database/types';
import { shortId } from '../base.util';
import { BaseService } from '../base.service';
import { BaseCardService } from './card.service';
import { countWhere, withLockedRow } from './card.lock';
import {
  ChecklistChange,
  MAX_CHECKLISTS_PER_PAGE,
  MAX_CHECKLISTS_PER_ROW,
  applyChecklistChange,
  cleanChecklistTitle,
  readItems,
} from './card.util';

const asJsonb = (value: unknown) => sql`${JSON.stringify(value)}::text::jsonb` as any;

const FIELDS = ['id', 'rowId', 'title', 'items', 'createdAt', 'updatedAt'] as const;

@Injectable()
export class BaseChecklistService {
  constructor(
    @InjectKysely() private readonly rawDb: KyselyDB,
    private readonly bases: BaseService,
    private readonly cards: BaseCardService,
  ) {}

  private get db() {
    return libredocDb(this.rawDb);
  }

  private shape(row: { id: string; rowId: string; title: string; items: unknown; createdAt: unknown; updatedAt: unknown }) {
    return { id: row.id, rowId: row.rowId, title: row.title, items: readItems(row.items), createdAt: row.createdAt, updatedAt: row.updatedAt };
  }

  async list(user: User, workspaceId: string, pageId: string, rowId: string) {
    const page = await this.cards.readableRow(user, workspaceId, pageId, rowId);
    const rows = await this.db
      .selectFrom('libredocBaseRowChecklists')
      .select([...FIELDS])
      .where('rowId', '=', rowId)
      .where('pageId', '=', page.id)
      .orderBy('id', 'asc')
      .limit(MAX_CHECKLISTS_PER_ROW)
      .execute();
    return { items: rows.map((r) => this.shape(r)) };
  }

  async create(user: User, workspaceId: string, pageId: string, rowId: string, title?: string) {
    const page = await this.cards.editableRow(user, workspaceId, pageId, rowId);
    const row = await withLockedRow(this.rawDb, page.id, rowId, async (tx) => {
      if ((await countWhere(tx, 'libredocBaseRowChecklists', 'rowId', rowId)) >= MAX_CHECKLISTS_PER_ROW) {
        throw new BadRequestException('Too many checklists on this card');
      }
      if ((await countWhere(tx, 'libredocBaseRowChecklists', 'pageId', page.id)) >= MAX_CHECKLISTS_PER_PAGE) {
        throw new BadRequestException('Too many checklists in this database');
      }
      return tx
        .insertInto('libredocBaseRowChecklists')
        .values({
          workspaceId,
          pageId: page.id,
          rowId,
          creatorId: user.id,
          title: cleanChecklistTitle(title, 'Checklist'),
          items: asJsonb([]),
        })
        .returning([...FIELDS])
        .executeTakeFirstOrThrow();
    });
    return this.shape(row);
  }

  async update(user: User, workspaceId: string, pageId: string, checklistId: string, change: ChecklistChange) {
    const page = await this.bases.findBasePage(workspaceId, pageId);
    await this.cards.assertReadable(user, page);
    const probe = await this.db
      .selectFrom('libredocBaseRowChecklists')
      .select('rowId')
      .where('id', '=', checklistId)
      .where('pageId', '=', page.id)
      .executeTakeFirst();
    if (!probe) throw new NotFoundException('Checklist not found');
    await this.cards.editableRow(user, workspaceId, pageId, probe.rowId);

    return executeTx(this.rawDb, async (trx) => {
      const tx = libredocDb(trx);
      const current = await tx
        .selectFrom('libredocBaseRowChecklists')
        .select([...FIELDS])
        .where('id', '=', checklistId)
        .where('pageId', '=', page.id)
        .forUpdate()
        .executeTakeFirst();
      if (!current) throw new NotFoundException('Checklist not found');
      const result = applyChecklistChange(readItems(current.items), change, () => shortId('i'));
      if (result.error) throw new BadRequestException(result.error);
      const title = change.title !== undefined ? cleanChecklistTitle(change.title, current.title) : current.title;
      const saved = await tx
        .updateTable('libredocBaseRowChecklists')
        .set({ title, items: asJsonb(result.items), updatedAt: new Date() })
        .where('id', '=', checklistId)
        .returning([...FIELDS])
        .executeTakeFirstOrThrow();
      return this.shape(saved);
    });
  }

  async remove(user: User, workspaceId: string, pageId: string, checklistId: string) {
    const page = await this.bases.findBasePage(workspaceId, pageId);
    await this.cards.assertReadable(user, page);
    const probe = await this.db
      .selectFrom('libredocBaseRowChecklists')
      .select('rowId')
      .where('id', '=', checklistId)
      .where('pageId', '=', page.id)
      .executeTakeFirst();
    if (!probe) throw new NotFoundException('Checklist not found');
    await this.cards.editableRow(user, workspaceId, pageId, probe.rowId);
    await this.db.deleteFrom('libredocBaseRowChecklists').where('id', '=', checklistId).execute();
    return { deleted: 1 };
  }
}
