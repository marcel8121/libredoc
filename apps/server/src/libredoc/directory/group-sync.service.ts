// LibreDoc (AGPL-3.0).
import { BadRequestException, Inject, Injectable, Logger } from '@nestjs/common';
import { InjectKysely } from 'nestjs-kysely';
import { KyselyDB } from '@docmost/db/types/kysely.types';
import { GroupRepo } from '@docmost/db/repos/group/group.repo';
import { User } from '@docmost/db/types/entity.types';
import { GroupUserService } from '../../core/group/services/group-user.service';
import {
  AUDIT_SERVICE,
  IAuditService,
} from '../../integrations/audit/audit.service';
import { AuditEvent, AuditResource } from '../../common/events/audit-events';
import { scheduleGroupRoleReload } from '../roles/role-store';
import {
  DirGroup,
  GroupConfig,
  planGroupTargets,
  planMembership,
} from '../ldap/ldap.util';

@Injectable()
export class GroupSyncService {
  private readonly logger = new Logger('GroupSync');

  constructor(
    @InjectKysely() private readonly db: KyselyDB,
    private readonly groupRepo: GroupRepo,
    private readonly groupUserService: GroupUserService,
    @Inject(AUDIT_SERVICE) private readonly auditService: IAuditService,
  ) {}

  async sync(
    user: User,
    workspaceId: string,
    cfg: GroupConfig,
    dirGroups: DirGroup[],
    source: string,
  ) {
    const plan = planGroupTargets(cfg, dirGroups);
    const desired = new Set<string>();

    if (plan.fixedGroupIds.size) {
      const existing = await this.db
        .selectFrom('groups')
        .select('id')
        .where('workspaceId', '=', workspaceId)
        .where('deletedAt', 'is', null)
        .where('id', 'in', [...plan.fixedGroupIds])
        .execute();
      for (const r of existing) desired.add(r.id);
    }

    for (const name of plan.createNames) {
      const id = await this.findOrCreateExternalGroup(workspaceId, name, source);
      if (id) desired.add(id);
    }

    const currentRows = await this.db
      .selectFrom('groupUsers')
      .innerJoin('groups', 'groups.id', 'groupUsers.groupId')
      .select(['groups.id as id', 'groups.isDefault as isDefault'])
      .where('groupUsers.userId', '=', user.id)
      .where('groups.workspaceId', '=', workspaceId)
      .where('groups.deletedAt', 'is', null)
      .execute();
    const current = new Set(currentRows.map((r) => r.id));
    const defaults = new Set(
      currentRows.filter((r) => r.isDefault).map((r) => r.id),
    );

    const mappedIds = new Set(cfg.mappings.map((m) => m.groupId));
    const externalRows = await this.db
      .selectFrom('groups')
      .select('id')
      .where('workspaceId', '=', workspaceId)
      .where('deletedAt', 'is', null)
      .where('isExternal', '=', true)
      .where('scimExternalId', 'is', null)
      .execute();
    const managed = new Set<string>([
      ...mappedIds,
      ...externalRows.map((r) => r.id),
    ]);
    for (const id of cfg.defaultGroupIds) {
      if (!mappedIds.has(id)) managed.delete(id);
    }
    for (const id of defaults) managed.delete(id);

    const { add, remove } = planMembership(desired, current, managed);
    for (const groupId of add) {
      await this.groupUserService.addUsersToGroupBatch(
        [user.id],
        groupId,
        workspaceId,
      );
    }
    for (const groupId of remove) {
      await this.groupUserService
        .removeUserFromGroup(user.id, groupId, workspaceId)
        .catch((err) =>
          this.logger.warn(`Could not remove from group: ${err?.message}`),
        );
    }
    if (add.length || remove.length) scheduleGroupRoleReload();
  }

  async assertGroupsExist(
    workspaceId: string,
    groups?: { mappings?: { groupId: string }[]; defaultGroupIds?: string[] },
  ) {
    const ids = [
      ...(groups?.mappings?.map((m) => m.groupId) ?? []),
      ...(groups?.defaultGroupIds ?? []),
    ];
    if (ids.length === 0) return;
    const unique = [...new Set(ids)];
    const found = await this.db
      .selectFrom('groups')
      .select('id')
      .where('workspaceId', '=', workspaceId)
      .where('deletedAt', 'is', null)
      .where('id', 'in', unique)
      .execute();
    if (found.length !== unique.length) {
      throw new BadRequestException('Unknown group');
    }
  }

  private async findOrCreateExternalGroup(
    workspaceId: string,
    name: string,
    source: string,
  ): Promise<string | null> {
    const existing = await this.groupRepo.findByName(name, workspaceId);
    if (existing) {
      // Never take over a manually created group with the same name: it may grant more rights.
      if (!existing.isExternal || existing.scimExternalId) {
        this.logger.warn(
          `Directory group "${name}" matches a manually created group and is skipped. Use an explicit mapping instead.`,
        );
        return null;
      }
      return existing.id;
    }
    try {
      const created = await this.groupRepo.insertGroup({
        name,
        description: `Synchronised from the directory (${source})`,
        isDefault: false,
        isExternal: true,
        workspaceId,
      } as any);
      this.auditService.logWithContext(
        {
          event: AuditEvent.GROUP_CREATED,
          resourceType: AuditResource.GROUP,
          resourceId: created.id,
          changes: { after: { name } },
          metadata: { source },
        },
        { workspaceId, actorType: 'system' },
      );
      return created.id;
    } catch {
      const again = await this.groupRepo.findByName(name, workspaceId);
      return again?.isExternal && !again.scimExternalId ? again.id : null;
    }
  }
}
