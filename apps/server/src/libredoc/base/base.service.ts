// LibreDoc (AGPL-3.0). Derived from LT4-Docs (https://github.com/Lolotron4/LT4-Docs_a_Docmost-Fork, AGPL-3.0).
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectKysely } from 'nestjs-kysely';
import { sql } from 'kysely';
import { generateJitteredKeyBetween } from 'fractional-indexing-jittered';
import { KyselyDB, KyselyTransaction } from '@docmost/db/types/kysely.types';
import { executeTx } from '@docmost/db/utils';
import { PageRepo } from '@docmost/db/repos/page/page.repo';
import { Page, User } from '@docmost/db/types/entity.types';
import { PageService } from '../../core/page/services/page.service';
import { CardFilesService } from './card/card-files.service';
import { PageAccessService } from '../../core/page/page-access/page-access.service';
import SpaceAbilityFactory from '../../core/casl/abilities/space-ability.factory';
import {
  SpaceCaslAction,
  SpaceCaslSubject,
} from '../../core/casl/interfaces/space-ability.type';
import { AUDIT_SERVICE, IAuditService } from '../../integrations/audit/audit.service';
import { AuditResource } from '../../common/events/audit-events';
import { LibredocAuditEvent, asAuditEvent } from '../audit/libredoc-audit-events';
import { FormulaError, LIMITS as FORMULA_LIMITS } from './formula/formula.types';
import { StoredFormula, compileFormula, isStoredFormula } from './formula/formula.compile';
import { printFormula } from './formula/formula.parser';
import { applyFormulasToRow, isFormulaProp, publicTypeOptions, recomputeBase } from './base-formula';
import {
  BaseTemplateName,
  ConvertToBaseDto,
  CreateBaseDto,
  CreatePropertyDto,
  CreateRowDto,
  ChangeOptionsDto,
  CreateViewDto,
  MovePropertyDto,
  MoveRowDto,
  UpdatePropertyDto,
  UpdateRowDto,
  UpdateViewDto,
} from './base.dto';
import {
  MAX_PROPERTIES,
  MAX_ROWS,
  MAX_ROW_BYTES,
  MAX_VIEWS,
  OptionOp,
  PropertyType,
  ViewType,
  applyOptionOp,
  assertRowSize,
  isFixedType,
  cleanText,
  convertCells,
  keepUnknownOptions,
  getOptions,
  sanitizeCell,
  sanitizeTypeOptions,
  sanitizeViewConfig,
  shortId,
} from './base.util';

type PropertyRow = {
  id: string;
  name: string;
  type: PropertyType;
  position: string;
  typeOptions: unknown;
  isPrimary: boolean;
};

const ROW_FIELDS = ['id', 'cells', 'position', 'createdAt', 'updatedAt', 'creatorId', 'lastUpdatedById'] as const;

const json = (value: unknown) => (value ?? null) as any;

function isEmptyDoc(content: unknown): boolean {
  const nodes = (content as any)?.content;
  if (!Array.isArray(nodes)) return true;
  return nodes.every(
    (n: any) => n?.type === 'paragraph' && (!Array.isArray(n.content) || n.content.length === 0),
  );
}

const publicProp = <T extends { type: string; typeOptions: unknown }>(p: T): T => ({ ...p, typeOptions: publicTypeOptions(p) });

@Injectable()
export class BaseService {
  constructor(
    @InjectKysely() private readonly db: KyselyDB,
    private readonly pageRepo: PageRepo,
    private readonly pageService: PageService,
    private readonly pageAccess: PageAccessService,
    private readonly spaceAbility: SpaceAbilityFactory,
    @Inject(AUDIT_SERVICE) private readonly auditService: IAuditService,
    private readonly cardFiles: CardFilesService,
  ) {}

  private audit(
    event: string,
    page: Pick<Page, 'id' | 'spaceId' | 'title'>,
    metadata?: Record<string, unknown>,
  ) {
    this.auditService.log({
      event: asAuditEvent(event),
      resourceType: AuditResource.PAGE,
      resourceId: page.id,
      spaceId: page.spaceId,
      metadata: { pageTitle: page.title, ...metadata },
    });
  }

  private checkRowSize(cells: unknown) {
    try {
      assertRowSize(cells);
    } catch (err) {
      throw new BadRequestException((err as Error).message);
    }
  }

