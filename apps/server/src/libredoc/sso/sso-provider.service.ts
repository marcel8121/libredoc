// LibreDoc (AGPL-3.0). Derived from LT4-Docs (https://github.com/Lolotron4/LT4-Docs_a_Docmost-Fork, AGPL-3.0).
import {
  BadRequestException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectKysely } from 'nestjs-kysely';
import { KyselyDB } from '@docmost/db/types/kysely.types';
import { User, Workspace } from '@docmost/db/types/entity.types';
import { EnvironmentService } from '../../integrations/environment/environment.service';
import {
  AUDIT_SERVICE,
  IAuditService,
} from '../../integrations/audit/audit.service';
import { AuditEvent, AuditResource } from '../../common/events/audit-events';
import WorkspaceAbilityFactory from '../../core/casl/abilities/workspace-ability.factory';
import {
  WorkspaceCaslAction,
  WorkspaceCaslSubject,
} from '../../core/casl/interfaces/workspace-ability.type';
import { GroupSyncService } from '../directory/group-sync.service';
import {
  DEFAULT_GROUP_CONFIG,
  GroupConfig,
  normalizeGroupConfig,
} from '../ldap/ldap.util';
import { CreateSsoProviderDto, UpdateSsoProviderDto } from './sso.dto';
import {
  allowInsecureHttp,
  decryptClientSecret,
  encryptClientSecret,
  isAllowedIssuer,
  normalizeScopes,
} from './sso.util';
import { sameEndpoint } from '../common/endpoint';
import {
  assertGroupConfigAssignable,
  assertMayMoveProvider,
} from '../directory/provider-trust';

export type SsoProviderConfig = {
  id: string;
  workspaceId: string;
  name: string;
  issuer: string;
  clientId: string;
  clientSecret: string;
  allowSignup: boolean;
  isEnabled: boolean;
  scopes: string;
  groupClaim: string;
  groups: GroupConfig;
};

export const DEFAULT_GROUP_CLAIM = 'groups';
const ISSUER_ERROR = 'The issuer URL must use https://.';

@Injectable()
export class SsoProviderService {
  constructor(
    @InjectKysely() private readonly db: KyselyDB,
    private readonly environmentService: EnvironmentService,
    private readonly workspaceAbility: WorkspaceAbilityFactory,
    private readonly groupSync: GroupSyncService,
    @Inject(AUDIT_SERVICE) private readonly auditService: IAuditService,
  ) {}

  private get appSecret() {
    return this.environmentService.getAppSecret();
  }

  private assertAdmin(user: User, workspace: Workspace) {
    const ability = this.workspaceAbility.createForUser(user, workspace);
    if (
      ability.cannot(WorkspaceCaslAction.Manage, WorkspaceCaslSubject.Settings)
    ) {
      throw new ForbiddenException();
    }
  }

  callbackUrl(providerId: string) {
    return `${this.environmentService.getAppUrl()}/api/sso/${providerId}/callback`;
  }

  private audit(event: any, id: string, after: Record<string, unknown>) {
    this.auditService.log({
      event,
      resourceType: AuditResource.SSO_PROVIDER,
      resourceId: id,
      changes: { after },
      metadata: { type: 'oidc' },
    });
  }

  async list(user: User, workspace: Workspace) {
    this.assertAdmin(user, workspace);
    const rows = await this.db
      .selectFrom('authProviders')
      .selectAll()
      .where('workspaceId', '=', workspace.id)
      .where('type', '=', 'oidc')
      .orderBy('createdAt', 'asc')
      .execute();
    return {
      items: rows.map((row) => {
        const cfg = this.toConfig(row, false);
        return {
          id: cfg.id,
          name: cfg.name,
          issuer: cfg.issuer,
          clientId: cfg.clientId,
          hasClientSecret: !!row.oidcClientSecret,
          scopes: cfg.scopes,
          groupClaim: cfg.groupClaim,
          groups: cfg.groups,
          allowSignup: cfg.allowSignup,
          isEnabled: cfg.isEnabled,
          callbackUrl: this.callbackUrl(cfg.id),
        };
      }),
    };
  }

