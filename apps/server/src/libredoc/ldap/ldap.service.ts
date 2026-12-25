// LibreDoc (AGPL-3.0). Derived from LT4-Docs (https://github.com/Lolotron4/LT4-Docs_a_Docmost-Fork, AGPL-3.0).
import {
  BadRequestException,
  ForbiddenException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { InjectKysely } from 'nestjs-kysely';
import { FastifyReply } from 'fastify';
import { randomBytes } from 'node:crypto';
import { Client } from 'ldapts';
import {
  CertificateInfo,
  certificateInfo,
  closeLdapClient,
  createLdapClient,
  explainLdapError,
  isInvalidCredentials,
  isLdapResultError,
  normaliseCaBundle,
  peerCertificate,
  secureConnection,
} from './ldap-connection';
import { KyselyDB } from '@docmost/db/types/kysely.types';
import { executeTx } from '@docmost/db/utils';
import { UserRepo } from '@docmost/db/repos/user/user.repo';
import { User, Workspace } from '@docmost/db/types/entity.types';
import { SignupService } from '../../core/auth/services/signup.service';
import { GroupSyncService } from '../directory/group-sync.service';
import { EnvironmentService } from '../../integrations/environment/environment.service';
import WorkspaceAbilityFactory from '../../core/casl/abilities/workspace-ability.factory';
import {
  WorkspaceCaslAction,
  WorkspaceCaslSubject,
} from '../../core/casl/interfaces/workspace-ability.type';
import { isUserDisabled } from '../../common/helpers';
import {
  AUDIT_SERVICE,
  IAuditService,
} from '../../integrations/audit/audit.service';
import { asAuditEvent, LibredocAuditEvent } from '../audit/libredoc-audit-events';
import { AuditEvent, AuditResource } from '../../common/events/audit-events';
import { LoginGuardService } from '../login-guard/login-guard.service';
import { lockIdFor } from '../login-guard/login-limits';
import { MfaService } from '../mfa/mfa.service';
import { decryptSecret, encryptSecret } from '../common/secret-crypto';
import { sameEndpoint } from '../common/endpoint';
import {
  assertGroupConfigAssignable,
  assertMayMoveProvider,
  hasUnprovenEmail,
  providerMayLink,
} from '../directory/provider-trust';
import {
  CreateLdapProviderDto,
  LdapProviderFieldsDto,
  TestLdapConfigDto,
  UpdateLdapProviderDto,
} from './ldap.dto';
import {
  buildGroupFilter,
  buildLdapFilter,
  DEFAULT_GROUP_CONFIG,
  DEFAULT_LDAP_ATTRIBUTES,
  DEFAULT_LDAP_FILTER,
  DirGroup,
  firstValue,
  GroupConfig,
  isSecureTransport,
  LdapAttributeMap,
  ldapSubject,
  normaliseLoginName,
  normalizeGroupConfig,
  passesRequiredGroup,
} from './ldap.util';

const PURPOSE_BIND = 'ldap-bind';
const AD_CAPABILITY = '1.2.840.113556.1.4.800';
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const NOT_SECURE =
  'Unencrypted LDAP is not allowed. Use ldaps:// or ldap:// with StartTLS.';

type LdapConfig = {
  id: string;
  workspaceId: string;
  name: string;
  url: string;
  bindDn: string | null;
  bindPassword: string;
  baseDn: string;
  userSearchFilter: string;
  attributes: LdapAttributeMap;
  startTls: boolean;
  caCert: string | null;
  allowSignup: boolean;
  isEnabled: boolean;
  groups: GroupConfig;
};

type LdapEntry = {
  subject: string;
  dn: string;
  username: string | null;
  email: string | null;
  name: string | null;
  principalName: string | null;
};

export type LdapTestStep = {
  key: 'connect' | 'bind' | 'search' | 'user' | 'groups';
  status: 'ok' | 'failed' | 'skipped';
  message?: string;
};

export type LdapTestResult = {
  ok: boolean;
  message: string;
  steps: LdapTestStep[];
  serverType?: 'ad' | 'generic';
  suggestedBaseDn?: string;
  certificate?: CertificateInfo;
  user?: { dn: string; username: string; email: string; name: string };
  groups?: string[];
  groupError?: string;
};

class LdapUserError extends Error {}

@Injectable()
export class LdapService {
  private readonly logger = new Logger('LDAP');

  constructor(
    @InjectKysely() private readonly db: KyselyDB,
    private readonly environmentService: EnvironmentService,
    private readonly workspaceAbility: WorkspaceAbilityFactory,
    private readonly userRepo: UserRepo,
    private readonly groupSync: GroupSyncService,
    private readonly signupService: SignupService,
    private readonly mfaService: MfaService,
    private readonly loginGuard: LoginGuardService,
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

  async list(user: User, workspace: Workspace) {
    this.assertAdmin(user, workspace);
    const rows = await this.db
      .selectFrom('authProviders')
      .selectAll()
      .where('workspaceId', '=', workspace.id)
      .where('type', '=', 'ldap')
      .orderBy('createdAt', 'asc')
      .execute();
    return {
      items: rows.map((row) => {
        const c = this.toConfig(row, false);
        return {
          id: c.id,
          name: c.name,
          url: c.url,
          bindDn: c.bindDn,
          hasBindPassword: !!row.ldapBindPassword,
          baseDn: c.baseDn,
          userSearchFilter: c.userSearchFilter,
          usernameAttribute: c.attributes.username,
          emailAttribute: c.attributes.email,
          nameAttribute: c.attributes.name,
          startTls: c.startTls,
          caCert: c.caCert,
          allowSignup: c.allowSignup,
          isEnabled: c.isEnabled,
          groups: c.groups,
        };
      }),
    };
  }

  async create(user: User, workspace: Workspace, dto: CreateLdapProviderDto) {
    this.assertAdmin(user, workspace);
    const cols = this.columns(dto, null);
    this.assertTransport(cols.ldapUrl, cols.ldapTlsEnabled);
    await this.groupSync.assertGroupsExist(workspace.id, dto.groups);
    await assertGroupConfigAssignable(this.db, workspace.id, user, this.groupsOf(cols));
    const row = await this.db
      .insertInto('authProviders')
      .values({
        workspaceId: workspace.id,
        type: 'ldap',
        creatorId: user.id,
        ...cols,
      } as any)
      .returning('id')
      .executeTakeFirst();
    this.auditProvider(AuditEvent.SSO_PROVIDER_CREATED, row.id, { name: dto.name, url: cols.ldapUrl });
    return { id: row.id };
  }

  async update(user: User, workspace: Workspace, dto: UpdateLdapProviderDto) {
    this.assertAdmin(user, workspace);
    const row = await this.findRow(workspace.id, dto.id);
    if (dto.isEnabled === false && row.isEnabled) {
      await this.assertNotLastEnforced(workspace, row.id);
    }
    const current = this.toConfig(row, false);
    const cols = this.columns(dto, current);
    if (!sameEndpoint(cols.ldapUrl, row.ldapUrl) || cols.ldapTlsCaCert !== current.caCert) {
      await assertMayMoveProvider(this.db, workspace.id, row.id, user);
    }
    if (
      row.ldapBindPassword &&
      !dto.bindPassword?.length &&
      !sameEndpoint(cols.ldapUrl, row.ldapUrl)
    ) {
      throw new BadRequestException(
        'The server address was changed. Enter the bind password again.',
      );
    }
    this.assertTransport(cols.ldapUrl, cols.ldapTlsEnabled);
    await this.groupSync.assertGroupsExist(workspace.id, dto.groups);
    await assertGroupConfigAssignable(this.db, workspace.id, user, this.groupsOf(cols));
    await this.db
      .updateTable('authProviders')
      .set({ ...cols, creatorId: user.id, updatedAt: new Date() } as any)
      .where('id', '=', row.id)
      .execute();
    this.auditProvider(AuditEvent.SSO_PROVIDER_UPDATED, row.id, {
      name: cols.name,
      url: cols.ldapUrl,
      groupSync: cols.groupSync,
      enabled: cols.isEnabled,
    });
  }

  async remove(user: User, workspace: Workspace, id: string) {
    this.assertAdmin(user, workspace);
    const row = await this.findRow(workspace.id, id);
    if (row.isEnabled) await this.assertNotLastEnforced(workspace, row.id);
    await this.db.deleteFrom('authProviders').where('id', '=', row.id).execute();
    this.auditProvider(AuditEvent.SSO_PROVIDER_DELETED, row.id, { name: row.name });
  }

  private auditProvider(event: any, id: string, after: Record<string, unknown>) {
    this.auditService.log({
      event,
      resourceType: AuditResource.SSO_PROVIDER,
      resourceId: id,
      changes: { after },
      metadata: { type: 'ldap' },
    });
  }

  /** Tests a saved provider. */
  async test(user: User, workspace: Workspace, id: string, username?: string) {
    this.assertAdmin(user, workspace);
    const cfg = this.toConfig(await this.findRow(workspace.id, id), true);
    return this.runTest(cfg, username);
  }

  /** Tests form values that have not been saved yet. */
  async testConfig(user: User, workspace: Workspace, dto: TestLdapConfigDto) {
    this.assertAdmin(user, workspace);
    const saved = dto.id
      ? this.toConfig(await this.findRow(workspace.id, dto.id), true)
      : null;
    if (
      saved?.bindPassword &&
      !dto.bindPassword?.length &&
      !sameEndpoint(dto.url, saved.url)
    ) {
      throw new BadRequestException(
        'The server address was changed. Enter the bind password again.',
      );
    }
    const cols = this.columns(dto, saved);
    const cfg = this.toConfig(
      { ...cols, id: dto.id, workspaceId: workspace.id, ldapBindPassword: null },
      false,
    );
    cfg.bindPassword = dto.bindPassword?.length
      ? dto.bindPassword
      : (saved?.bindPassword ?? '');
    return this.runTest(cfg, dto.username);
  }

  private async runTest(
    cfg: LdapConfig,
    username?: string,
  ): Promise<LdapTestResult> {
    if (!isSecureTransport(cfg.url, cfg.startTls)) {
      return { ok: false, message: NOT_SECURE, steps: [] };
    }
    const result: LdapTestResult = {
      ok: true,
      message: 'Connection and service account work.',
      steps: [],
    };
    const client = createLdapClient(cfg);
    let step: LdapTestStep['key'] = 'connect';
    const done = (status: LdapTestStep['status'], message?: string) =>
      result.steps.push({ key: step, status, message });
    const fail = (message: string) => {
      done('failed', message);
      result.ok = false;
      result.message = message;
    };
    try {
      await secureConnection(client, cfg);
      Object.assign(result, await this.readRootDse(client));
      result.certificate = peerCertificate(client);
      done('ok');

      step = 'bind';
      if (cfg.bindDn) await client.bind(cfg.bindDn, cfg.bindPassword);
      done(cfg.bindDn ? 'ok' : 'skipped');

      step = 'search';
      if (!cfg.baseDn) {
        done('skipped');
        return result;
      }
      await client.search(cfg.baseDn, { scope: 'base', attributes: ['1.1'] });
      done('ok');

      if (!username) return result;
      step = 'user';
      const entries = await this.searchUser(client, cfg, username);
      if (entries.length !== 1) {
        fail(
          entries.length === 0
            ? 'No user found with this name.'
            : 'More than one user matches. Make the search filter stricter.',
        );
        return result;
      }
      const e = entries[0];
      result.message = 'User found.';
      result.user = {
        dn: e.dn,
        username: e.username,
        email: e.email ?? e.principalName,
        name: e.name,
      };
      done('ok');

      step = 'groups';
      try {
        const found = await this.searchGroups(client, cfg, e);
        result.groups = found.map((g) => g.name ?? g.dn);
        done('ok');
      } catch (err: any) {
        result.groupError = explainLdapError(err, cfg);
        done('failed', result.groupError);
      }
      return result;
    } catch (err: any) {
      result.certificate ??= certificateInfo(err?.cert);
      fail(explainLdapError(err, cfg));
      return result;
    } finally {
      await closeLdapClient(client);
      this.auditService.log({
        event: asAuditEvent(LibredocAuditEvent.SSO_PROVIDER_TESTED),
        resourceType: AuditResource.SSO_PROVIDER,
        resourceId: cfg.id,
        metadata: {
          type: 'ldap',
          url: cfg.url,
          ok: result.ok,
          failedStep: result.steps.find((s) => s.status === 'failed')?.key,
          userLookup: !!username,
        },
      });
    }
  }

  /** Reads what the server says about itself. Some servers forbid this. */
  private async readRootDse(
    client: Client,
  ): Promise<Pick<LdapTestResult, 'serverType' | 'suggestedBaseDn'>> {
    try {
      const { searchEntries } = await client.search('', {
        scope: 'base',
        attributes: [
          'defaultNamingContext',
          'namingContexts',
          'supportedCapabilities',
        ],
      });
      const dse = searchEntries[0] ?? ({} as any);
      const capabilities = [dse.supportedCapabilities].flat().map(String);
      return {
        serverType: capabilities.includes(AD_CAPABILITY) ? 'ad' : 'generic',
        suggestedBaseDn:
          firstValue(dse.defaultNamingContext) ??
          firstValue(dse.namingContexts) ??
          undefined,
      };
    } catch (err: any) {
      if (isLdapResultError(err)) return {};
      throw err;
    }
  }

  async login(
    workspace: Workspace,
    providerId: string,
    loginName: string,
    password: string,
    res: FastifyReply,
  ) {
    // The lock must see the same name as the search, or DOMAIN prefixes would bypass it
    const username = normaliseLoginName(loginName);
    const row = await this.db
      .selectFrom('authProviders')
      .selectAll()
      .where('id', '=', providerId)
      .where('workspaceId', '=', workspace.id)
      .where('type', '=', 'ldap')
      .where('isEnabled', '=', true)
      .executeTakeFirst();
    if (!row) throw new NotFoundException('Sign-in provider not found');
    const cfg = this.toConfig(row, true);
    if (!isSecureTransport(cfg.url, cfg.startTls)) {
      throw new BadRequestException(NOT_SECURE);
    }

    const lockId = lockIdFor(null, `ldap:${providerId}:${username}`, this.appSecret);
    await this.loginGuard.assertNotLocked(workspace.id, lockId);

    if (!password || !username.trim()) {
      throw new UnauthorizedException('Username or password is wrong.');
    }

    let entry: LdapEntry;
    let dirGroups: DirGroup[] | null;
    try {
      ({ entry, groups: dirGroups } = await this.authenticate(
        cfg,
        username,
        password,
      ));
    } catch (err: any) {
      if (err instanceof UnauthorizedException) {
        await this.mfaService.failLogin(
          workspace.id,
          null,
          lockId,
          'ldap_invalid_credentials',
        );
        throw err;
      }
      this.logger.warn(`LDAP sign-in failed: ${explainLdapError(err, cfg)}`);
      throw new BadRequestException(
        'The directory server could not be reached. Please try again later.',
      );
    }

    if (cfg.groups.requiredGroup) {
      if (!dirGroups || !passesRequiredGroup(cfg.groups, dirGroups)) {
        await this.mfaService.failLogin(
          workspace.id,
          null,
          lockId,
          'ldap_not_in_required_group',
        );
        throw new ForbiddenException(
          'You are not allowed to sign in with this directory.',
        );
      }
    }

    let user: User;
    try {
      user = await this.resolveUser(workspace, cfg, entry);
    } catch (err: any) {
      if (err instanceof LdapUserError) {
        throw new BadRequestException(err.message);
      }
      throw err;
    }

    await this.loginGuard.assertNotLocked(workspace.id, lockId);
    await this.loginGuard.registerSuccess(workspace.id, lockId);

    if (cfg.groups.sync && dirGroups) {
      try {
        await this.groupSync.sync(user, workspace.id, cfg.groups, dirGroups, 'LDAP');
      } catch (err: any) {
        this.logger.error(`Group sync failed: ${err?.message ?? err}`);
      }
    }

    const mfa = await this.mfaService.startSecondFactor(user.id, workspace, res);
    if (mfa?.userHasMfa) return { userHasMfa: true };
    if (mfa?.requiresMfaSetup) return { requiresMfaSetup: true };

    const authToken = await this.mfaService.createLoginSession(user, 'ldap');
    res.setCookie('authToken', authToken, {
      httpOnly: true,
      sameSite: 'lax',
      path: '/',
      expires: this.environmentService.getCookieExpiresIn(),
      secure: this.environmentService.isHttps(),
    });
    return {};
  }

  private async authenticate(
    cfg: LdapConfig,
    username: string,
    password: string,
  ): Promise<{ entry: LdapEntry; groups: DirGroup[] | null }> {
    const client = createLdapClient(cfg);
    try {
      await this.connect(client, cfg);
      const entries = await this.searchUser(client, cfg, username);
      if (entries.length !== 1) {
        throw new UnauthorizedException('Username or password is wrong.');
      }
      const entry = entries[0];

      let groups: DirGroup[] | null = null;
      if (cfg.groups.sync || cfg.groups.requiredGroup) {
        try {
          groups = await this.searchGroups(client, cfg, entry);
        } catch (err: any) {
          if (cfg.groups.requiredGroup) throw err;
          this.logger.error(`Group lookup failed: ${explainLdapError(err, cfg)}`);
        }
      }

      try {
        await client.bind(entry.dn, password);
      } catch (err: any) {
        if (isInvalidCredentials(err)) {
          throw new UnauthorizedException('Username or password is wrong.');
        }
        throw err;
      }
      return { entry, groups };
    } finally {
      await closeLdapClient(client);
    }
  }

  private async connect(client: Client, cfg: LdapConfig) {
    await secureConnection(client, cfg);
    if (cfg.bindDn) await client.bind(cfg.bindDn, cfg.bindPassword);
  }

  private async searchUser(client: Client, cfg: LdapConfig, username: string) {
    const a = cfg.attributes;
    const { searchEntries } = await client
      .search(cfg.baseDn, {
        scope: 'sub',
        filter: buildLdapFilter(
          cfg.userSearchFilter,
          normaliseLoginName(username),
        ),
        attributes: [
          a.username,
          a.email,
          a.name,
          'entryUUID',
          'objectGUID',
          'userPrincipalName',
        ],
        explicitBufferAttributes: ['objectGUID'],
        sizeLimit: 2,
        timeLimit: 8,
      })
      .catch((err: any) => {
        if (/size ?limit/i.test(err?.message ?? '')) {
          return { searchEntries: [{}, {}] as any[] };
        }
        throw err;
      });
    return searchEntries.map(
      (e: any): LdapEntry => ({
        subject: e.dn ? ldapSubject(e) : '',
        dn: e.dn,
        username: firstValue(e[a.username]),
        email: firstValue(e[a.email])?.toLowerCase() ?? null,
        name: firstValue(e[a.name]),
        principalName: Buffer.isBuffer(e.objectGUID)
          ? (firstValue(e.userPrincipalName)?.toLowerCase() ?? null)
          : null,
      }),
    );
  }

  private async searchGroups(
    client: Client,
    cfg: LdapConfig,
    entry: LdapEntry,
  ): Promise<DirGroup[]> {
    const g = cfg.groups;
    const { searchEntries } = await client.search(g.baseDn || cfg.baseDn, {
      scope: 'sub',
      filter: buildGroupFilter(g.filter, entry.dn, entry.username ?? ''),
      attributes: [g.nameAttribute],
      paged: { pageSize: 500 },
      sizeLimit: 5000,
      timeLimit: 15,
    });
    return searchEntries.map((e: any) => ({
      dn: String(e.dn),
      name: firstValue(e[g.nameAttribute]),
    }));
  }

  private async resolveUser(
    workspace: Workspace,
    cfg: LdapConfig,
    entry: LdapEntry,
  ) {
    const account = await this.db
      .selectFrom('authAccounts')
      .select('userId')
      .where('authProviderId', '=', cfg.id)
      .where('providerUserId', '=', entry.subject)
      .where('workspaceId', '=', workspace.id)
      .executeTakeFirst();
    if (account) {
      const user = await this.userRepo.findById(account.userId, workspace.id);
      if (!user || isUserDisabled(user)) {
        throw new LdapUserError('This account is deactivated.');
      }
      await this.refreshProfile(user, entry);
      return user;
    }

    const email =
      entry.email ??
      (EMAIL_RE.test(entry.principalName ?? '') ? entry.principalName : null);
    if (!email) {
      throw new LdapUserError(
        'The directory entry has no email address. Ask an admin.',
      );
    }

    const existing = await this.userRepo.findByEmail(email, workspace.id);
    if (existing) {
      // A principal name is no proof of owning the address
      if (!entry.email) {
        throw new LdapUserError(
          'The directory entry has no email address. Ask an admin.',
        );
      }
      if (isUserDisabled(existing)) {
        throw new LdapUserError('This account is deactivated.');
      }
      if (hasUnprovenEmail(existing)) {
        throw new LdapUserError(
          'An account with this email exists, but the address was never confirmed. Ask an admin.',
        );
      }
      if (!(await providerMayLink(this.db, workspace.id, cfg.id, existing))) {
        throw new LdapUserError(
          'This account has more rights than the person who set up this sign-in. An owner must save the provider settings once.',
        );
      }
      await this.insertLink(existing.id, workspace.id, cfg.id, entry.subject);
      return existing;
    }

    if (!cfg.allowSignup) {
      throw new LdapUserError(
        'No account found. Ask an admin for an invitation.',
      );
    }

    return executeTx(this.db, async (trx) => {
      const user = await this.signupService.signup(
        {
          name: (entry.name || entry.username || email.split('@')[0]).slice(
            0,
            50,
          ),
          email,
          password: randomBytes(48).toString('base64url') + 'Aa1!',
        },
        workspace.id,
        trx,
      );
      await trx
        .updateTable('users')
        .set({ hasGeneratedPassword: true, emailVerifiedAt: new Date() })
        .where('id', '=', user.id)
        .execute();
      await this.insertLink(user.id, workspace.id, cfg.id, entry.subject, trx);
      return user;
    });
  }

  private async refreshProfile(user: User, entry: LdapEntry) {
    const name = entry.name?.slice(0, 50);
    if (name && name !== user.name) {
      await this.db
        .updateTable('users')
        .set({ name })
        .where('id', '=', user.id)
        .execute();
    }
  }

  private insertLink(
    userId: string,
    workspaceId: string,
    providerId: string,
    subject: string,
    trx?: any,
  ) {
    return (trx ?? this.db)
      .insertInto('authAccounts')
      .values({
        userId,
        workspaceId,
        authProviderId: providerId,
        providerUserId: subject,
      })
      .onConflict((oc: any) =>
        oc.columns(['userId', 'authProviderId']).doUpdateSet({
          providerUserId: subject,
          updatedAt: new Date(),
        }),
      )
      .execute();
  }

  private assertTransport(url: string, startTls: boolean) {
    if (!isSecureTransport(url, startTls)) {
      throw new BadRequestException(NOT_SECURE);
    }
  }

  private checkedCa(caCert: string | null) {
    try {
      return normaliseCaBundle(caCert);
    } catch (err: any) {
      throw new BadRequestException(err.message);
    }
  }

  private async findRow(workspaceId: string, id: string) {
    const row = await this.db
      .selectFrom('authProviders')
      .selectAll()
      .where('id', '=', id)
      .where('workspaceId', '=', workspaceId)
      .where('type', '=', 'ldap')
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

  private columns(dto: LdapProviderFieldsDto, current: LdapConfig | null) {
    const pick = <T>(v: T | undefined, fallback: T) =>
      v === undefined ? fallback : v;
    const attrs: LdapAttributeMap = {
      username:
        pick(
          dto.usernameAttribute,
          current?.attributes.username ?? DEFAULT_LDAP_ATTRIBUTES.username,
        ) || DEFAULT_LDAP_ATTRIBUTES.username,
      email:
        pick(
          dto.emailAttribute,
          current?.attributes.email ?? DEFAULT_LDAP_ATTRIBUTES.email,
        ) || DEFAULT_LDAP_ATTRIBUTES.email,
      name:
        pick(
          dto.nameAttribute,
          current?.attributes.name ?? DEFAULT_LDAP_ATTRIBUTES.name,
        ) || DEFAULT_LDAP_ATTRIBUTES.name,
    };
    const password = dto.bindPassword?.length ? dto.bindPassword : null;
    const url = pick(dto.url, current?.url ?? '');
    const startTls = url.toLowerCase().startsWith('ldaps://')
      ? true
      : pick(dto.startTls, current?.startTls ?? false);

    const prev = current?.groups ?? DEFAULT_GROUP_CONFIG;
    const g = dto.groups ?? {};
    const groups = normalizeGroupConfig(
      {
        baseDn: pick(g.baseDn, prev.baseDn),
        filter: pick(g.filter, prev.filter),
        nameAttribute: pick(g.nameAttribute, prev.nameAttribute),
        createGroups: pick(g.createGroups, prev.createGroups),
        prefix: pick(g.prefix, prev.prefix),
        mappings: pick(g.mappings, prev.mappings),
        defaultGroupIds: pick(g.defaultGroupIds, prev.defaultGroupIds),
        requiredGroup: pick(g.requiredGroup, prev.requiredGroup),
      },
      pick(g.sync, prev.sync),
    );

    return {
      name: pick(dto.name, current?.name ?? ''),
      ldapUrl: url,
      ldapBindDn: pick(dto.bindDn, current?.bindDn ?? null) || null,
      ...(password
        ? { ldapBindPassword: encryptSecret(password, this.appSecret, PURPOSE_BIND) }
        : {}),
      ldapBaseDn: pick(dto.baseDn, current?.baseDn ?? ''),
      ldapUserSearchFilter:
        pick(
          dto.userSearchFilter,
          current?.userSearchFilter ?? DEFAULT_LDAP_FILTER,
        ) || DEFAULT_LDAP_FILTER,
      ldapUserAttributes: JSON.stringify(attrs),
      ldapTlsEnabled: startTls,
      ldapTlsCaCert:
        dto.caCert === undefined
          ? (current?.caCert ?? null)
          : this.checkedCa(dto.caCert),
      allowSignup: pick(dto.allowSignup, current?.allowSignup ?? false),
      isEnabled: pick(dto.isEnabled, current?.isEnabled ?? true),
      groupSync: groups.sync,
      ldapConfig: JSON.stringify({ groups: { ...groups, sync: undefined } }),
    };
  }

  private groupsOf(cols: { ldapConfig: string; groupSync: boolean }) {
    return normalizeGroupConfig(JSON.parse(cols.ldapConfig).groups, cols.groupSync);
  }

  private toConfig(row: any, withSecret: boolean): LdapConfig {
    const attrs =
      typeof row.ldapUserAttributes === 'string'
        ? JSON.parse(row.ldapUserAttributes)
        : (row.ldapUserAttributes ?? {});
    const raw =
      typeof row.ldapConfig === 'string'
        ? JSON.parse(row.ldapConfig)
        : (row.ldapConfig ?? {});
    return {
      id: row.id,
      workspaceId: row.workspaceId,
      name: row.name,
      url: row.ldapUrl ?? '',
      bindDn: row.ldapBindDn ?? null,
      bindPassword:
        withSecret && row.ldapBindPassword
          ? decryptSecret(row.ldapBindPassword, this.appSecret, PURPOSE_BIND)
          : '',
      baseDn: row.ldapBaseDn ?? '',
      userSearchFilter: row.ldapUserSearchFilter || DEFAULT_LDAP_FILTER,
      attributes: { ...DEFAULT_LDAP_ATTRIBUTES, ...attrs },
      startTls: !!row.ldapTlsEnabled,
      caCert: row.ldapTlsCaCert ?? null,
      allowSignup: row.allowSignup,
      isEnabled: row.isEnabled,
      groups: normalizeGroupConfig(raw?.groups, row.groupSync === true),
    };
  }
}