  async resolveCreateTarget(
    user: User,
    workspaceId: string,
    target: { spaceId?: string; parentPageId?: string },
  ): Promise<string> {
    if (target.parentPageId) {
      const parent = await this.pageRepo.findById(target.parentPageId);
      if (!parent || parent.deletedAt || parent.workspaceId !== workspaceId) {
        throw new NotFoundException('Parent page not found');
      }
      await this.pageAccess.validateCanEdit(parent, user);
      return parent.spaceId;
    }
    if (!target.spaceId) throw new BadRequestException('spaceId or parentPageId is required');
    const ability = await this.spaceAbility.createForUser(user, target.spaceId);
    if (ability.cannot(SpaceCaslAction.Create, SpaceCaslSubject.Page)) {
      throw new ForbiddenException();
    }
    return target.spaceId;
  }

  async create(user: User, workspaceId: string, dto: CreateBaseDto) {
    const spaceId = await this.resolveCreateTarget(user, workspaceId, dto);

    const page = await executeTx(this.db, async (trx) => {
      const created = await this.pageService.create(
        user.id,
        workspaceId,
        { title: dto.title, parentPageId: dto.parentPageId, spaceId },
        trx,
        true,
      );
      await this.applyTemplate(trx, created, user, dto.template);
      return created;
    });
    this.audit(LibredocAuditEvent.BASE_CREATED, page, { template: dto.template ?? 'table' });
    return { id: page.id, slugId: page.slugId, spaceId: page.spaceId };
  }

  async convert(user: User, workspaceId: string, dto: ConvertToBaseDto) {
    const page = await this.pageRepo.findById(dto.pageId, {
      includeContent: true,
      includeTextContent: true,
    });
    if (!page || page.deletedAt || page.workspaceId !== workspaceId) {
      throw new NotFoundException('Page not found');
    }
    await this.pageAccess.validateCanEdit(page, user);
    if (page.isBase) return { id: page.id, slugId: page.slugId };
    if ((page.textContent ?? '').trim().length > 0 || !isEmptyDoc(page.content)) {
      throw new BadRequestException('Only empty pages can be turned into a database');
    }
    await executeTx(this.db, async (trx) => {
      await trx
        .updateTable('pages')
        .set({ isBase: true, updatedAt: new Date(), lastUpdatedById: user.id })
        .where('id', '=', page.id)
        .execute();
      await this.applyTemplate(trx, page, user, dto.template);
    });
    this.audit(LibredocAuditEvent.BASE_CREATED, page, { template: dto.template ?? 'table', converted: true });
    return { id: page.id, slugId: page.slugId };
  }

  private async applyTemplate(
    trx: KyselyTransaction,
    page: Pick<Page, 'id' | 'workspaceId'>,
    user: User,
    template: BaseTemplateName = 'table',
  ) {
    const de = (user.locale ?? '').toLowerCase().startsWith('de');
    const L = (deText: string, enText: string) => (de ? deText : enText);
    const base = { pageId: page.id, workspaceId: page.workspaceId };

    const props: { id: string; name: string; type: PropertyType; typeOptions?: unknown; isPrimary?: boolean }[] = [
      { id: shortId('p'), name: 'Name', type: 'text', isPrimary: true },
    ];
    let statusId: string | null = null;
    let dateId: string | null = null;
    if (template === 'kanban') {
      statusId = shortId('p');
      props.push({
        id: statusId,
        name: 'Status',
        type: 'select',
        typeOptions: {
          options: [
            { id: shortId('o'), name: L('Zu erledigen', 'To do'), color: 'gray' },
            { id: shortId('o'), name: L('In Arbeit', 'In progress'), color: 'blue' },
            { id: shortId('o'), name: L('Erledigt', 'Done'), color: 'green' },
          ],
        },
      });
      props.push({ id: shortId('p'), name: L('Zuständig', 'Assignee'), type: 'text' });
    } else if (template === 'calendar') {
      dateId = shortId('p');
      props.push({ id: dateId, name: L('Datum', 'Date'), type: 'date' });
      props.push({ id: shortId('p'), name: L('Notizen', 'Notes'), type: 'text' });
    } else {
      props.push({ id: shortId('p'), name: L('Tags', 'Tags'), type: 'multiSelect', typeOptions: { options: [] } });
      props.push({ id: shortId('p'), name: L('Notizen', 'Notes'), type: 'text' });
    }

    let pos: string | null = null;
    for (const p of props) {
      pos = generateJitteredKeyBetween(pos, null);
      await trx
        .insertInto('baseProperties')
        .values({
          ...base,
          id: p.id,
          name: p.name,
          type: p.type,
          position: pos,
          typeOptions: p.typeOptions ? json(p.typeOptions) : null,
          isPrimary: !!p.isPrimary,
        })
        .execute();
    }

    const views: { name: string; type: ViewType; config: Record<string, unknown> }[] = [];
    if (template === 'kanban') {
      views.push({ name: L('Board', 'Board'), type: 'kanban', config: { groupByPropertyId: statusId } });
    } else if (template === 'calendar') {
      views.push({ name: L('Kalender', 'Calendar'), type: 'calendar', config: { datePropertyId: dateId } });
    }
    views.push({ name: L('Tabelle', 'Table'), type: 'table', config: {} });

    pos = null;
    for (const v of views) {
      pos = generateJitteredKeyBetween(pos, null);
      await trx
        .insertInto('baseViews')
        .values({ ...base, name: v.name, type: v.type, position: pos, config: json(v.config), creatorId: user.id })
        .execute();
    }

    if (template === 'table') {
      pos = null;
      for (let i = 0; i < 3; i++) {
        pos = generateJitteredKeyBetween(pos, null);
        await trx
          .insertInto('baseRows')
          .values({ ...base, position: pos, cells: json({}), creatorId: user.id, lastUpdatedById: user.id })
          .execute();
      }
    }
  }