  async create(user: User, workspace: Workspace, dto: CreateSsoProviderDto) {
    this.assertAdmin(user, workspace);
    this.assertIssuer(dto.issuer);
    await this.groupSync.assertGroupsExist(workspace.id, dto.groups);
    const groups = normalizeGroupConfig(
      dto.groups ?? {},
      dto.groups?.sync === true,
    );
    await assertGroupConfigAssignable(this.db, workspace.id, user, groups);
    const row = await this.db
      .insertInto('authProviders')
      .values({
        workspaceId: workspace.id,
        type: 'oidc',
        name: dto.name,
        oidcIssuer: dto.issuer,
        oidcClientId: dto.clientId,
        oidcClientSecret: encryptClientSecret(dto.clientSecret, this.appSecret),
        allowSignup: dto.allowSignup ?? false,
        isEnabled: dto.isEnabled ?? true,
        groupSync: groups.sync,
        settings: JSON.stringify(this.settingsOf(dto.scopes, dto.groupClaim, groups)),
        creatorId: user.id,
      } as any)
      .returning('id')
      .executeTakeFirst();
    this.audit(AuditEvent.SSO_PROVIDER_CREATED, row.id, {
      name: dto.name,
      issuer: dto.issuer,
    });
    return { id: row.id, callbackUrl: this.callbackUrl(row.id) };
  }

  async update(user: User, workspace: Workspace, dto: UpdateSsoProviderDto) {
    this.assertAdmin(user, workspace);
    const row = await this.findRow(workspace.id, dto.id);
    const cfg = this.toConfig(row, false);

    if (dto.isEnabled === false && cfg.isEnabled) {
      await this.assertNotLastEnforced(workspace, dto.id);
    }
    const issuer = dto.issuer ?? cfg.issuer;
    this.assertIssuer(issuer);
    if (
      row.oidcClientSecret &&
      !dto.clientSecret?.trim() &&
      !sameEndpoint(issuer, cfg.issuer)
    ) {
      throw new BadRequestException(
        'The issuer was changed. Enter the client secret again.',
      );
    }
    if (!sameEndpoint(issuer, cfg.issuer) || (dto.clientId ?? cfg.clientId) !== cfg.clientId) {
      await assertMayMoveProvider(this.db, workspace.id, row.id, user);
    }
    await this.groupSync.assertGroupsExist(workspace.id, dto.groups);

    const g = dto.groups ?? {};
    const pick = <T>(v: T | undefined, fallback: T) =>
      v === undefined ? fallback : v;
    const prev = cfg.groups;
    const groups = normalizeGroupConfig(
      {
        baseDn: '',
        filter: '',
        nameAttribute: 'cn',
        createGroups: pick(g.createGroups, prev.createGroups),
        prefix: pick(g.prefix, prev.prefix),
        mappings: pick(g.mappings, prev.mappings),
        defaultGroupIds: pick(g.defaultGroupIds, prev.defaultGroupIds),
        requiredGroup: pick(g.requiredGroup, prev.requiredGroup),
      },
      pick(g.sync, prev.sync),
    );
    await assertGroupConfigAssignable(this.db, workspace.id, user, groups);
    const secret = dto.clientSecret?.trim();
    await this.db
      .updateTable('authProviders')
      .set({
        name: dto.name ?? cfg.name,
        oidcIssuer: issuer,
        oidcClientId: dto.clientId ?? cfg.clientId,
        ...(secret
          ? { oidcClientSecret: encryptClientSecret(secret, this.appSecret) }
          : {}),
        allowSignup: dto.allowSignup ?? cfg.allowSignup,
        isEnabled: dto.isEnabled ?? cfg.isEnabled,
        groupSync: groups.sync,
        settings: JSON.stringify(
          this.settingsOf(
            dto.scopes ?? cfg.scopes,
            dto.groupClaim ?? cfg.groupClaim,
            groups,
          ),
        ),
        creatorId: user.id,
        updatedAt: new Date(),
      } as any)
      .where('id', '=', row.id)
      .execute();
    this.audit(AuditEvent.SSO_PROVIDER_UPDATED, row.id, {
      name: dto.name ?? cfg.name,
      issuer,
      enabled: dto.isEnabled ?? cfg.isEnabled,
      allowSignup: dto.allowSignup ?? cfg.allowSignup,
      groupSync: groups.sync,
      secretChanged: !!secret,
    });
  }

