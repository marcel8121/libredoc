// LibreDoc (AGPL-3.0).
import { BadRequestException, ForbiddenException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { InjectKysely } from 'nestjs-kysely';
import { sql } from 'kysely';
import { KyselyDB } from '@docmost/db/types/kysely.types';
import { Page, User } from '@docmost/db/types/entity.types';
import { PageAccessService } from '../../../core/page/page-access/page-access.service';
import { AuditResource } from '../../../common/events/audit-events';
import { AUDIT_SERVICE, IAuditService } from '../../../integrations/audit/audit.service';
import { LibredocAuditEvent, asAuditEvent } from '../../audit/libredoc-audit-events';
import { libredocDb } from '../../database/types';
import { BaseService } from '../base.service';
import { MAX_COMMENTS_PER_PAGE, MAX_COMMENTS_PER_ROW, cleanComment } from './card.util';
import { countWhere, withLockedRow } from './card.lock';

export type CardSummary = { comments: number; checklistDone: number; checklistTotal: number; files: number };

@Injectable()
export class BaseCardService {
  constructor(
    @InjectKysely() private readonly rawDb: KyselyDB,
    private readonly bases: BaseService,
    private readonly pageAccess: PageAccessService,
    @Inject(AUDIT_SERVICE) private readonly auditService: IAuditService,
  ) {}

  private get db() {
    return libredocDb(this.rawDb);
  }

  private audit(event: string, page: Pick<Page, 'id' | 'spaceId'>, metadata?: Record<string, unknown>) {
    this.auditService.log({
      event: asAuditEvent(event),
      resourceType: AuditResource.PAGE,
      resourceId: page.id,
      spaceId: page.spaceId,
      metadata,
    });
  }

  async readableRow(user: User, workspaceId: string, pageId: string, rowId: string) {
    const page = await this.bases.findBasePage(workspaceId, pageId);
    await this.pageAccess.validateCanView(page, user);
    await this.assertRow(page.id, rowId);
    return page;
  }

  async assertReadable(user: User, page: Page) {
    await this.pageAccess.validateCanView(page, user);
  }

  async editableRow(user: User, workspaceId: string, pageId: string, rowId: string) {
    const page = await this.bases.findBasePage(workspaceId, pageId);
    await this.pageAccess.validateCanEdit(page, user);
    await this.assertRow(page.id, rowId);
    return page;
  }

  async assertRow(pageId: string, rowId: string) {
    const row = await this.db
      .selectFrom('baseRows')
      .select('id')
      .where('id', '=', rowId)
      .where('pageId', '=', pageId)
      .where('deletedAt', 'is', null)
      .executeTakeFirst();
    if (!row) throw new NotFoundException('Row not found');
  }

  async listComments(user: User, workspaceId: string, pageId: string, rowId: string) {
    const page = await this.readableRow(user, workspaceId, pageId, rowId);
    const items = await this.db
      .selectFrom('libredocBaseRowComments as c')
      .leftJoin('users as u', 'u.id', 'c.creatorId')
      .select(['c.id', 'c.rowId', 'c.content', 'c.createdAt', 'c.updatedAt', 'c.creatorId', 'u.name as authorName', 'u.avatarUrl as authorAvatar'])
      .where('c.rowId', '=', rowId)
      .where('c.pageId', '=', page.id)
      .orderBy('c.id', 'asc')
      .limit(MAX_COMMENTS_PER_ROW)
      .execute();
    return {
      items: items.map((c) => ({
        id: c.id,
        rowId: c.rowId,
        content: c.content,
        createdAt: c.createdAt,
        updatedAt: c.updatedAt,
        author: c.creatorId ? { id: c.creatorId, name: c.authorName ?? '', avatarUrl: c.authorAvatar ?? null } : null,
      })),
    };
  }

  async createComment(user: User, workspaceId: string, pageId: string, rowId: string, content: string) {
    const page = await this.bases.findBasePage(workspaceId, pageId);
    await this.pageAccess.validateCanComment(page, user, workspaceId);
    const text = cleanComment(content);
    if (!text) throw new BadRequestException('The comment is empty');
    const row = await withLockedRow(this.rawDb, page.id, rowId, async (tx) => {
      if ((await countWhere(tx, 'libredocBaseRowComments', 'rowId', rowId)) >= MAX_COMMENTS_PER_ROW) {
        throw new BadRequestException('Too many comments on this card');
      }
      if ((await countWhere(tx, 'libredocBaseRowComments', 'pageId', page.id)) >= MAX_COMMENTS_PER_PAGE) {
        throw new BadRequestException('Too many comments in this database');
      }
      return tx
        .insertInto('libredocBaseRowComments')
        .values({ workspaceId, pageId: page.id, rowId, creatorId: user.id, content: text })
        .returning(['id', 'rowId', 'content', 'createdAt', 'updatedAt'])
        .executeTakeFirstOrThrow();
    });
    this.audit(LibredocAuditEvent.BASE_COMMENT_CREATED, page, { chars: text.length });
    return { ...row, author: { id: user.id, name: user.name, avatarUrl: user.avatarUrl ?? null } };
  }

  private async ownComment(user: User, workspaceId: string, pageId: string, commentId: string) {
    const page = await this.bases.findBasePage(workspaceId, pageId);
    await this.pageAccess.validateCanView(page, user);
    const comment = await this.db
      .selectFrom('libredocBaseRowComments')
      .select(['id', 'creatorId', 'rowId'])
      .where('id', '=', commentId)
      .where('pageId', '=', page.id)
      .executeTakeFirst();
    if (!comment) throw new NotFoundException('Comment not found');
    return { page, comment };
  }

  async updateComment(user: User, workspaceId: string, pageId: string, commentId: string, content: string) {
    const { page, comment } = await this.ownComment(user, workspaceId, pageId, commentId);
    if (comment.creatorId !== user.id) throw new ForbiddenException();
    await this.pageAccess.validateCanComment(page, user, workspaceId);
    const text = cleanComment(content);
    if (!text) throw new BadRequestException('The comment is empty');
    return this.db
      .updateTable('libredocBaseRowComments')
      .set({ content: text, updatedAt: new Date() })
      .where('id', '=', commentId)
      .returning(['id', 'rowId', 'content', 'createdAt', 'updatedAt'])
      .executeTakeFirstOrThrow();
  }

  async deleteComment(user: User, workspaceId: string, pageId: string, commentId: string) {
    const { page, comment } = await this.ownComment(user, workspaceId, pageId, commentId);
    if (comment.creatorId === user.id) {
      await this.pageAccess.validateCanView(page, user);
    } else {
      await this.pageAccess.validateCanEdit(page, user);
    }
    await this.db.deleteFrom('libredocBaseRowComments').where('id', '=', commentId).execute();
    this.audit(LibredocAuditEvent.BASE_COMMENT_DELETED, page, { own: comment.creatorId === user.id });
    return { deleted: 1 };
  }

  async summary(user: User, workspaceId: string, pageId: string) {
    const page = await this.bases.findBasePage(workspaceId, pageId);
    await this.pageAccess.validateCanView(page, user);
    const comments = await this.db
      .selectFrom('libredocBaseRowComments')
      .select(['rowId', sql<string>`count(*)`.as('n')])
      .where('pageId', '=', page.id)
      .groupBy('rowId')
      .execute();
    const items: Record<string, CardSummary> = {};
    const entry = (rowId: string) => (items[rowId] ??= { comments: 0, checklistDone: 0, checklistTotal: 0, files: 0 });
    for (const c of comments) entry(c.rowId).comments = Number(c.n);
    const arr = sql`case when jsonb_typeof(c.items) = 'array' then c.items else '[]'::jsonb end`;
    const lists = await this.db
      .selectFrom('libredocBaseRowChecklists as c')
      .select([
        'c.rowId',
        sql<string>`coalesce(sum(jsonb_array_length(${arr})), 0)`.as('total'),
        sql<string>`coalesce(sum((select count(*) from jsonb_array_elements(${arr}) e where e->>'done' = 'true')), 0)`.as('done'),
      ])
      .where('c.pageId', '=', page.id)
      .groupBy('c.rowId')
      .execute();
    for (const l of lists) {
      const e = entry(l.rowId);
      e.checklistTotal = Number(l.total);
      e.checklistDone = Number(l.done);
    }
    const files = await this.db
      .selectFrom('libredocBaseRowAttachments')
      .select(['rowId', sql<string>`count(*)`.as('n')])
      .where('pageId', '=', page.id)
      .groupBy('rowId')
      .execute();
    for (const f of files) entry(f.rowId).files = Number(f.n);
    return { items };
  }
}
