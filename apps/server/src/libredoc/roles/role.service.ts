// LibreDoc (AGPL-3.0). Derived from LT4-Docs (https://github.com/Lolotron4/LT4-Docs_a_Docmost-Fork, AGPL-3.0).
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { InjectKysely } from 'nestjs-kysely';
import { sql } from 'kysely';
import { randomUUID } from 'node:crypto';
import { KyselyDB } from '@docmost/db/types/kysely.types';
import { User } from '@docmost/db/types/entity.types';
import { executeTx } from '@docmost/db/utils';
import {
  AUDIT_SERVICE,
  IAuditService,
} from '../../integrations/audit/audit.service';
import { AuditEvent, AuditResource } from '../../common/events/audit-events';
import { LibredocDB, libredocDb } from '../database/types';
import {
  asAuditEvent,
  asAuditResource,
  LibredocAuditEvent,
  LibredocAuditResource,
} from '../audit/libredoc-audit-events';
import {
  canAssignRole,
  findRole,
  getWorkspaceRoles,
  hasPermission,
  isBelow,
  isOwner,
  mergeStoredRoles,
  PERMISSIONS,
  Permission,
  permissionsOf,
  Role,
  roleKeysOf,
  sanitizePermissions,
  setGroupRoleData,
  setGroupRoleReloadHook,
  setWorkspaceRoles,
} from './role-store';
import {
  CreateRoleDto,
  DeleteRoleDto,
  MoveRoleDto,
  SetGroupRoleDto,
  UpdateRoleDto,
} from './role.dto';

const REFRESH_MS = 60_000;

function safeParse(value: string): unknown {
  try {
    return JSON.parse(value);
  } catch {
    return [];
  }
}

const fingerprint = (roles: Role[]) =>
  JSON.stringify(roles.map((r) => [r.key, r.name, r.description, [...r.permissions].sort()]));