  async info(user: User, workspaceId: string, pageId: string) {
    const page = await this.findBasePage(workspaceId, pageId);
    const { canEdit } = await this.pageAccess.validateCanViewWithPermissions(page, user);
    const canComment = canEdit || (await this.pageAccess.validateCanComment(page, user, workspaceId).then(() => true, () => false));
    const [properties, views] = await Promise.all([
      this.listProperties(page.id),
      this.db
        .selectFrom('baseViews')
        .select(['id', 'name', 'type', 'position', 'config'])
        .where('pageId', '=', page.id)
        .orderBy(sql`position collate "C"`)
        .orderBy('id')
        .execute(),
    ]);
    return {
      id: page.id,
      slugId: page.slugId,
      title: page.title,
      icon: page.icon,
      spaceId: page.spaceId,
      properties: properties.map(publicProp),
      views,
      permissions: { canEdit, canComment },
    };
  }

  async rows(user: User, workspaceId: string, pageId: string) {
    const page = await this.findBasePage(workspaceId, pageId);
    await this.pageAccess.validateCanView(page, user);
    const items = await this.db
      .selectFrom('baseRows')
      .select([...ROW_FIELDS])
      .where('pageId', '=', page.id)
      .where('deletedAt', 'is', null)
      .orderBy(sql`position collate "C"`)
      .orderBy('id')
      .limit(MAX_ROWS)
      .execute();
    return { items };
  }

  async createProperty(user: User, workspaceId: string, dto: CreatePropertyDto) {
    const page = await this.editablePage(user, workspaceId, dto.pageId);
    const props = await this.listProperties(page.id);
    if (props.length >= MAX_PROPERTIES) throw new BadRequestException('Too many properties');
    const name = await this.uniqueName(props, dto.name);

    const idx = dto.afterPropertyId ? props.findIndex((p) => p.id === dto.afterPropertyId) : props.length - 1;
    const before = props[idx]?.position ?? null;
    const after = props[idx + 1]?.position ?? null;
    const id = shortId('p');
    let typeOptions = sanitizeTypeOptions(dto.type, dto.typeOptions);
    if (dto.type === 'status' && !((typeOptions as any)?.options?.length)) {
      const de = (user.locale ?? '').toLowerCase().startsWith('de');
      typeOptions = {
        options: [
          { id: shortId('o'), name: de ? 'Zu erledigen' : 'To do', color: 'gray', category: 'todo' },
          { id: shortId('o'), name: de ? 'In Arbeit' : 'In progress', color: 'blue', category: 'inProgress' },
          { id: shortId('o'), name: de ? 'Erledigt' : 'Done', color: 'green', category: 'complete' },
        ],
      };
    }
    if (dto.type === 'formula') {
      if (props.filter(isFormulaProp).length >= FORMULA_LIMITS.maxFormulas) {
        throw new BadRequestException(`A database can have at most ${FORMULA_LIMITS.maxFormulas} formulas`);
      }
      typeOptions = this.buildFormula(props, id, dto.typeOptions) as any;
    }
    await executeTx(this.db, async (trx) => {
      await trx
        .insertInto('baseProperties')
        .values({
          id,
          pageId: page.id,
          workspaceId,
          name,
          type: dto.type,
          position: generateJitteredKeyBetween(before, after),
          typeOptions: json(typeOptions),
        })
        .execute();
      if (dto.type === 'formula') await recomputeBase(trx, page.id, await this.listPropertiesIn(trx, page.id));
    });
    this.audit(LibredocAuditEvent.BASE_PROPERTY_CREATED, page, { property: name, type: dto.type });
    const created = (await this.listProperties(page.id)).find((p) => p.id === id);
    return created && publicProp(created);
  }

