// LibreDoc (AGPL-3.0). Derived from LT4-Docs (https://github.com/Lolotron4/LT4-Docs_a_Docmost-Fork, AGPL-3.0).
import { Injectable, Logger } from '@nestjs/common';
import { InjectKysely } from 'nestjs-kysely';
import { KyselyDB } from '@docmost/db/types/kysely.types';
import { Page, User } from '@docmost/db/types/entity.types';
import { pageNodeToDocxBuffer } from '@docmost/editor-ext';
import { PageRepo } from '@docmost/db/repos/page/page.repo';
import { StorageService } from '../../integrations/storage/storage.service';
import { parseDocumentJson } from '../../collaboration/collaboration.util';
import { PageAccessService } from '../../core/page/page-access/page-access.service';

const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;
export const MAX_IMAGE_BYTES = 20 * 1024 * 1024;
export const MAX_TOTAL_IMAGE_BYTES = 100 * 1024 * 1024;

export function withTitle(content: any, title?: string | null): any {
  const doc = content && content.type === 'doc' ? content : { type: 'doc', content: [] };
  const body = Array.isArray(doc.content) ? doc.content : [];
  const heading = title?.trim()
    ? [{ type: 'heading', attrs: { level: 1 }, content: [{ type: 'text', text: title.trim() }] }]
    : [];
  const rest = body.length ? body : [{ type: 'paragraph' }];
  return { ...doc, content: [...heading, ...rest] };
}

export type ImageRow = {
  filePath: string;
  fileSize: number | string | null;
  pageId: string | null;
};

@Injectable()
export class DocxExportService {
  private readonly logger = new Logger(DocxExportService.name);

  constructor(
    @InjectKysely() private readonly db: KyselyDB,
    private readonly storageService: StorageService,
    private readonly pageRepo: PageRepo,
    private readonly pageAccess: PageAccessService,
  ) {}

  async mayEmbed(att: ImageRow | undefined, page: Page, user: User): Promise<boolean> {
    if (!att?.pageId) return false;
    if (att.pageId === page.id) return true;
    const other = await this.pageRepo.findById(att.pageId);
    if (!other || other.deletedAt || other.workspaceId !== page.workspaceId) return false;
    try {
      await this.pageAccess.validateCanView(other, user);
      await this.pageAccess.validateCanExport(other.spaceId, other.workspaceId);
      return true;
    } catch {
      return false;
    }
  }

  async exportPage(page: Page, user: User): Promise<Buffer> {
    let total = 0;
    const readImage = async (src: string): Promise<Uint8Array> => {
      const id = String(src ?? '').match(UUID)?.[0];
      if (!id) return new Uint8Array();
      const att = await this.db
        .selectFrom('attachments')
        .select(['filePath', 'fileSize', 'pageId'])
        .where('id', '=', id)
        .where('workspaceId', '=', page.workspaceId)
        .where('deletedAt', 'is', null)
        .executeTakeFirst();
      if (!(await this.mayEmbed(att, page, user))) return new Uint8Array();
      const size = Number(att.fileSize ?? 0);
      if (size > MAX_IMAGE_BYTES || total + size > MAX_TOTAL_IMAGE_BYTES) return new Uint8Array();
      try {
        const data = await this.storageService.read(att.filePath);
        total += data.length;
        return new Uint8Array(data);
      } catch {
        this.logger.debug(`DOCX: image ${id} not readable`);
        return new Uint8Array();
      }
    };
    const { node } = parseDocumentJson(withTitle(page.content, page.title) as any);
    return pageNodeToDocxBuffer(node as any, readImage);
  }
}