@Injectable()
export class RoleService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(RoleService.name);
  private timer?: NodeJS.Timeout;
  private readonly ldb: LibredocDB;

  constructor(
    @InjectKysely() private readonly db: KyselyDB,
    @Inject(AUDIT_SERVICE) private readonly auditService: IAuditService,
  ) {
    this.ldb = libredocDb(db);
  }

  async onModuleInit() {
    setGroupRoleReloadHook(() => {
      this.reloadGroupRoles().catch(() => undefined);
    });
    await this.reloadAll();
    this.timer = setInterval(() => {
      this.reloadAll().catch(() => undefined);
    }, REFRESH_MS);
    this.timer.unref?.();
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  async reloadAll() {
    try {
      const rows = await this.ldb
        .selectFrom('libredocRoles')
        .selectAll()
        .execute();
      const byWs = new Map<string, Role[]>();
      for (const r of rows) {
        const list = byWs.get(r.workspaceId) ?? [];
        list.push(this.toRole(r));
        byWs.set(r.workspaceId, list);
      }
      for (const [ws, list] of byWs) setWorkspaceRoles(ws, list);
      await this.reloadGroupRoles();
    } catch (err) {
      this.logger.warn(`Roles could not be loaded: ${(err as Error)?.message}`);
    }
  }

  async reloadGroupRoles() {
    const groups = await this.ldb
      .selectFrom('libredocGroupRoles')
      .select(['groupId', 'roleKey'])
      .execute();
    const byGroup = new Map(groups.map((g) => [g.groupId, g.roleKey]));
    const byUser = new Map<string, string[]>();
    if (groups.length) {
      const rows = await this.ldb
        .selectFrom('groupUsers')
        .innerJoin(
          'libredocGroupRoles',
          'libredocGroupRoles.groupId',
          'groupUsers.groupId',
        )
        .select(['groupUsers.userId', 'libredocGroupRoles.roleKey'])
        .execute();
      for (const r of rows) {
        const list = byUser.get(r.userId) ?? [];
        if (!list.includes(r.roleKey)) list.push(r.roleKey);
        byUser.set(r.userId, list);
      }
    }
    setGroupRoleData(byGroup, byUser);
  }

  async reloadWorkspace(workspaceId: string, trx?: any) {
    const rows = await (trx ? libredocDb(trx) : this.ldb)
      .selectFrom('libredocRoles')
      .selectAll()
      .where('workspaceId', '=', workspaceId)
      .execute();
    setWorkspaceRoles(
      workspaceId,
      rows.map((r) => this.toRole(r)),
    );
  }

  private toRole(r: any): Role {
    return {
      key: r.key,
      name: r.name,
      description: r.description ?? null,
      position: r.position,
      permissions: sanitizePermissions(
        typeof r.permissions === 'string'
          ? safeParse(r.permissions)
          : r.permissions,
      ),
      isSystem: r.isSystem,
    };
  }

  private audit(
    resourceId: string,
    event: string,
    changes: { before?: Record<string, any>; after?: Record<string, any> },
    resourceType: string = LibredocAuditResource.ROLE,
  ) {
    this.auditService.log({
      event: asAuditEvent(event),
      resourceType: asAuditResource(resourceType),
      resourceId,
      changes,
      metadata: { roleKey: resourceId },
    });
  }

  async list(user: User) {
    const roles = getWorkspaceRoles(user.workspaceId);
    const counts = await this.ldb
      .selectFrom('users')
      .select(['role'])
      .select((eb) => eb.fn.countAll<number>().as('count'))
      .where('workspaceId', '=', user.workspaceId)
      .where('deletedAt', 'is', null)
      .groupBy('role')
      .execute();
    const countOf = new Map(counts.map((c) => [c.role, Number(c.count)]));
    const groupRows = await this.ldb
      .selectFrom('libredocGroupRoles')
      .innerJoin('groups', 'groups.id', 'libredocGroupRoles.groupId')
      .select([
        'libredocGroupRoles.groupId',
        'libredocGroupRoles.roleKey',
        'groups.name',
      ])
      .where('libredocGroupRoles.workspaceId', '=', user.workspaceId)
      .execute();
    const canManageRoles = hasPermission(user, 'roles');
    const canManageMembers = hasPermission(user, 'members');

    return {
      permissions: PERMISSIONS,
      myRole: user.role,
      myRoles: roleKeysOf(user),
      groupRoles: groupRows.map((g) => ({
        groupId: g.groupId,
        groupName: g.name,
        roleKey: g.roleKey,
      })),
      myPermissions: permissionsOf(user),
      roles: roles.map((r, index) => ({
        key: r.key,
        name: r.name,
        description: r.description,
        permissions: r.permissions,
        isSystem: r.isSystem,
        rank: index,
        userCount: countOf.get(r.key) ?? 0,
        groups: groupRows
          .filter((g) => g.roleKey === r.key)
          .map((g) => ({ id: g.groupId, name: g.name })),
        editable:
          canManageRoles &&
          (isOwner(user) || (r.key !== 'owner' && isBelow(user, r.key))),
        assignable: canAssignRole(user, r.key),
        manageable: canManageMembers && (isOwner(user) || isBelow(user, r.key)),
      })),
    };
  }

  private assertCanManageRoles(user: User) {
    if (!hasPermission(user, 'roles')) {
      throw new ForbiddenException('You are not allowed to manage roles');
    }
  }

  private assertCanEdit(user: User, key: string) {
    this.assertCanManageRoles(user);
    if (isOwner(user)) return;
    if (key === 'owner' || !isBelow(user, key)) {
      throw new ForbiddenException(
        'You can only edit roles that are below your own role',
      );
    }
  }

  // Nobody may grant or remove a right they do not have themselves.
  mergePermissions(
    user: User,
    current: Permission[],
    wanted: unknown,
  ): Permission[] {
    const requested = sanitizePermissions(wanted);
    if (isOwner(user)) return requested;
    const mine = new Set(permissionsOf(user));
    return PERMISSIONS.filter((p) =>
      mine.has(p) ? requested.includes(p) : current.includes(p),
    );
  }

  private normalizeName(name: string) {
    const trimmed = (name ?? '').trim().replace(/\s+/g, ' ');
    if (!trimmed) throw new BadRequestException('Name is required');
    if (trimmed.length > 50) throw new BadRequestException('Name is too long');
    return trimmed;
  }

  private assertUniqueName(roles: Role[], name: string, exceptKey?: string) {
    const lower = name.toLocaleLowerCase();
    if (
      roles.some(
        (r) => r.key !== exceptKey && r.name.toLocaleLowerCase() === lower,
      )
    ) {
      throw new BadRequestException('A role with this name already exists');
    }
  }

  private async persist(workspaceId: string, roles: Role[], trx: any) {
    const t = libredocDb(trx);
    for (let i = 0; i < roles.length; i++) {
      const r = roles[i];
      const values = {
        name: r.name,
        description: r.description,
        position: r.key === 'owner' ? 0 : (i + 1) * 10,
        permissions: sql`${JSON.stringify(r.permissions)}::text::jsonb` as any,
        isSystem: r.isSystem,
        updatedAt: new Date(),
      };
      await t
        .insertInto('libredocRoles')
        .values({ workspaceId, key: r.key, ...values })
        .onConflict((oc) =>
          oc.columns(['workspaceId', 'key']).doUpdateSet(values),
        )
        .execute();
    }
  }

  /** Saving writes all roles, so it must not bring back what another administrator has just changed. */
  private async assertUnchanged(workspaceId: string, trx: any) {
    await sql`SELECT pg_advisory_xact_lock(hashtext(${'libredoc-roles:' + workspaceId}))`.execute(trx);
    const rows = await libredocDb(trx)
      .selectFrom('libredocRoles')
      .selectAll()
      .where('workspaceId', '=', workspaceId)
      .execute();
    const stored = mergeStoredRoles(rows.map((r) => this.toRole(r)));
    if (fingerprint(stored) !== fingerprint(getWorkspaceRoles(workspaceId))) {
      await this.reloadWorkspace(workspaceId);
      throw new ConflictException('Someone else has just changed the roles. Please try again.');
    }
  }

  async create(user: User, dto: CreateRoleDto) {
    this.assertCanManageRoles(user);
    const ws = user.workspaceId;
    const roles = getWorkspaceRoles(ws).map((r) => ({ ...r }));
    const name = this.normalizeName(dto.name);
    this.assertUniqueName(roles, name);

    const role: Role = {
      key: randomUUID(),
      name,
      description: dto.description?.trim() || null,
      position: 0,
      permissions: this.mergePermissions(user, [], dto.permissions),
      isSystem: false,
    };

    const myIndex = isOwner(user)
      ? 0
      : roles.findIndex((r) => r.key === user.role);
    let insertAt = roles.findIndex((r) => r.key === 'member');
    if (insertAt <= myIndex) insertAt = roles.length;
    roles.splice(insertAt, 0, role);

    await executeTx(this.db, async (trx) => {
      await this.assertUnchanged(ws, trx);
      await this.persist(ws, roles, trx);
    });
    await this.reloadWorkspace(ws);

    this.audit(role.key, LibredocAuditEvent.ROLE_CREATED, {
      after: { name: role.name, permissions: role.permissions },
    });
    return this.list(user);
  }

  async update(user: User, dto: UpdateRoleDto) {
    const ws = user.workspaceId;
    const existing = findRole(ws, dto.key);
    if (!existing) throw new NotFoundException('Role not found');
    this.assertCanEdit(user, dto.key);

    const roles = getWorkspaceRoles(ws).map((r) => ({ ...r }));
    const role = roles.find((r) => r.key === dto.key);
    if (dto.name !== undefined) {
      const name = this.normalizeName(dto.name);
      this.assertUniqueName(roles, name, role.key);
      role.name = name;
    }
    if (dto.description !== undefined) {
      role.description = dto.description?.trim() || null;
    }
    if (dto.permissions !== undefined && role.key !== 'owner') {
      role.permissions = this.mergePermissions(
        user,
        role.permissions,
        dto.permissions,
      );
    }

    await executeTx(this.db, async (trx) => {
      await this.assertUnchanged(ws, trx);
      await this.persist(ws, roles, trx);
    });
    await this.reloadWorkspace(ws);

    this.audit(role.key, LibredocAuditEvent.ROLE_UPDATED, {
      before: {
        name: existing.name,
        description: existing.description,
        permissions: existing.permissions,
      },
      after: {
        name: role.name,
        description: role.description,
        permissions: role.permissions,
      },
    });
    return this.list(user);
  }

  async move(user: User, dto: MoveRoleDto) {
    const ws = user.workspaceId;
    if (dto.key === 'owner') {
      throw new BadRequestException('The owner role is always on top');
    }
    this.assertCanEdit(user, dto.key);
    const roles = getWorkspaceRoles(ws).map((r) => ({ ...r }));
    const i = roles.findIndex((r) => r.key === dto.key);
    if (i < 0) throw new NotFoundException('Role not found');
    const j = dto.direction === 'up' ? i - 1 : i + 1;
    if (j < 0 || j >= roles.length) return this.list(user);
    const other = roles[j];
    if (other.key === 'owner') {
      throw new BadRequestException('The owner role is always on top');
    }
    this.assertCanEdit(user, other.key);
    [roles[i], roles[j]] = [roles[j], roles[i]];

    await executeTx(this.db, async (trx) => {
      await this.assertUnchanged(ws, trx);
      await this.persist(ws, roles, trx);
    });
    await this.reloadWorkspace(ws);

    this.audit(dto.key, LibredocAuditEvent.ROLE_UPDATED, { before: { rank: i }, after: { rank: j } });
    return this.list(user);
  }

  async delete(user: User, dto: DeleteRoleDto) {
    const ws = user.workspaceId;
    const existing = findRole(ws, dto.key);
    if (!existing) throw new NotFoundException('Role not found');
    if (existing.isSystem) {
      throw new BadRequestException('Built-in roles cannot be deleted');
    }
    this.assertCanEdit(user, dto.key);

    const replacement = dto.replacementKey ?? 'member';
    if (replacement === dto.key || !findRole(ws, replacement)) {
      throw new BadRequestException('Invalid replacement role');
    }
    if (!canAssignRole(user, replacement)) {
      throw new ForbiddenException(
        'You can only move members to roles below your own role',
      );
    }

    const roles = getWorkspaceRoles(ws).filter((r) => r.key !== dto.key);
    await executeTx(this.db, async (trx) => {
      await this.assertUnchanged(ws, trx);
      const t = libredocDb(trx);
      await t
        .updateTable('users')
        .set({ role: replacement })
        .where('workspaceId', '=', ws)
        .where('role', '=', dto.key)
        .execute();
      await t
        .updateTable('workspaceInvitations')
        .set({ role: replacement === 'owner' ? 'member' : replacement })
        .where('workspaceId', '=', ws)
        .where('role', '=', dto.key)
        .execute();
      await t
        .deleteFrom('libredocRoles')
        .where('workspaceId', '=', ws)
        .where('key', '=', dto.key)
        .execute();
      await t
        .deleteFrom('libredocGroupRoles')
        .where('workspaceId', '=', ws)
        .where('roleKey', '=', dto.key)
        .execute();
      await this.persist(ws, roles, trx);
    });
    await this.reloadWorkspace(ws);
    await this.reloadGroupRoles();

    this.audit(dto.key, LibredocAuditEvent.ROLE_DELETED, {
      before: { name: existing.name, permissions: existing.permissions },
      after: { replacementRole: replacement },
    });
    return this.list(user);
  }

  async setGroupRole(user: User, dto: SetGroupRoleDto) {
    if (!hasPermission(user, 'members')) {
      throw new ForbiddenException('You are not allowed to assign roles');
    }
    const ws = user.workspaceId;
    const group = await this.ldb
      .selectFrom('groups')
      .select(['id', 'name'])
      .where('id', '=', dto.groupId)
      .where('workspaceId', '=', ws)
      .executeTakeFirst();
    if (!group) throw new NotFoundException('Group not found');

    const current = await this.ldb
      .selectFrom('libredocGroupRoles')
      .select('roleKey')
      .where('groupId', '=', group.id)
      .executeTakeFirst();
    if (current && !isOwner(user) && !isBelow(user, current.roleKey)) {
      throw new ForbiddenException(
        'This group has a role above or equal to your own',
      );
    }
    const next = dto.roleKey || null;
    if (next) {
      if (next === 'owner') {
        throw new BadRequestException(
          'The owner role cannot be given to a group',
        );
      }
      if (!findRole(ws, next)) throw new BadRequestException('Unknown role');
      if (!canAssignRole(user, next)) {
        throw new ForbiddenException(
          'You can only assign roles below your own role',
        );
      }
    }

    if (next) {
      await this.ldb
        .insertInto('libredocGroupRoles')
        .values({ groupId: group.id, workspaceId: ws, roleKey: next })
        .onConflict((oc) => oc.column('groupId').doUpdateSet({ roleKey: next }))
        .execute();
    } else {
      await this.ldb
        .deleteFrom('libredocGroupRoles')
        .where('groupId', '=', group.id)
        .execute();
    }
    await this.reloadGroupRoles();

    this.audit(
      group.id,
      AuditEvent.GROUP_UPDATED,
      {
        before: { groupRole: current?.roleKey ?? null },
        after: { groupRole: next },
      },
      AuditResource.GROUP,
    );
    return this.list(user);
  }
}