  async updateProperty(user: User, workspaceId: string, dto: UpdatePropertyDto) {
    const page = await this.editablePage(user, workspaceId, dto.pageId);
    const props = await this.listProperties(page.id);
    const prop = props.find((p) => p.id === dto.propertyId);
    if (!prop) throw new NotFoundException('Property not found');

    const name =
      dto.name !== undefined && dto.name.trim() !== prop.name
        ? await this.uniqueName(props.filter((p) => p.id !== prop.id), dto.name)
        : prop.name;
    const newType = dto.type ?? prop.type;
    if (prop.isPrimary && newType !== 'text') {
      throw new BadRequestException('The first column is always text');
    }
    if (newType !== prop.type && (isFixedType(newType) || isFixedType(prop.type))) {
      throw new BadRequestException('This property type cannot be changed');
    }
    if (prop.type === 'formula') {
      const stored = dto.typeOptions !== undefined ? this.buildFormula(props, prop.id, dto.typeOptions, prop.typeOptions) : prop.typeOptions;
      await executeTx(this.db, async (trx) => {
        await trx
          .updateTable('baseProperties')
          .set({ name, typeOptions: json(stored), updatedAt: new Date() })
          .where('pageId', '=', page.id)
          .where('id', '=', prop.id)
          .execute();
        await this.refreshFormulas(trx, page.id, prop.id, { renamed: name !== prop.name, forceRecompute: dto.typeOptions !== undefined });
      });
      this.audit(LibredocAuditEvent.BASE_PROPERTY_UPDATED, page, { property: name, type: 'formula', typeChanged: false });
      const updated = (await this.listProperties(page.id)).find((p) => p.id === prop.id);
      return updated && publicProp(updated);
    }

    const changesValues = newType !== prop.type || dto.typeOptions !== undefined;
    await executeTx(this.db, async (trx) => {
      const locked = await trx
        .selectFrom('baseProperties')
        .select(['type', 'typeOptions'])
        .where('pageId', '=', page.id)
        .where('id', '=', prop.id)
        .where('deletedAt', 'is', null)
        .forUpdate()
        .executeTakeFirst();
      if (!locked) throw new NotFoundException('Property not found');
      if (changesValues && locked.type !== prop.type) {
        throw new ConflictException('Someone else has just changed this property. Please try again.');
      }
      let typeOptions = sanitizeTypeOptions(
        newType,
        keepUnknownOptions(locked.typeOptions, dto.typeOptions ?? {}, dto.knownOptionIds),
      );
      if (changesValues) {
        const rows = await trx
          .selectFrom('baseRows')
          .select(['id', 'cells'])
          .where('pageId', '=', page.id)
          .where(sql`cells ? ${prop.id}` as any)
          .forUpdate()
          .execute();
        const old = rows.map((r) => (r.cells as any)?.[prop.id]);
        let values = old;
        if (newType !== prop.type) {
          const converted = convertCells(
            { type: prop.type, typeOptions: locked.typeOptions },
            { type: newType, typeOptions },
            old,
          );
          values = converted.values;
          typeOptions = converted.typeOptions;
        }
        for (let i = 0; i < rows.length; i++) {
          const clean = sanitizeCell(newType, typeOptions, values[i]);
          if (JSON.stringify(clean) === JSON.stringify(old[i])) continue;
          const cells = { ...(rows[i].cells as object) } as Record<string, unknown>;
          if (clean === undefined) delete cells[prop.id];
          else cells[prop.id] = clean;
          await trx
            .updateTable('baseRows')
            .set({ cells: json(cells), updatedAt: new Date(), lastUpdatedById: user.id })
            .where('id', '=', rows[i].id)
            .execute();
        }
      }
      await trx
        .updateTable('baseProperties')
        .set({ name, ...(changesValues ? { type: newType, typeOptions: json(typeOptions) } : {}), updatedAt: new Date() })
        .where('pageId', '=', page.id)
        .where('id', '=', prop.id)
        .execute();
      await this.refreshFormulas(trx, page.id, prop.id, { renamed: name !== prop.name, forceRecompute: changesValues });
    });
    this.audit(LibredocAuditEvent.BASE_PROPERTY_UPDATED, page, {
      property: name,
      type: newType,
      typeChanged: newType !== prop.type,
    });
    const updated = (await this.listProperties(page.id)).find((p) => p.id === prop.id);
    return updated && publicProp(updated);
  }

