// LibreDoc (AGPL-3.0). Derived from LT4-Docs (https://github.com/Lolotron4/LT4-Docs_a_Docmost-Fork, AGPL-3.0).
import {
  BadRequestException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { InjectKysely } from 'nestjs-kysely';
import { sql } from 'kysely';
import { KyselyDB } from '@docmost/db/types/kysely.types';
import { User, Workspace } from '@docmost/db/types/entity.types';
import { UserRepo } from '@docmost/db/repos/user/user.repo';
import { WorkspaceRepo } from '@docmost/db/repos/workspace/workspace.repo';
import { TokenService } from '../../core/auth/services/token.service';
import { JwtApiKeyPayload } from '../../core/auth/dto/jwt-payload';
import { isUserDisabled } from '../../common/helpers';
import {
  AUDIT_SERVICE,
  IAuditService,
} from '../../integrations/audit/audit.service';
import { AuditEvent, AuditResource } from '../../common/events/audit-events';
import { canActOnUser, hasPermission } from '../roles/role-store';
import { CreateApiKeyDto } from './api-key.dto';

const KEY_FIELDS = [
  'id',
  'name',
  'scopes',
  'creatorId',
  'expiresAt',
  'lastUsedAt',
  'createdAt',
] as const;
export const MAX_API_KEY_DAYS = 365;
const LAST_USED_THROTTLE_MS = 60_000;

export function scopesFor(access?: 'read' | 'write'): string[] {
  return access === 'write' ? ['read', 'write'] : ['read'];
}

export function isApiRestricted(
  workspace: Pick<Workspace, 'settings'>,
): boolean {
  return (workspace?.settings as any)?.api?.restrictToAdmins === true;
}

const mayManageAll = (user: Pick<User, 'id' | 'role' | 'workspaceId'>) =>
  hasPermission(user, 'api');

@Injectable()
export class ApiKeyService {
  constructor(
    @InjectKysely() private readonly db: KyselyDB,
    private readonly tokenService: TokenService,
    private readonly userRepo: UserRepo,
    private readonly workspaceRepo: WorkspaceRepo,
    @Inject(AUDIT_SERVICE) private readonly auditService: IAuditService,
  ) {}

  async validateApiKey(payload: JwtApiKeyPayload) {
    if (!payload?.apiKeyId || !payload.sub) throw new UnauthorizedException();
    const key = await this.db
      .selectFrom('apiKeys')
      .selectAll()
      .where('id', '=', payload.apiKeyId)
      .where('workspaceId', '=', payload.workspaceId)
      .where('creatorId', '=', payload.sub)
      .where('deletedAt', 'is', null)
      .executeTakeFirst();
    if (!key) throw new UnauthorizedException('API key revoked or unknown');
    if (key.expiresAt && new Date(key.expiresAt).getTime() <= Date.now()) {
      throw new UnauthorizedException('API key expired');
    }

    const workspace = await this.workspaceRepo.findById(payload.workspaceId);
    if (!workspace) throw new UnauthorizedException();
    const user = await this.userRepo.findById(
      payload.sub,
      payload.workspaceId,
      { includeTimezone: true } as any,
    );
    if (!user || isUserDisabled(user)) throw new UnauthorizedException();
    if (isApiRestricted(workspace) && !mayManageAll(user)) {
      throw new UnauthorizedException('API access is restricted to admins');
    }

    if (
      !key.lastUsedAt ||
      Date.now() - new Date(key.lastUsedAt).getTime() > LAST_USED_THROTTLE_MS
    ) {
      this.db
        .updateTable('apiKeys')
        .set({ lastUsedAt: new Date() })
        .where('id', '=', key.id)
        .execute()
        .catch(() => undefined);
    }

    const scopes = Array.isArray(key.scopes) ? (key.scopes as string[]) : ['read'];
    return { user, workspace, apiKey: { id: key.id, scopes } };
  }

  async list(user: User, workspace: Workspace, all = false) {
    if (all && !mayManageAll(user)) throw new ForbiddenException();
    let q = this.db
      .selectFrom('apiKeys')
      .select(KEY_FIELDS as any)
      .select(
        sql<string>`(select name from users where users.id = api_keys.creator_id)`.as(
          'creatorName',
        ),
      )
      .where('workspaceId', '=', workspace.id)
      .where('deletedAt', 'is', null);
    if (!all) q = q.where('creatorId', '=', user.id);
    return q.orderBy('createdAt', 'desc').limit(500).execute();
  }

  async create(user: User, workspace: Workspace, dto: CreateApiKeyDto) {
    if (isApiRestricted(workspace) && !mayManageAll(user)) {
      throw new ForbiddenException('API access is restricted to admins');
    }
    const expiresAt = new Date(dto.expiresAt);
    if (isNaN(expiresAt.getTime())) {
      throw new BadRequestException('Invalid date');
    }
    if (expiresAt.getTime() <= Date.now() + 60_000) {
      throw new BadRequestException('The expiry date must be in the future');
    }
    if (
      expiresAt.getTime() >
      Date.now() + (MAX_API_KEY_DAYS + 1) * 24 * 3600 * 1000
    ) {
      throw new BadRequestException(
        `API keys can be valid for at most ${MAX_API_KEY_DAYS} days`,
      );
    }
    const scopes = scopesFor(dto.access);
    const key = await this.db
      .insertInto('apiKeys')
      .values({
        name: dto.name.trim(),
        creatorId: user.id,
        workspaceId: workspace.id,
        expiresAt,
        scopes: sql`${JSON.stringify(scopes)}::text::jsonb` as any,
      })
      .returning(KEY_FIELDS as any)
      .executeTakeFirst();

    const token = await this.tokenService.generateApiToken({
      apiKeyId: (key as any).id,
      user,
      workspaceId: workspace.id,
      expiresIn: Math.max(
        60,
        Math.floor((expiresAt.getTime() - Date.now()) / 1000),
      ),
    });

    this.auditService.log({
      event: AuditEvent.API_KEY_CREATED,
      resourceType: AuditResource.API_KEY,
      resourceId: (key as any).id,
      changes: {
        after: {
          name: dto.name.trim(),
          scopes,
          expiresAt: expiresAt.toISOString(),
        },
      },
    });
    return { apiKey: key, token };
  }

  private async findManageable(user: User, workspace: Workspace, id: string) {
    const key = await this.db
      .selectFrom('apiKeys')
      .selectAll()
      .where('id', '=', id)
      .where('workspaceId', '=', workspace.id)
      .where('deletedAt', 'is', null)
      .executeTakeFirst();
    if (!key) throw new NotFoundException('API key not found');
    if (key.creatorId !== user.id) {
      if (!mayManageAll(user)) throw new ForbiddenException();
      const creator = await this.db
        .selectFrom('users')
        .select(['id', 'role', 'workspaceId'])
        .where('id', '=', key.creatorId)
        .executeTakeFirst();
      if (creator && !canActOnUser(user, creator)) {
        throw new ForbiddenException(
          'You cannot manage API keys of a user with a role equal to or above your own',
        );
      }
    }
    return key;
  }

  async rename(user: User, workspace: Workspace, id: string, name: string) {
    const key = await this.findManageable(user, workspace, id);
    const updated = await this.db
      .updateTable('apiKeys')
      .set({ name: name.trim(), updatedAt: new Date() })
      .where('id', '=', key.id)
      .returning(KEY_FIELDS as any)
      .executeTakeFirst();
    this.auditService.log({
      event: AuditEvent.API_KEY_UPDATED,
      resourceType: AuditResource.API_KEY,
      resourceId: key.id,
      changes: { before: { name: key.name }, after: { name: name.trim() } },
    });
    return updated;
  }

  async revoke(user: User, workspace: Workspace, id: string) {
    const key = await this.findManageable(user, workspace, id);
    await this.db
      .updateTable('apiKeys')
      .set({ deletedAt: new Date(), updatedAt: new Date() })
      .where('id', '=', key.id)
      .execute();
    this.auditService.log({
      event: AuditEvent.API_KEY_DELETED,
      resourceType: AuditResource.API_KEY,
      resourceId: key.id,
      changes: { before: { name: key.name } },
      metadata: key.creatorId !== user.id ? { creatorId: key.creatorId } : undefined,
    });
  }
}
