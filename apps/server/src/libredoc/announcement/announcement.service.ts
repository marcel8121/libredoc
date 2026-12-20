// LibreDoc (AGPL-3.0). Derived from LT4-Docs (https://github.com/Lolotron4/LT4-Docs_a_Docmost-Fork, AGPL-3.0).
import {
  BadRequestException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectKysely } from 'nestjs-kysely';
import { sql } from 'kysely';
import { KyselyDB } from '@docmost/db/types/kysely.types';
import { User, Workspace } from '@docmost/db/types/entity.types';
import { hasPermission } from '../roles/role-store';
import { AuditEvent, AuditResource } from '../../common/events/audit-events';
import {
  AUDIT_SERVICE,
  IAuditService,
} from '../../integrations/audit/audit.service';
import { CreateAnnouncementDto, UpdateAnnouncementDto } from './announcement.dto';

const PUBLIC_FIELDS = [
  'id',
  'title',
  'textContent',
  'color',
  'audience',
  'isDismissible',
  'startsAt',
  'endsAt',
  'updatedAt',
] as const;

export function announcementText(text?: string | null): string {
  return (text ?? '')
    .replace(/\r\n?/g, '\n')
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0009\u000B-\u001F\u007F\u202A-\u202E\u2066-\u2069]/g, '')
    .trim();
}

export function announcementTitle(title?: string | null): string {
  return announcementText(title).replace(/\n+/g, ' ').trim();
}

@Injectable()
export class AnnouncementService {
  constructor(
    @InjectKysely() private readonly db: KyselyDB,
    @Inject(AUDIT_SERVICE) private readonly auditService: IAuditService,
  ) {}

  private assertAdmin(user: User) {
    if (!hasPermission(user, 'settings')) throw new ForbiddenException();
  }

  private checkDates(startsAt?: string | Date | null, endsAt?: string | Date | null) {
    if (startsAt && endsAt && new Date(endsAt) <= new Date(startsAt)) {
      throw new BadRequestException('The end must be after the start');
    }
  }

  private audit(event: any, id: string, after?: Record<string, unknown>) {
    this.auditService.log({
      event,
      resourceType: AuditResource.ANNOUNCEMENT,
      resourceId: id,
      changes: after ? { after } : undefined,
    });
  }

  async current(workspaceId: string | null, loggedIn: boolean) {
    if (!workspaceId) return [];
    let q = this.db
      .selectFrom('announcements')
      .select(PUBLIC_FIELDS as any)
      .where('workspaceId', '=', workspaceId)
      .where('archivedAt', 'is', null)
      .where('startsAt', '<=', sql<Date>`now()`)
      .where((eb) => eb.or([eb('endsAt', 'is', null), eb('endsAt', '>', sql<Date>`now()`)]));
    if (!loggedIn) q = q.where('audience', '=', 'everyone');
    return q.orderBy('startsAt', 'desc').orderBy('id', 'desc').limit(5).execute();
  }

  async list(user: User, workspace: Workspace, archived = false) {
    this.assertAdmin(user);
    return this.db
      .selectFrom('announcements')
      .selectAll()
      .select(
        sql<string>`(select name from users where users.id = announcements.creator_id)`.as('creatorName'),
      )
      .where('workspaceId', '=', workspace.id)
      .where('archivedAt', archived ? 'is not' : 'is', null)
      .orderBy('createdAt', 'desc')
      .limit(200)
      .execute();
  }

  private async find(workspaceId: string, id: string) {
    const row = await this.db
      .selectFrom('announcements')
      .selectAll()
      .where('id', '=', id)
      .where('workspaceId', '=', workspaceId)
      .executeTakeFirst();
    if (!row) throw new NotFoundException('Announcement not found');
    return row;
  }

  async create(user: User, workspace: Workspace, dto: CreateAnnouncementDto) {
    this.assertAdmin(user);
    this.checkDates(dto.startsAt, dto.endsAt);
    const title = announcementTitle(dto.title);
    if (!title) throw new BadRequestException('The title is empty');
    const text = announcementText(dto.text);
    const row = await this.db
      .insertInto('announcements')
      .values({
        workspaceId: workspace.id,
        type: 'banner',
        color: dto.color ?? 'blue',
        title,
        content: { text } as any,
        textContent: text,
        audience: dto.audience ?? 'members',
        isDismissible: dto.isDismissible ?? true,
        ...(dto.startsAt ? { startsAt: new Date(dto.startsAt) } : {}),
        endsAt: dto.endsAt ? new Date(dto.endsAt) : null,
        creatorId: user.id,
        lastUpdatedById: user.id,
      })
      .returningAll()
      .executeTakeFirst();
    this.audit(AuditEvent.ANNOUNCEMENT_CREATED, row.id, {
      title,
      audience: row.audience,
      color: row.color,
    });
    return row;
  }

  async update(user: User, workspace: Workspace, dto: UpdateAnnouncementDto) {
    this.assertAdmin(user);
    const existing = await this.find(workspace.id, dto.announcementId);
    const startsAt = dto.startsAt !== undefined ? new Date(dto.startsAt) : existing.startsAt;
    const endsAt = dto.endsAt === undefined ? existing.endsAt : dto.endsAt ? new Date(dto.endsAt) : null;
    this.checkDates(startsAt as any, endsAt as any);
    const values: Record<string, unknown> = {
      updatedAt: new Date(),
      lastUpdatedById: user.id,
      startsAt,
      endsAt,
    };
    if (dto.title !== undefined) {
      const title = announcementTitle(dto.title);
      if (!title) throw new BadRequestException('The title is empty');
      values.title = title;
    }
    if (dto.text !== undefined) {
      const text = announcementText(dto.text);
      values.content = { text };
      values.textContent = text;
    }
    if (dto.color !== undefined) values.color = dto.color;
    if (dto.audience !== undefined) values.audience = dto.audience;
    if (dto.isDismissible !== undefined) values.isDismissible = dto.isDismissible;
    const row = await this.db
      .updateTable('announcements')
      .set(values as any)
      .where('id', '=', existing.id)
      .where('workspaceId', '=', workspace.id)
      .returningAll()
      .executeTakeFirst();
    this.audit(AuditEvent.ANNOUNCEMENT_UPDATED, existing.id, {
      title: row.title,
      audience: row.audience,
      color: row.color,
    });
    return row;
  }

  async archive(user: User, workspace: Workspace, id: string, archived: boolean) {
    this.assertAdmin(user);
    const existing = await this.find(workspace.id, id);
    const row = await this.db
      .updateTable('announcements')
      .set({ archivedAt: archived ? new Date() : null, updatedAt: new Date(), lastUpdatedById: user.id })
      .where('id', '=', existing.id)
      .where('workspaceId', '=', workspace.id)
      .returningAll()
      .executeTakeFirst();
    this.audit(archived ? AuditEvent.ANNOUNCEMENT_ARCHIVED : AuditEvent.ANNOUNCEMENT_UNARCHIVED, existing.id, {
      title: existing.title,
    });
    return row;
  }

  async remove(user: User, workspace: Workspace, id: string) {
    this.assertAdmin(user);
    const existing = await this.find(workspace.id, id);
    await this.db
      .deleteFrom('announcements')
      .where('id', '=', existing.id)
      .where('workspaceId', '=', workspace.id)
      .execute();
    this.audit(AuditEvent.ANNOUNCEMENT_DELETED, existing.id, { title: existing.title });
  }
}