  async changeOptions(user: User, workspaceId: string, dto: ChangeOptionsDto) {
    const page = await this.editablePage(user, workspaceId, dto.pageId);
    const change = this.optionChange(dto);
    await executeTx(this.db, async (trx) => {
      const prop = await trx
        .selectFrom('baseProperties')
        .select(['id', 'name', 'type', 'typeOptions'])
        .where('pageId', '=', page.id)
        .where('id', '=', dto.propertyId)
        .where('deletedAt', 'is', null)
        .forUpdate()
        .executeTakeFirst();
      if (!prop) throw new NotFoundException('Property not found');
      if (!['select', 'status', 'multiSelect'].includes(prop.type)) throw new BadRequestException('This property has no options');
      const current = getOptions(prop.typeOptions);
      const result = applyOptionOp(current, change, { status: prop.type === 'status' });
      if (result.error) {
        if (result.notFound) throw new NotFoundException(result.error);
        throw new BadRequestException(result.error);
      }
      const typeOptions = sanitizeTypeOptions(prop.type as PropertyType, { ...(prop.typeOptions as object), options: result.options });
      await trx
        .updateTable('baseProperties')
        .set({ typeOptions: json(typeOptions), updatedAt: new Date() })
        .where('pageId', '=', page.id)
        .where('id', '=', prop.id)
        .execute();
      if (change.op === 'remove') {
        const rows = await trx
          .selectFrom('baseRows')
          .select(['id', 'cells'])
          .where('pageId', '=', page.id)
          .where(sql`cells ? ${prop.id}` as any)
          .forUpdate()
          .execute();
        for (const r of rows) {
          const old = (r.cells as any)?.[prop.id];
          const clean = sanitizeCell(prop.type as PropertyType, typeOptions, old);
          if (JSON.stringify(clean) === JSON.stringify(old)) continue;
          const cells = { ...(r.cells as object) } as Record<string, unknown>;
          if (clean === undefined) delete cells[prop.id];
          else cells[prop.id] = clean;
          await trx.updateTable('baseRows').set({ cells: json(cells), updatedAt: new Date(), lastUpdatedById: user.id }).where('id', '=', r.id).execute();
        }
      }
      if (change.op === 'remove' || change.op === 'rename') {
        await this.refreshFormulas(trx, page.id, prop.id, { renamed: false, forceRecompute: true });
      }
    });
    this.audit(LibredocAuditEvent.BASE_PROPERTY_UPDATED, page, { option: dto.op });
    const updated = (await this.listProperties(page.id)).find((p) => p.id === dto.propertyId);
    return updated && publicProp(updated);
  }

  private optionChange(dto: ChangeOptionsDto): OptionOp {
    switch (dto.op) {
      case 'add':
        return { op: 'add', name: dto.name ?? '', color: dto.color };
      case 'rename':
        return { op: 'rename', optionId: dto.optionId ?? '', name: dto.name ?? '' };
      case 'move':
        return { op: 'move', optionId: dto.optionId ?? '', direction: dto.direction === -1 ? -1 : 1 };
      default:
        return { op: 'remove', optionId: dto.optionId ?? '' };
    }
  }

  async deleteProperty(user: User, workspaceId: string, pageId: string, propertyId: string) {
    const page = await this.editablePage(user, workspaceId, pageId);
    const prop = (await this.listProperties(page.id)).find((p) => p.id === propertyId);
    if (!prop) throw new NotFoundException('Property not found');
    if (prop.isPrimary) throw new BadRequestException('The first column cannot be deleted');
    await executeTx(this.db, async (trx) => {
      await trx.deleteFrom('baseProperties').where('pageId', '=', page.id).where('id', '=', prop.id).execute();
      await trx
        .updateTable('baseRows')
        .set({ cells: sql`cells - ${prop.id}` })
        .where('pageId', '=', page.id)
        .where(sql`cells ? ${prop.id}` as any)
        .execute();
      await this.refreshFormulas(trx, page.id, prop.id, { renamed: false, forceRecompute: true });
    });
    this.audit(LibredocAuditEvent.BASE_PROPERTY_DELETED, page, { property: prop.name });
  }

  async moveProperty(user: User, workspaceId: string, dto: MovePropertyDto) {
    const page = await this.editablePage(user, workspaceId, dto.pageId);
    const all = await this.listProperties(page.id);
    const props = all.filter((p) => p.id !== dto.propertyId);
    const prop = all.find((p) => p.id === dto.propertyId);
    if (!prop) throw new NotFoundException('Property not found');
    const idx = dto.afterPropertyId ? props.findIndex((p) => p.id === dto.afterPropertyId) : -1;
    const safeIdx = Math.max(idx, prop.isPrimary ? -1 : props.findIndex((p) => p.isPrimary));
    const position = generateJitteredKeyBetween(
      props[safeIdx]?.position ?? null,
      props[safeIdx + 1]?.position ?? null,
    );
    await this.db
      .updateTable('baseProperties')
      .set({ position, updatedAt: new Date() })
      .where('pageId', '=', page.id)
      .where('id', '=', prop.id)
      .execute();
  }

