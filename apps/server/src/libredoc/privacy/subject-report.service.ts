// LibreDoc (AGPL-3.0).
import {
  ForbiddenException,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectKysely } from 'nestjs-kysely';
import { sql } from 'kysely';
import { KyselyDB } from '@docmost/db/types/kysely.types';
import { User, Workspace } from '@docmost/db/types/entity.types';
import { UserRepo } from '@docmost/db/repos/user/user.repo';
import { AUDIT_SERVICE, IAuditService } from '../../integrations/audit/audit.service';
import { AuditResource } from '../../common/events/audit-events';
import { canActOnUser, hasPermission, roleKeysOf } from '../roles/role-store';
import { LibredocAuditEvent, asAuditEvent } from '../audit/libredoc-audit-events';
import {
  REPORT_NOTES,
  REPORT_RATE_LIMIT,
  REPORT_RATE_WINDOW_MS,
  REPORT_SECTION_LIMIT,
  WindowLimiter,
  shapeAccount,
  shapeApiKey,
  shapeAuditEntry,
  shapeContentRef,
  shapeIdentity,
  shapeSession,
  toSection,
} from './subject-report.util';

const FETCH = REPORT_SECTION_LIMIT + 1;

@Injectable()
export class SubjectReportService {
  private readonly limiter = new WindowLimiter(REPORT_RATE_LIMIT, REPORT_RATE_WINDOW_MS);

  constructor(
    @InjectKysely() private readonly db: KyselyDB,
    private readonly userRepo: UserRepo,
    @Inject(AUDIT_SERVICE) private readonly auditService: IAuditService,
  ) {}

  async create(actor: User, workspace: Workspace, userId: string) {
    if (!hasPermission(actor, 'members')) throw new ForbiddenException();
    const target = await this.userRepo.findById(userId, workspace.id);
    if (!target || target.deletedAt || target.workspaceId !== workspace.id) {
      throw new NotFoundException('User not found');
    }
    if (!canActOnUser(actor, target)) {
      throw new ForbiddenException(
        'You cannot create a report for a user with a role equal to or above your own',
      );
    }
    if (!this.limiter.take(actor.id)) {
      throw new HttpException('Too many reports, try again in a minute', HttpStatus.TOO_MANY_REQUESTS);
    }

    const data = await this.collect(target, workspace.id);

    this.auditService.log({
      event: asAuditEvent(LibredocAuditEvent.PRIVACY_REPORT_CREATED),
      resourceType: AuditResource.USER,
      resourceId: target.id,
      metadata: { requestedBy: actor.id },
    });

    return {
      report: 'subject-access',
      generatedAt: new Date().toISOString(),
      generatedBy: actor.id,
      sectionLimit: REPORT_SECTION_LIMIT,
      ...data,
      notes: REPORT_NOTES,
    };
  }