  async remove(user: User, workspace: Workspace, id: string) {
    this.assertAdmin(user, workspace);
    const row = await this.findRow(workspace.id, id);
    if (row.isEnabled) await this.assertNotLastEnforced(workspace, id);
    await this.db.deleteFrom('authProviders').where('id', '=', row.id).execute();
    this.audit(AuditEvent.SSO_PROVIDER_DELETED, row.id, { name: row.name });
  }

  async getEnabledConfig(
    workspaceId: string,
    id: string,
  ): Promise<SsoProviderConfig> {
    const row = await this.db
      .selectFrom('authProviders')
      .selectAll()
      .where('id', '=', id)
      .where('workspaceId', '=', workspaceId)
      .where('type', '=', 'oidc')
      .where('isEnabled', '=', true)
      .executeTakeFirst();
    if (!row) throw new NotFoundException('Sign-in provider not found');
    return this.toConfig(row, true);
  }

  private assertIssuer(issuer: string) {
    if (!isAllowedIssuer(issuer, allowInsecureHttp())) {
      throw new BadRequestException(ISSUER_ERROR);
    }
  }

  private async findRow(workspaceId: string, id: string) {
    const row = await this.db
      .selectFrom('authProviders')
      .selectAll()
      .where('id', '=', id)
      .where('workspaceId', '=', workspaceId)
      .where('type', '=', 'oidc')
      .executeTakeFirst();
    if (!row) throw new NotFoundException('Sign-in provider not found');
    return row;
  }

  private async assertNotLastEnforced(workspace: Workspace, id: string) {
    if (!workspace.enforceSso) return;
    const others = await this.db
      .selectFrom('authProviders')
      .select('id')
      .where('workspaceId', '=', workspace.id)
      .where('isEnabled', '=', true)
      .where('id', '!=', id)
      .execute();
    if (others.length === 0) {
      throw new BadRequestException(
        'This is the last active provider while SSO is enforced. Turn off "Enforce SSO" first.',
      );
    }
  }

  private settingsOf(scopes: unknown, groupClaim: unknown, groups: GroupConfig) {
    return {
      scopes: normalizeScopes(scopes),
      groupClaim:
        typeof groupClaim === 'string' && groupClaim.trim()
          ? groupClaim.trim()
          : DEFAULT_GROUP_CLAIM,
      groups: { ...groups, sync: undefined },
    };
  }

  private toConfig(row: any, withSecret: boolean): SsoProviderConfig {
    const settings =
      typeof row.settings === 'string'
        ? JSON.parse(row.settings)
        : (row.settings ?? {});
    return {
      id: row.id,
      workspaceId: row.workspaceId,
      name: row.name,
      issuer: row.oidcIssuer,
      clientId: row.oidcClientId,
      clientSecret:
        withSecret && row.oidcClientSecret
          ? decryptClientSecret(row.oidcClientSecret, this.appSecret)
          : '',
      allowSignup: row.allowSignup,
      isEnabled: row.isEnabled,
      scopes: normalizeScopes(settings.scopes ?? 'openid email profile'),
      groupClaim: settings.groupClaim || DEFAULT_GROUP_CLAIM,
      groups: normalizeGroupConfig(
        settings.groups ?? DEFAULT_GROUP_CONFIG,
        row.groupSync === true,
      ),
    };
  }
}