  async createRow(user: User, workspaceId: string, dto: CreateRowDto) {
    const page = await this.editablePage(user, workspaceId, dto.pageId);
    const count = await this.db
      .selectFrom('baseRows')
      .select((eb) => eb.fn.countAll<string>().as('n'))
      .where('pageId', '=', page.id)
      .where('deletedAt', 'is', null)
      .executeTakeFirst();
    if (Number(count?.n ?? 0) >= MAX_ROWS) throw new BadRequestException('Too many rows');

    const props = await this.listProperties(page.id);
    const prelim = this.cleanCells(props, {}, dto.cells ?? {});
    await this.dropUnknownPeople(workspaceId, props, dto.cells ?? {}, prelim, {});
    const created = new Date();
    const cells = applyFormulasToRow(props, prelim, { createdAt: created, updatedAt: created }, created);
    this.checkRowSize(cells);
    const position = await this.positionFor(page.id, dto);
    return this.db
      .insertInto('baseRows')
      .values({
        pageId: page.id,
        workspaceId,
        position,
        cells: json(cells),
        creatorId: user.id,
        lastUpdatedById: user.id,
      })
      .returning([...ROW_FIELDS])
      .executeTakeFirst();
  }

  async updateRow(user: User, workspaceId: string, dto: UpdateRowDto) {
    const page = await this.editablePage(user, workspaceId, dto.pageId);
    const props = await this.listProperties(page.id);
    return executeTx(this.db, async (trx) => {
      const row = await trx
        .selectFrom('baseRows')
        .select(['id', 'cells', 'createdAt'])
        .where('id', '=', dto.rowId)
        .where('pageId', '=', page.id)
        .where('deletedAt', 'is', null)
        .forUpdate()
        .executeTakeFirst();
      if (!row) throw new NotFoundException('Row not found');
      const prelim = this.cleanCells(props, (row.cells as any) ?? {}, dto.cells);
      await this.dropUnknownPeople(workspaceId, props, dto.cells, prelim, (row.cells as any) ?? {});
      const now = new Date();
      const cells = applyFormulasToRow(props, prelim, { createdAt: row.createdAt, updatedAt: now }, now);
      this.checkRowSize(cells);
      return trx
        .updateTable('baseRows')
        .set({ cells: json(cells), updatedAt: now, lastUpdatedById: user.id })
        .where('id', '=', row.id)
        .returning([...ROW_FIELDS])
        .executeTakeFirst();
    });
  }

  async deleteRows(user: User, workspaceId: string, pageId: string, rowIds: string[]) {
    const page = await this.editablePage(user, workspaceId, pageId);
    if (!rowIds.length) return { deleted: 0 };
    const { deleted, filePaths } = await this.cardFiles.deleteRows(page.id, rowIds);
    if (deleted > 0) {
      this.audit(LibredocAuditEvent.BASE_ROWS_DELETED, page, { rows: deleted });
      void this.cardFiles.removeFromStorage(filePaths);
    }
    return { deleted };
  }

  async moveRow(user: User, workspaceId: string, dto: MoveRowDto) {
    const page = await this.editablePage(user, workspaceId, dto.pageId);
    const position = await this.positionFor(page.id, dto, dto.rowId);
    const res = await this.db
      .updateTable('baseRows')
      .set({ position })
      .where('id', '=', dto.rowId)
      .where('pageId', '=', page.id)
      .where('deletedAt', 'is', null)
      .executeTakeFirst();
    if (Number(res.numUpdatedRows ?? 0) === 0) throw new NotFoundException('Row not found');
    return { position };
  }

  async createView(user: User, workspaceId: string, dto: CreateViewDto) {
    const page = await this.editablePage(user, workspaceId, dto.pageId);
    const last = await this.db
      .selectFrom('baseViews')
      .select(['position'])
      .where('pageId', '=', page.id)
      .orderBy(sql`position collate "C"`, 'desc')
      .execute();
    if (last.length >= MAX_VIEWS) throw new BadRequestException('Too many views');
    const name = cleanText(dto.name, 200).trim();
    if (!name) throw new BadRequestException('The name is empty');
    const view = await this.db
      .insertInto('baseViews')
      .values({
        pageId: page.id,
        workspaceId,
        name,
        type: dto.type,
        position: generateJitteredKeyBetween(last[0]?.position ?? null, null),
        config: json(sanitizeViewConfig(dto.config)),
        creatorId: user.id,
      })
      .returning(['id', 'name', 'type', 'position', 'config'])
      .executeTakeFirst();
    this.audit(LibredocAuditEvent.BASE_VIEW_CREATED, page, { view: name, type: dto.type });
    return view;
  }

