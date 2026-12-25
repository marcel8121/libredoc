// LibreDoc (AGPL-3.0). Derived from LT4-Docs (https://github.com/Lolotron4/LT4-Docs_a_Docmost-Fork, AGPL-3.0).
import {
  BadRequestException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { CACHE_MANAGER } from '@nestjs/cache-manager';
import { Cache } from 'cache-manager';
import { InjectKysely } from 'nestjs-kysely';
import { sql } from 'kysely';
import { KyselyDB, KyselyTransaction } from '@docmost/db/types/kysely.types';
import { executeTx } from '@docmost/db/utils';
import { Page, User } from '@docmost/db/types/entity.types';
import { PageRepo } from '@docmost/db/repos/page/page.repo';
import { PagePermissionRepo } from '@docmost/db/repos/page/page-permission.repo';
import { PaginationOptions } from '@docmost/db/pagination/pagination-options';
import SpaceAbilityFactory from '../../core/casl/abilities/space-ability.factory';
import {
  SpaceCaslAction,
  SpaceCaslSubject,
} from '../../core/casl/interfaces/space-ability.type';
import {
  PageAccessLevel,
  PagePermissionRole,
} from '../../common/helpers/types/permission';
import { CollabAccessService } from '../../collaboration/services/collab-access.service';
import { CacheKey } from '../../common/helpers/cache-keys';
import { WS_SPACE_RESTRICTION_CACHE_PREFIX } from '../../ws/ws.utils';
import {
  AUDIT_SERVICE,
  IAuditService,
} from '../../integrations/audit/audit.service';
import { AuditEvent, AuditResource } from '../../common/events/audit-events';
import {
  AddPagePermissionsDto,
  PagePermissionTargetDto,
  UpdatePagePermissionRoleDto,
} from './page-permission.dto';

export interface PagePermissionInfo {
  pageId: string;
  isRestricted: boolean;
  inheritedFrom: { id: string; slugId: string; title: string | null } | null;
  canManage: boolean;
}

@Injectable()
export class PagePermissionService {
  constructor(
    @InjectKysely() private readonly db: KyselyDB,
    private readonly pageRepo: PageRepo,
    private readonly pagePermissionRepo: PagePermissionRepo,
    private readonly spaceAbility: SpaceAbilityFactory,
    @Inject(CACHE_MANAGER) private readonly cacheManager: Cache,
    @Inject(AUDIT_SERVICE) private readonly auditService: IAuditService,
    private readonly collabAccess: CollabAccessService,
  ) {}

  private audit(
    event: string,
    page: Page,
    changes?: { before?: Record<string, any>; after?: Record<string, any> },
  ) {
    this.auditService.log({
      event: event as any,
      resourceType: AuditResource.PAGE,
      resourceId: page.id,
      spaceId: page.spaceId,
      changes,
      metadata: { pageTitle: page.title },
    });
  }

  async getInfo(
    pageId: string,
    user: User,
    workspaceId: string,
  ): Promise<PagePermissionInfo> {
    const page = await this.loadPage(pageId, workspaceId);
    await this.assertCanView(page, user);

    const nearest = await this.pagePermissionRepo.findRestrictedAncestor(
      page.id,
    );
    const isRestricted = nearest?.depth === 0;

    let inheritedFrom: PagePermissionInfo['inheritedFrom'] = null;
    const inheritedAccess = isRestricted
      ? await this.findRestrictedAncestorAbove(page)
      : nearest;
    if (inheritedAccess) {
      const ancestor = await this.pageRepo.findById(inheritedAccess.pageId);
      if (ancestor) {
        inheritedFrom = {
          id: ancestor.id,
          slugId: ancestor.slugId,
          title: ancestor.title,
        };
      }
    }

    return {
      pageId: page.id,
      isRestricted,
      inheritedFrom,
      canManage: await this.canManage(page, user),
    };
  }

  async listMembers(
    pageId: string,
    pagination: PaginationOptions,
    user: User,
    workspaceId: string,
  ) {
    const page = await this.loadPage(pageId, workspaceId);
    await this.assertCanView(page, user);

    const access = await this.pagePermissionRepo.findPageAccessByPageId(
      page.id,
    );
    if (!access) {
      return {
        items: [],
        meta: {
          limit: pagination.limit,
          hasNextPage: false,
          hasPrevPage: false,
          nextCursor: null,
          prevCursor: null,
        },
      };
    }
    return this.pagePermissionRepo.getPagePermissionsPaginated(
      access.id,
      pagination,
    );
  }

  async restrict(pageId: string, user: User, workspaceId: string) {
    const page = await this.loadPage(pageId, workspaceId);
    await this.assertCanManage(page, user);

    let changed = false;
    await executeTx(this.db, async (trx) => {
      const existing = await this.pagePermissionRepo.findPageAccessByPageId(
        page.id,
        trx,
      );
      if (existing) return;

      await this.pagePermissionRepo.copyInheritedRestriction([page.id], trx);

      let access = await this.pagePermissionRepo.findPageAccessByPageId(
        page.id,
        trx,
      );
      if (!access) {
        access = await this.pagePermissionRepo.insertPageAccess(
          {
            pageId: page.id,
            workspaceId: page.workspaceId,
            spaceId: page.spaceId,
            accessLevel: PageAccessLevel.RESTRICTED,
            creatorId: user.id,
          },
          trx,
        );
      }

      await this.ensureUserIsWriter(access.id, user.id, trx);
      changed = true;
    });

    if (changed) this.audit(AuditEvent.PAGE_RESTRICTED, page);
    await this.invalidate(page, [user.id]);
    return this.getInfo(page.id, user, workspaceId);
  }

  async unrestrict(pageId: string, user: User, workspaceId: string) {
    const page = await this.loadPage(pageId, workspaceId);
    await this.assertCanManage(page, user);

    await this.pagePermissionRepo.deletePageAccess(page.id);
    this.audit(AuditEvent.PAGE_RESTRICTION_REMOVED, page);
    await this.invalidate(page);
    return this.getInfo(page.id, user, workspaceId);
  }

  async addMembers(dto: AddPagePermissionsDto, user: User, workspaceId: string) {
    const userIds = [...new Set(dto.userIds ?? [])];
    const groupIds = [...new Set(dto.groupIds ?? [])];
    if (userIds.length === 0 && groupIds.length === 0) {
      throw new BadRequestException('Select at least one user or group');
    }

    const page = await this.loadPage(dto.pageId, workspaceId);
    await this.assertCanManage(page, user);
    const access = await this.requireAccess(page);
    const names = await this.assertBelongToWorkspace(
      userIds,
      groupIds,
      workspaceId,
    );

    await executeTx(this.db, async (trx) => {
      for (const userId of userIds) {
        const existing = await this.pagePermissionRepo.findPagePermissionByUserId(
          access.id,
          userId,
          trx,
        );
        if (existing) {
          if (existing.role === PagePermissionRole.WRITER && dto.role !== PagePermissionRole.WRITER) {
            await this.assertNotLastWriter(access.id, trx);
          }
          await this.pagePermissionRepo.updatePagePermissionRole(
            access.id,
            dto.role,
            { userId },
            trx,
          );
        } else {
          await this.pagePermissionRepo.insertPagePermissions(
            [{ pageAccessId: access.id, userId, role: dto.role, addedById: user.id }],
            trx,
          );
        }
      }
      for (const groupId of groupIds) {
        const existing =
          await this.pagePermissionRepo.findPagePermissionByGroupId(
            access.id,
            groupId,
            trx,
          );
        if (existing) {
          if (existing.role === PagePermissionRole.WRITER && dto.role !== PagePermissionRole.WRITER) {
            await this.assertNotLastWriter(access.id, trx);
          }
          await this.pagePermissionRepo.updatePagePermissionRole(
            access.id,
            dto.role,
            { groupId },
            trx,
          );
        } else {
          await this.pagePermissionRepo.insertPagePermissions(
            [{ pageAccessId: access.id, groupId, role: dto.role, addedById: user.id }],
            trx,
          );
        }
      }
    });

    for (const id of [...userIds, ...groupIds]) {
      this.audit(AuditEvent.PAGE_PERMISSION_ADDED, page, {
        after: { target: names.get(id), role: dto.role },
      });
    }
    await this.invalidate(page, [...userIds, ...(await this.groupMemberIds(groupIds))]);
  }

  async removeMember(
    dto: PagePermissionTargetDto,
    user: User,
    workspaceId: string,
  ) {
    this.assertSingleTarget(dto);
    const page = await this.loadPage(dto.pageId, workspaceId);
    await this.assertCanManage(page, user);
    const access = await this.requireAccess(page);

    let removedRole: string;
    await executeTx(this.db, async (trx) => {
      const target = await this.findTarget(access.id, dto, trx);
      removedRole = target.role;
      if (target.role === PagePermissionRole.WRITER) {
        await this.assertNotLastWriter(access.id, trx);
      }
      if (dto.userId) {
        await this.pagePermissionRepo.deletePagePermissionByUserId(
          access.id,
          dto.userId,
          trx,
        );
      } else {
        await this.pagePermissionRepo.deletePagePermissionByGroupId(
          access.id,
          dto.groupId,
          trx,
        );
      }
    });

    this.audit(AuditEvent.PAGE_PERMISSION_REMOVED, page, {
      before: { target: dto.userId ?? dto.groupId, role: removedRole },
    });
    await this.invalidate(page, await this.affectedUserIds(dto));
  }

  async updateRole(
    dto: UpdatePagePermissionRoleDto,
    user: User,
    workspaceId: string,
  ) {
    this.assertSingleTarget(dto);
    const page = await this.loadPage(dto.pageId, workspaceId);
    await this.assertCanManage(page, user);
    const access = await this.requireAccess(page);

    let before: string;
    await executeTx(this.db, async (trx) => {
      const target = await this.findTarget(access.id, dto, trx);
      before = target.role;
      if (target.role === dto.role) return;
      if (target.role === PagePermissionRole.WRITER) {
        await this.assertNotLastWriter(access.id, trx);
      }
      await this.pagePermissionRepo.updatePagePermissionRole(
        access.id,
        dto.role,
        dto.userId ? { userId: dto.userId } : { groupId: dto.groupId },
        trx,
      );
    });

    if (before !== dto.role) {
      this.audit(AuditEvent.PAGE_PERMISSION_ROLE_CHANGED, page, {
        before: { target: dto.userId ?? dto.groupId, role: before },
        after: { target: dto.userId ?? dto.groupId, role: dto.role },
      });
    }
    await this.invalidate(page, await this.affectedUserIds(dto));
  }

  private async loadPage(pageId: string, workspaceId: string): Promise<Page> {
    const page = await this.pageRepo.findById(pageId);
    if (!page || page.workspaceId !== workspaceId || page.deletedAt) {
      throw new NotFoundException('Page not found');
    }
    return page;
  }

  private async isSpaceAdmin(page: Page, user: User): Promise<boolean> {
    const ability = await this.spaceAbility.createForUser(user, page.spaceId);
    return ability.can(SpaceCaslAction.Manage, SpaceCaslSubject.Settings);
  }

  private async assertCanView(page: Page, user: User): Promise<void> {
    if (await this.isSpaceAdmin(page, user)) return;

    const ability = await this.spaceAbility.createForUser(user, page.spaceId);
    if (ability.cannot(SpaceCaslAction.Read, SpaceCaslSubject.Page)) {
      throw new ForbiddenException();
    }
    const canAccess = await this.pagePermissionRepo.canUserAccessPage(
      user.id,
      page.id,
      { skipCache: true },
    );
    if (!canAccess) throw new ForbiddenException();
  }

  private async canManage(page: Page, user: User): Promise<boolean> {
    if (await this.isSpaceAdmin(page, user)) return true;

    const ability = await this.spaceAbility.createForUser(user, page.spaceId);
    if (ability.cannot(SpaceCaslAction.Read, SpaceCaslSubject.Page)) {
      return false;
    }
    const { hasAnyRestriction, canEdit } =
      await this.pagePermissionRepo.canUserEditPage(user.id, page.id, {
        skipCache: true,
      });
    return hasAnyRestriction
      ? canEdit
      : ability.can(SpaceCaslAction.Edit, SpaceCaslSubject.Page);
  }

  private async assertCanManage(page: Page, user: User): Promise<void> {
    if (!(await this.canManage(page, user))) {
      throw new ForbiddenException();
    }
  }

  private async requireAccess(page: Page) {
    const access = await this.pagePermissionRepo.findPageAccessByPageId(
      page.id,
    );
    if (!access) {
      throw new BadRequestException('Page is not restricted');
    }
    return access;
  }

  private async findRestrictedAncestorAbove(page: Page) {
    if (!page.parentPageId) return undefined;
    return this.pagePermissionRepo.findRestrictedAncestor(page.parentPageId);
  }

  private assertSingleTarget(dto: PagePermissionTargetDto): void {
    if ([dto.userId, dto.groupId].filter(Boolean).length !== 1) {
      throw new BadRequestException('Provide either userId or groupId');
    }
  }

  private async findTarget(
    pageAccessId: string,
    dto: PagePermissionTargetDto,
    trx: KyselyTransaction,
  ) {
    const target = dto.userId
      ? await this.pagePermissionRepo.findPagePermissionByUserId(
          pageAccessId,
          dto.userId,
          trx,
        )
      : await this.pagePermissionRepo.findPagePermissionByGroupId(
          pageAccessId,
          dto.groupId,
          trx,
        );
    if (!target) {
      throw new NotFoundException('Permission not found');
    }
    return target;
  }

  private async assertNotLastWriter(
    pageAccessId: string,
    trx: KyselyTransaction,
  ): Promise<void> {
    const writers = await this.pagePermissionRepo.countWritersByPageAccessId(
      pageAccessId,
      { trx },
    );
    if (writers <= 1) {
      throw new BadRequestException(
        'A restricted page needs at least one member who can edit',
      );
    }
  }

  private async ensureUserIsWriter(
    pageAccessId: string,
    userId: string,
    trx: KyselyTransaction,
  ): Promise<void> {
    const existing = await this.pagePermissionRepo.findPagePermissionByUserId(
      pageAccessId,
      userId,
      trx,
    );
    if (!existing) {
      await this.pagePermissionRepo.insertPagePermissions(
        [
          {
            pageAccessId,
            userId,
            role: PagePermissionRole.WRITER,
            addedById: userId,
          },
        ],
        trx,
      );
    } else if (existing.role !== PagePermissionRole.WRITER) {
      await this.pagePermissionRepo.updatePagePermissionRole(
        pageAccessId,
        PagePermissionRole.WRITER,
        { userId },
        trx,
      );
    }
  }

  private async assertBelongToWorkspace(
    userIds: string[],
    groupIds: string[],
    workspaceId: string,
  ): Promise<Map<string, string>> {
    const names = new Map<string, string>();
    if (userIds.length > 0) {
      const users = await this.db
        .selectFrom('users')
        .select(['id', 'name'])
        .where('id', 'in', userIds)
        .where('workspaceId', '=', workspaceId)
        .where('deletedAt', 'is', null)
        .execute();
      if (users.length !== userIds.length) {
        throw new BadRequestException('Unknown user');
      }
      users.forEach((u) => names.set(u.id, u.name));
    }
    if (groupIds.length > 0) {
      const groups = await this.db
        .selectFrom('groups')
        .select(['id', 'name'])
        .where('id', 'in', groupIds)
        .where('workspaceId', '=', workspaceId)
        .where('deletedAt', 'is', null)
        .execute();
      if (groups.length !== groupIds.length) {
        throw new BadRequestException('Unknown group');
      }
      groups.forEach((g) => names.set(g.id, g.name));
    }
    return names;
  }

  private async groupMemberIds(groupIds: string[]): Promise<string[]> {
    if (groupIds.length === 0) return [];
    const rows = await this.db
      .selectFrom('groupUsers')
      .select('userId')
      .where('groupId', 'in', groupIds)
      .execute();
    return rows.map((r) => r.userId);
  }

  private async affectedUserIds(dto: PagePermissionTargetDto) {
    return dto.userId
      ? [dto.userId]
      : await this.groupMemberIds(dto.groupId ? [dto.groupId] : []);
  }

  private async invalidate(page: Page, userIds: string[] = []): Promise<void> {
    const unique = [...new Set(userIds)];
    const pageIds = unique.length ? [page.id, ...(await this.descendantIds(page.id))] : [];
    const keys = [
      `${WS_SPACE_RESTRICTION_CACHE_PREFIX}${page.spaceId}`,
      ...unique.flatMap((userId) =>
        pageIds.map((id) => CacheKey.PAGE_CAN_EDIT(userId, id)),
      ),
    ];
    await Promise.all(
      keys.map((key) => this.cacheManager.del(key).catch(() => undefined)),
    );
    await this.collabAccess.recheckAccess({ pageIds: [page.id] });
  }

  private async descendantIds(pageId: string): Promise<string[]> {
    const res = await sql<{ id: string }>`
      WITH RECURSIVE d AS (
        SELECT id FROM pages WHERE parent_page_id = ${pageId}::uuid AND deleted_at IS NULL
        UNION ALL
        SELECT p.id FROM pages p JOIN d ON p.parent_page_id = d.id WHERE p.deleted_at IS NULL
      )
      SELECT id FROM d LIMIT 2000
    `.execute(this.db);
    return res.rows.map((r) => r.id);
  }
}
