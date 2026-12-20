// LibreDoc (AGPL-3.0).
import { BadRequestException, Inject, Injectable } from '@nestjs/common';
import { InjectKysely } from 'nestjs-kysely';
import { generateJitteredKeyBetween, generateNJitteredKeysBetween } from 'fractional-indexing-jittered';
import { KyselyDB } from '@docmost/db/types/kysely.types';
import { executeTx } from '@docmost/db/utils';
import { User } from '@docmost/db/types/entity.types';
import { PageService } from '../../core/page/services/page.service';
import { PageAccessService } from '../../core/page/page-access/page-access.service';
import { AUDIT_SERVICE, IAuditService } from '../../integrations/audit/audit.service';
import { AuditResource } from '../../common/events/audit-events';
import { LibredocAuditEvent, asAuditEvent } from '../audit/libredoc-audit-events';
import { BaseService } from './base.service';
import { MAX_PROPERTIES, MAX_ROWS, PropertyType, assertRowSize, cleanText, shortId } from './base.util';
import {
  CSV_MAX_BYTES,
  CsvDelimiter,
  buildCsv,
  decodeCsv,
  detectDelimiter,
  inferColumnType,
  parseCsv,
  typeColumn,
  uniqueNames,
} from './base-csv';

const json = (value: unknown) => (value ?? null) as any;
const INSERT_CHUNK = 500;

export interface CsvImportResult {
  id: string;
  slugId: string;
  spaceId: string;
  rows: number;
  columns: number;
  skippedRows: number;
  truncatedRows: boolean;
  truncatedColumns: boolean;
  encoding: string;
  delimiter: string;
}

@Injectable()
export class BaseCsvService {
  constructor(
    @InjectKysely() private readonly db: KyselyDB,
    private readonly bases: BaseService,
    private readonly pageService: PageService,
    private readonly pageAccess: PageAccessService,
    @Inject(AUDIT_SERVICE) private readonly auditService: IAuditService,
  ) {}

  async exportCsv(user: User, workspaceId: string, pageId: string, delimiter: CsvDelimiter = ';') {
    const page = await this.bases.findBasePage(workspaceId, pageId);
    await this.pageAccess.validateCanView(page, user);
    await this.pageAccess.validateCanExport(page.spaceId, page.workspaceId);
    const [props, { items }] = await Promise.all([
      this.bases.listProperties(page.id),
      this.bases.rows(user, workspaceId, pageId),
    ]);
    const personIds = new Set<string>();
    for (const p of props) {
      if (p.type === 'person') {
        for (const r of items) for (const id of ((r.cells as any)?.[p.id] ?? []) as string[]) personIds.add(id);
      }
      if (p.type === 'lastEditedBy') for (const r of items) if (r.lastUpdatedById) personIds.add(r.lastUpdatedById);
    }
    const people = new Map<string, string>();
    if (personIds.size) {
      const all = [...personIds];
      for (let i = 0; i < all.length; i += 200) {
        const { items: found } = await this.bases.people(user, workspaceId, pageId, all.slice(i, i + 200));
        for (const u of found) if (u.name) people.set(u.id, u.name);
      }
    }
    const csv = buildCsv(props, items, delimiter, true, people);
    this.auditService.log({
      event: asAuditEvent(LibredocAuditEvent.BASE_EXPORTED),
      resourceType: AuditResource.PAGE,
      resourceId: page.id,
      spaceId: page.spaceId,
      metadata: { pageTitle: page.title, format: 'csv', rows: items.length, properties: props.length },
    });
    return { title: page.title, csv };
  }

  async importCsv(
    user: User,
    workspaceId: string,
    input: { buffer: Buffer; fileName: string; spaceId?: string; parentPageId?: string; title?: string },
  ): Promise<CsvImportResult> {
    if (input.buffer.length > CSV_MAX_BYTES) throw new BadRequestException('The file is too large (limit 5 MB)');
    const spaceId = await this.bases.resolveCreateTarget(user, workspaceId, input);

    const { text, encoding } = decodeCsv(input.buffer);
    const delimiter = detectDelimiter(text);
    const parsed = parseCsv(text, delimiter, { maxRows: MAX_ROWS + 1, maxCols: MAX_PROPERTIES });
    if (parsed.rows.length === 0) throw new BadRequestException('The file contains no data');
    const [header, ...body] = parsed.rows;
    const width = header.length;
    if (width === 0 || (width === 1 && header[0].trim() === '')) throw new BadRequestException('The file has no column names');

    const names = uniqueNames(header);
    const columns = names.map((name, c) => {
      const raw = body.map((r) => r[c] ?? '');
      const guess = c === 0 ? { type: 'text' as PropertyType } : inferColumnType(raw);
      return { name, ...typeColumn(raw, guess) };
    });

    const props = columns.map((col, c) => ({ id: shortId('p'), c, col }));
    const rows: Record<string, unknown>[] = [];
    let skippedRows = 0;
    body.forEach((_, r) => {
      const cells: Record<string, unknown> = {};
      for (const p of props) {
        const v = p.col.values[r];
        if (v !== undefined) cells[p.id] = v;
      }
      if (Object.keys(cells).length === 0) return;
      try {
        assertRowSize(cells);
      } catch {
        skippedRows++;
        return;
      }
      rows.push(cells);
    });

    const title = cleanText(input.title ?? '', 500).trim() || cleanText(input.fileName.replace(/\.[^.]*$/, ''), 500).trim() || 'CSV';
    const positions = rows.length ? generateNJitteredKeysBetween(null, null, rows.length) : [];

    const page = await executeTx(this.db, async (trx) => {
      const created = await this.pageService.create(
        user.id,
        workspaceId,
        { title, parentPageId: input.parentPageId, spaceId },
        trx,
        true,
      );
      const base = { pageId: created.id, workspaceId: created.workspaceId };
      let pos: string | null = null;
      for (const p of props) {
        pos = generateJitteredKeyBetween(pos, null);
        await trx
          .insertInto('baseProperties')
          .values({
            ...base,
            id: p.id,
            name: p.col.name,
            type: p.col.type,
            position: pos,
            typeOptions: p.col.typeOptions ? json(p.col.typeOptions) : null,
            isPrimary: p.c === 0,
          })
          .execute();
      }
      const de = (user.locale ?? '').toLowerCase().startsWith('de');
      await trx
        .insertInto('baseViews')
        .values({ ...base, name: de ? 'Tabelle' : 'Table', type: 'table', position: generateJitteredKeyBetween(null, null), config: json({}), creatorId: user.id })
        .execute();
      for (let i = 0; i < rows.length; i += INSERT_CHUNK) {
        await trx
          .insertInto('baseRows')
          .values(
            rows.slice(i, i + INSERT_CHUNK).map((cells, k) => ({
              ...base,
              position: positions[i + k],
              cells: json(cells),
              creatorId: user.id,
              lastUpdatedById: user.id,
            })),
          )
          .execute();
      }
      return created;
    });

    this.auditService.log({
      event: asAuditEvent(LibredocAuditEvent.BASE_CREATED),
      resourceType: AuditResource.PAGE,
      resourceId: page.id,
      spaceId: page.spaceId,
      metadata: { pageTitle: page.title, source: 'csv', rows: rows.length, properties: props.length },
    });

    return {
      id: page.id,
      slugId: page.slugId,
      spaceId: page.spaceId,
      rows: rows.length,
      columns: props.length,
      skippedRows,
      truncatedRows: parsed.truncatedRows,
      truncatedColumns: parsed.truncatedColumns,
      encoding,
      delimiter,
    };
  }
}