  async updateView(user: User, workspaceId: string, dto: UpdateViewDto) {
    const page = await this.editablePage(user, workspaceId, dto.pageId);
    const name = dto.name !== undefined ? cleanText(dto.name, 200).trim() : undefined;
    if (name === '') throw new BadRequestException('The name is empty');
    const view = await this.db
      .updateTable('baseViews')
      .set({
        ...(name !== undefined ? { name } : {}),
        ...(dto.config !== undefined ? { config: json(sanitizeViewConfig(dto.config)) } : {}),
        updatedAt: new Date(),
      })
      .where('id', '=', dto.viewId)
      .where('pageId', '=', page.id)
      .returning(['id', 'name', 'type', 'position', 'config'])
      .executeTakeFirst();
    if (!view) throw new NotFoundException('View not found');
    if (name !== undefined) this.audit(LibredocAuditEvent.BASE_VIEW_UPDATED, page, { view: name });
    return view;
  }

  async deleteView(user: User, workspaceId: string, pageId: string, viewId: string) {
    const page = await this.editablePage(user, workspaceId, pageId);
    const views = await this.db.selectFrom('baseViews').select(['id', 'name']).where('pageId', '=', page.id).execute();
    const view = views.find((v) => v.id === viewId);
    if (!view) throw new NotFoundException('View not found');
    if (views.length <= 1) throw new BadRequestException('A database needs at least one view');
    await this.db.deleteFrom('baseViews').where('id', '=', viewId).where('pageId', '=', page.id).execute();
    this.audit(LibredocAuditEvent.BASE_VIEW_DELETED, page, { view: view.name });
  }

  private buildFormula(props: PropertyRow[], selfId: string, input: unknown, previous?: unknown): StoredFormula {
    const raw = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;
    const resultFormat = 'resultFormat' in raw ? sanitizeTypeOptions('number', raw.resultFormat) : isStoredFormula(previous) ? previous.resultFormat ?? null : null;
    let stored: StoredFormula;
    if (typeof raw.source === 'string') {
      if (!raw.source.trim()) throw new BadRequestException('The formula is empty');
      try {
        stored = compileFormula(raw.source, props, selfId);
      } catch (e) {
        if (e instanceof FormulaError) {
          throw new BadRequestException(e.pos !== undefined ? `${e.message} (at character ${e.pos + 1})` : e.message);
        }
        throw e;
      }
    } else if (isStoredFormula(previous)) {
      stored = previous;
    } else {
      throw new BadRequestException('A formula needs a formula text');
    }
    const { resultFormat: _old, ...rest } = stored;
    return (resultFormat ? { ...rest, resultFormat } : rest) as StoredFormula;
  }

  private async refreshFormulas(
    trx: KyselyTransaction,
    pageId: string,
    changedId: string,
    opts: { renamed: boolean; forceRecompute: boolean },
  ) {
    const props = await this.listPropertiesIn(trx, pageId);
    const formulas = props.filter(isFormulaProp);
    if (!formulas.length) return;
    const deps = new Map(formulas.map((f) => [f.id, (f.typeOptions as StoredFormula).dependencies]));
    const affected = new Set<string>();
    let grew = true;
    while (grew) {
      grew = false;
      for (const [id, d] of deps) {
        if (!affected.has(id) && d.some((x) => x === changedId || affected.has(x))) {
          affected.add(id);
          grew = true;
        }
      }
    }
    if (affected.size === 0) return;
    if (opts.renamed) {
      const names = new Map(props.map((p) => [p.id, p.name]));
      for (const f of formulas) {
        const s = f.typeOptions as StoredFormula;
        if (!s.dependencies.includes(changedId)) continue;
        const source = printFormula(s.ast, names);
        if (source === s.source) continue;
        const typeOptions = { ...s, source };
        await trx.updateTable('baseProperties').set({ typeOptions: json(typeOptions) }).where('pageId', '=', pageId).where('id', '=', f.id).execute();
        f.typeOptions = typeOptions;
      }
    }
    if (opts.forceRecompute) await recomputeBase(trx, pageId, props);
  }

  async people(user: User, workspaceId: string, pageId: string, ids: string[]) {
    const page = await this.findBasePage(workspaceId, pageId);
    await this.pageAccess.validateCanView(page, user);
    const unique = [...new Set(ids.map((i) => i.toLowerCase()))].slice(0, 200);
    if (!unique.length) return { items: [] };
    const found = await this.db
      .selectFrom('users')
      .select(['id', 'name', 'avatarUrl', 'deletedAt', 'deactivatedAt'])
      .where('id', 'in', unique)
      .where('workspaceId', '=', workspaceId)
      .execute();
    const byId = new Map(found.map((u) => [u.id, u]));
    return {
      items: unique.map((id) => {
        const u = byId.get(id);
        if (!u || u.deletedAt) return { id, name: null, avatarUrl: null, deleted: true, deactivated: false };
        return { id, name: u.name, avatarUrl: u.avatarUrl, deleted: false, deactivated: !!u.deactivatedAt };
      }),
    };
  }