  private async collect(target: User, workspaceId: string) {
    const db: any = this.db;
    const uid = target.id;

    const mfa = await db
      .selectFrom('userMfa')
      .select('isEnabled')
      .where('userId', '=', uid)
      .where('workspaceId', '=', workspaceId)
      .executeTakeFirst();

    const identities = await db
      .selectFrom('authAccounts as a')
      .leftJoin('authProviders as p', 'p.id', 'a.authProviderId')
      .select(['p.name as providerName', 'p.type as providerType', 'a.providerUserId', 'a.createdAt'])
      .where('a.userId', '=', uid)
      .where('a.workspaceId', '=', workspaceId)
      .where('a.deletedAt', 'is', null)
      .limit(FETCH)
      .execute();

    const groups = await db
      .selectFrom('groupUsers as gu')
      .innerJoin('groups as g', 'g.id', 'gu.groupId')
      .select(['g.id', 'g.name'])
      .where('gu.userId', '=', uid)
      .where('g.workspaceId', '=', workspaceId)
      .where('g.deletedAt', 'is', null)
      .limit(FETCH)
      .execute();

    const spaces = await db
      .selectFrom('spaceMembers as sm')
      .innerJoin('spaces as s', 's.id', 'sm.spaceId')
      .select(['s.id', 's.name', 'sm.role'])
      .where('sm.userId', '=', uid)
      .where('sm.deletedAt', 'is', null)
      .where('s.workspaceId', '=', workspaceId)
      .where('s.deletedAt', 'is', null)
      .limit(FETCH)
      .execute();

    const sessions = await db
      .selectFrom('userSessions')
      .select(['id', 'deviceName', 'userAgent', 'ipAddress', 'geoLocation', 'createdAt', 'lastActiveAt', 'expiresAt', 'revokedAt'])
      .where('userId', '=', uid)
      .where('workspaceId', '=', workspaceId)
      .orderBy('lastActiveAt', 'desc')
      .limit(FETCH)
      .execute();

    const apiKeys = await db
      .selectFrom('apiKeys')
      .select(['id', 'name', 'scopes', 'createdAt', 'lastUsedAt', 'expiresAt', 'deletedAt'])
      .where('creatorId', '=', uid)
      .where('workspaceId', '=', workspaceId)
      .orderBy('createdAt', 'desc')
      .limit(FETCH)
      .execute();

    const pages = await db
      .selectFrom('pages')
      .select(['id', 'slugId', 'spaceId', 'createdAt', 'updatedAt', 'deletedAt'])
      .where('creatorId', '=', uid)
      .where('workspaceId', '=', workspaceId)
      .orderBy('createdAt', 'desc')
      .limit(FETCH)
      .execute();

    const comments = await db
      .selectFrom('comments')
      .select(['id', 'pageId', 'spaceId', 'createdAt', 'updatedAt', 'deletedAt'])
      .where('creatorId', '=', uid)
      .where('workspaceId', '=', workspaceId)
      .orderBy('createdAt', 'desc')
      .limit(FETCH)
      .execute();

    const attachments = await db
      .selectFrom('attachments')
      .select(['id', 'pageId', 'spaceId', 'fileExt', 'fileSize', 'createdAt', 'updatedAt', 'deletedAt'])
      .where('creatorId', '=', uid)
      .where('workspaceId', '=', workspaceId)
      .orderBy('createdAt', 'desc')
      .limit(FETCH)
      .execute();

    const shares = await db
      .selectFrom('shares')
      .select(['id', 'spaceId', 'createdAt', 'updatedAt', 'deletedAt'])
      .where('creatorId', '=', uid)
      .where('workspaceId', '=', workspaceId)
      .orderBy('createdAt', 'desc')
      .limit(FETCH)
      .execute();

    const pagePermissions = await db
      .selectFrom('pagePermissions as pp')
      .innerJoin('pageAccess as pa', 'pa.id', 'pp.pageAccessId')
      .select(['pa.pageId', 'pp.role', 'pp.createdAt'])
      .where('pp.userId', '=', uid)
      .where('pa.workspaceId', '=', workspaceId)
      .limit(FETCH)
      .execute();

    const audit = await db
      .selectFrom('audit')
      .select(['id', 'event', 'createdAt', 'actorId', 'resourceType', 'resourceId', 'spaceId', 'ipAddress', 'userAgent'])
      .where('workspaceId', '=', workspaceId)
      .where((eb: any) =>
        eb.or([eb('actorId', '=', uid), eb.and([eb('resourceType', '=', 'user'), eb('resourceId', '=', uid)])]),
      )
      .orderBy('id', 'desc')
      .limit(FETCH)
      .execute();

    const count = async (table: string, column: string) => {
      const row = await db
        .selectFrom(table)
        .select(sql<string>`count(*)`.as('n'))
        .where(column, '=', uid)
        .where('workspaceId', '=', workspaceId)
        .executeTakeFirst();
      return Number(row?.n ?? 0);
    };
    const [favorites, watchers, baseRows, notifications, aiChats, cardComments, checklists, pageVersions] = await Promise.all([
      count('favorites', 'userId'),
      count('watchers', 'userId'),
      count('baseRows', 'creatorId'),
      count('notifications', 'userId'),
      count('aiChats', 'creatorId'),
      count('libredocBaseRowComments', 'creatorId'),
      count('libredocBaseRowChecklists', 'creatorId'),
      count('pageHistory', 'lastUpdatedById'),
    ]);

    return {
      subject: { id: uid },
      account: shapeAccount(target as any, {
        roles: roleKeysOf(target as any),
        mfaEnabled: !!mfa?.isEnabled,
      }),
      identities: toSection(identities.map(shapeIdentity)),
      groups: toSection(groups.map((g: any) => ({ id: g.id, name: g.name }))),
      spaces: toSection(spaces.map((s: any) => ({ id: s.id, name: s.name ?? null, role: s.role }))),
      pagePermissions: toSection(pagePermissions.map((p: any) => ({ pageId: p.pageId, role: p.role, since: p.createdAt }))),
      sessions: toSection(sessions.map(shapeSession)),
      apiKeys: toSection(apiKeys.map(shapeApiKey)),
      counts: { favorites, watchedItems: watchers, baseRows, notifications, aiChats, cardComments, checklists, pageVersions },
      content: {
        pages: toSection(pages.map(shapeContentRef)),
        comments: toSection(comments.map(shapeContentRef)),
        attachments: toSection(attachments.map(shapeContentRef)),
        shares: toSection(shares.map(shapeContentRef)),
      },
      audit: toSection(audit.map((r: any) => shapeAuditEntry(r, uid))),
    };
  }
}
