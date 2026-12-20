// LibreDoc (AGPL-3.0).
import { BadRequestException, Inject, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { InjectKysely } from 'nestjs-kysely';
import { KyselyDB } from '@docmost/db/types/kysely.types';
import { Page, User, Workspace } from '@docmost/db/types/entity.types';
import { executeTx } from '@docmost/db/utils';
import { AttachmentRepo } from '@docmost/db/repos/attachment/attachment.repo';
import { StorageService } from '../../../integrations/storage/storage.service';
import { AttachmentService } from '../../../core/attachment/services/attachment.service';
import { AttachmentType } from '../../../core/attachment/attachment.constants';
import { PageAccessService } from '../../../core/page/page-access/page-access.service';
import { AuditResource } from '../../../common/events/audit-events';
import { AUDIT_SERVICE, IAuditService } from '../../../integrations/audit/audit.service';
import { LibredocAuditEvent, asAuditEvent } from '../../audit/libredoc-audit-events';
import { libredocDb } from '../../database/types';
import { MAX_FILES_PER_PAGE, MAX_FILES_PER_ROW } from './card.util';
import { countWhere, withLockedRow } from './card.lock';

@Injectable()
export class CardFilesService {
  private readonly logger = new Logger(CardFilesService.name);

  constructor(
    @InjectKysely() private readonly rawDb: KyselyDB,
    private readonly attachmentService: AttachmentService,
    private readonly attachmentRepo: AttachmentRepo,
    private readonly pageAccess: PageAccessService,
    private readonly storage: StorageService,
    @Inject(AUDIT_SERVICE) private readonly auditService: IAuditService,
  ) {}

  private get db() {
    return libredocDb(this.rawDb);
  }

  private shape(a: { id: string; fileName: string; fileSize: unknown; mimeType: string | null; fileExt: string; createdAt: unknown; creatorId: string | null; creatorName?: string | null }) {
    return {
      id: a.id,
      fileName: a.fileName,
      fileSize: Number(a.fileSize ?? 0),
      mimeType: a.mimeType,
      fileExt: a.fileExt,
      createdAt: a.createdAt,
      creator: a.creatorId ? { id: a.creatorId, name: a.creatorName ?? '' } : null,
      url: `/api/files/${a.id}/${encodeURIComponent(a.fileName)}`,
    };
  }

  async list(pageId: string, rowId: string) {
    const rows = await this.db
      .selectFrom('libredocBaseRowAttachments as l')
      .innerJoin('attachments as a', 'a.id', 'l.attachmentId')
      .leftJoin('users as u', 'u.id', 'l.creatorId')
      .select(['a.id', 'a.fileName', 'a.fileSize', 'a.mimeType', 'a.fileExt', 'l.createdAt', 'l.creatorId', 'u.name as creatorName'])
      .where('l.rowId', '=', rowId)
      .where('l.pageId', '=', pageId)
      .orderBy('l.id', 'asc')
      .limit(MAX_FILES_PER_ROW)
      .execute();
    return { items: rows.map((r) => this.shape(r as any)) };
  }

  async add(opts: { file: any; user: User; workspace: Workspace; page: { id: string; spaceId: string }; rowId: string }) {
    const { file, user, workspace, page, rowId } = opts;
    const count = await this.db
      .selectFrom('libredocBaseRowAttachments')
      .select((eb) => eb.fn.countAll<string>().as('n'))
      .where('rowId', '=', rowId)
      .executeTakeFirst();
    if (Number(count?.n ?? 0) >= MAX_FILES_PER_ROW) throw new BadRequestException('Too many files on this card');

    const { attachment } = await this.attachmentService.uploadFile({
      filePromise: file,
      pageId: page.id,
      spaceId: page.spaceId,
      userId: user.id,
      workspaceId: workspace.id,
      type: AttachmentType.File,
    });
    try {
      await withLockedRow(this.rawDb, page.id, rowId, async (tx) => {
        if ((await countWhere(tx, 'libredocBaseRowAttachments', 'rowId', rowId)) >= MAX_FILES_PER_ROW) {
          throw new BadRequestException('Too many files on this card');
        }
        if ((await countWhere(tx, 'libredocBaseRowAttachments', 'pageId', page.id)) >= MAX_FILES_PER_PAGE) {
          throw new BadRequestException('Too many files in this database');
        }
        await tx
          .insertInto('libredocBaseRowAttachments')
          .values({ workspaceId: workspace.id, pageId: page.id, rowId, attachmentId: attachment.id, creatorId: user.id })
          .execute();
      });
    } catch (err) {
      await this.attachmentService
        .deleteAttachment(attachment)
        .catch((e) => this.logger.warn(`Orphan upload cleanup failed: ${e?.message ?? e}`));
      throw err;
    }
    this.auditService.log({
      event: asAuditEvent(LibredocAuditEvent.BASE_FILE_ADDED),
      resourceType: AuditResource.PAGE,
      resourceId: page.id,
      spaceId: page.spaceId,
      metadata: { size: Number(attachment.fileSize ?? 0), ext: attachment.fileExt },
    });
    return this.shape({ ...attachment, creatorId: user.id, creatorName: user.name } as any);
  }

  async remove(user: User, page: Page, attachmentId: string) {
    await this.pageAccess.validateCanView(page, user);
    const link = await this.db
      .selectFrom('libredocBaseRowAttachments')
      .select(['id', 'creatorId'])
      .where('attachmentId', '=', attachmentId)
      .where('pageId', '=', page.id)
      .executeTakeFirst();
    if (!link) throw new NotFoundException('File not found');
    if (link.creatorId !== user.id) await this.pageAccess.validateCanEdit(page, user);
    const attachment = await this.attachmentRepo.findById(attachmentId);
    if (attachment) await this.attachmentService.deleteAttachment(attachment);
    await this.db.deleteFrom('libredocBaseRowAttachments').where('id', '=', link.id).execute();
    this.auditService.log({
      event: asAuditEvent(LibredocAuditEvent.BASE_FILE_REMOVED),
      resourceType: AuditResource.PAGE,
      resourceId: page.id,
      spaceId: page.spaceId,
      metadata: { own: link.creatorId === user.id },
    });
    return { deleted: 1 };
  }

  async deleteRows(pageId: string, rowIds: string[]): Promise<{ deleted: number; filePaths: string[] }> {
    return executeTx(this.rawDb, async (trx) => {
      const tx = libredocDb(trx);
      await tx.selectFrom('baseRows').select('id').where('pageId', '=', pageId).where('id', 'in', rowIds).forUpdate().execute();
      const links = await tx
        .deleteFrom('libredocBaseRowAttachments')
        .where('pageId', '=', pageId)
        .where('rowId', 'in', rowIds)
        .returning('attachmentId')
        .execute();
      const res = await tx.deleteFrom('baseRows').where('pageId', '=', pageId).where('id', 'in', rowIds).executeTakeFirst();
      let filePaths: string[] = [];
      if (links.length > 0) {
        const files = await tx
          .deleteFrom('attachments')
          .where('id', 'in', links.map((l) => l.attachmentId))
          .returning('filePath')
          .execute();
        filePaths = files.map((f) => f.filePath);
      }
      return { deleted: Number(res.numDeletedRows ?? 0), filePaths };
    });
  }

  async removeFromStorage(filePaths: string[]) {
    for (const path of filePaths) {
      try {
        await this.storage.delete(path);
      } catch (err: any) {
        this.logger.warn(`Card file cleanup failed for ${path}: ${err?.message ?? err}`);
      }
    }
  }
}