  private async dropUnknownPeople(
    workspaceId: string,
    props: PropertyRow[],
    patch: Record<string, unknown>,
    cells: Record<string, unknown>,
    stored: Record<string, unknown>,
  ) {
    const personProps = props.filter((p) => p.type === 'person' && p.id in patch && Array.isArray(cells[p.id]));
    if (!personProps.length) return;
    const ids = [...new Set(personProps.flatMap((p) => cells[p.id] as string[]))];
    const found = await this.db
      .selectFrom('users')
      .select('id')
      .where('id', 'in', ids)
      .where('workspaceId', '=', workspaceId)
      .where('deletedAt', 'is', null)
      .where('deactivatedAt', 'is', null)
      .execute();
    const valid = new Set(found.map((u) => u.id));
    for (const p of personProps) {
      const before = Array.isArray(stored[p.id]) ? (stored[p.id] as string[]) : [];
      const kept = (cells[p.id] as string[]).filter((id) => valid.has(id) || before.includes(id));
      if (kept.length) cells[p.id] = kept;
      else delete cells[p.id];
    }
  }

  async findBasePage(workspaceId: string, pageId: string): Promise<Page> {
    const page = await this.pageRepo.findById(pageId);
    if (!page || page.deletedAt || page.workspaceId !== workspaceId || !page.isBase) {
      throw new NotFoundException('Database not found');
    }
    return page;
  }

  private async editablePage(user: User, workspaceId: string, pageId: string) {
    const page = await this.findBasePage(workspaceId, pageId);
    await this.pageAccess.validateCanEdit(page, user);
    return page;
  }

  async listProperties(pageId: string): Promise<PropertyRow[]> {
    return this.listPropertiesIn(this.db, pageId);
  }

  async listPropertiesIn(db: KyselyDB | KyselyTransaction, pageId: string): Promise<PropertyRow[]> {
    const rows = await db
      .selectFrom('baseProperties')
      .select(['id', 'name', 'type', 'position', 'typeOptions', 'isPrimary'])
      .where('pageId', '=', pageId)
      .where('deletedAt', 'is', null)
      .orderBy('isPrimary', 'desc')
      .orderBy(sql`position collate "C"`)
      .orderBy('id')
      .execute();
    return rows as PropertyRow[];
  }

  private async uniqueName(props: PropertyRow[], wanted: string) {
    const base = cleanText(wanted, 200).trim() || 'Property';
    const taken = new Set(props.map((p) => p.name.trim().toLowerCase()));
    if (!taken.has(base.toLowerCase())) return base;
    for (let i = 2; i < 1000; i++) {
      const candidate = `${base} ${i}`;
      if (!taken.has(candidate.toLowerCase())) return candidate;
    }
    return `${base} ${shortId()}`;
  }

  private cleanCells(props: PropertyRow[], current: Record<string, unknown>, patch: Record<string, unknown>) {
    const byId = new Map(props.map((p) => [p.id, p]));
    const cells: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(current)) if (byId.has(k)) cells[k] = v;
    for (const [k, v] of Object.entries(patch)) {
      const prop = byId.get(k);
      if (!prop) continue;
      const clean = sanitizeCell(prop.type, prop.typeOptions, v);
      if (clean === undefined) delete cells[k];
      else cells[k] = clean;
    }
    return cells;
  }

  private async positionFor(
    pageId: string,
    opts: { afterRowId?: string | null; beforeRowId?: string | null; atStart?: boolean },
    excludeId?: string,
  ): Promise<string> {
    const rows = (
      await this.db
        .selectFrom('baseRows')
        .select(['id', 'position'])
        .where('pageId', '=', pageId)
        .where('deletedAt', 'is', null)
        .orderBy(sql`position collate "C"`)
        .orderBy('id')
        .execute()
    ).filter((r) => r.id !== excludeId);

    let idx: number;
    if (opts.afterRowId) {
      idx = rows.findIndex((r) => r.id === opts.afterRowId);
      if (idx < 0) idx = rows.length - 1;
    } else if (opts.beforeRowId) {
      idx = rows.findIndex((r) => r.id === opts.beforeRowId) - 1;
      if (idx < -1) idx = rows.length - 1;
    } else {
      idx = opts.atStart ? -1 : rows.length - 1;
    }
    const a = rows[idx]?.position ?? null;
    const b = rows[idx + 1]?.position ?? null;
    try {
      return generateJitteredKeyBetween(a, b);
    } catch {
      return generateJitteredKeyBetween(rows[rows.length - 1]?.position ?? null, null);
    }
  }
}

export { MAX_ROW_BYTES };
