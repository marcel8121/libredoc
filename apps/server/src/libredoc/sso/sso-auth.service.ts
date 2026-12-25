// LibreDoc (AGPL-3.0). Derived from LT4-Docs (https://github.com/Lolotron4/LT4-Docs_a_Docmost-Fork, AGPL-3.0).
import {
  BadRequestException,
  Inject,
  Injectable,
  Logger,
} from '@nestjs/common';
import { InjectKysely } from 'nestjs-kysely';
import { FastifyReply, FastifyRequest } from 'fastify';
import { randomBytes } from 'node:crypto';
import * as oidc from 'openid-client';
import { KyselyDB } from '@docmost/db/types/kysely.types';
import { executeTx } from '@docmost/db/utils';
import { UserSessionRepo } from '@docmost/db/repos/session/user-session.repo';
import { isIdleExpired } from '../session/session-policy';
import { UserRepo } from '@docmost/db/repos/user/user.repo';
import { User, Workspace } from '@docmost/db/types/entity.types';
import { SignupService } from '../../core/auth/services/signup.service';
import { TokenService } from '../../core/auth/services/token.service';
import { JwtType } from '../../core/auth/dto/jwt-payload';
import { validateAllowedEmail } from '../../core/auth/auth.util';
import { EnvironmentService } from '../../integrations/environment/environment.service';
import {
  AUDIT_SERVICE,
  IAuditService,
} from '../../integrations/audit/audit.service';
import { AuditEvent, AuditResource } from '../../common/events/audit-events';
import { isUserDisabled } from '../../common/helpers';
import { MfaService } from '../mfa/mfa.service';
import { GroupSyncService } from '../directory/group-sync.service';
import { hasUnprovenEmail, providerMayLink } from '../directory/provider-trust';
import { passesRequiredGroup } from '../ldap/ldap.util';
import { SsoProviderConfig, SsoProviderService } from './sso-provider.service';
import {
  allowInsecureHttp,
  groupsFromClaims,
  openState,
  pickClientAuth,
  profileFromClaims,
  safeRedirect,
  sealState,
  SSO_STATE_COOKIE,
  SsoProfile,
  SsoState,
} from './sso.util';

export class SsoUserError extends Error {
  constructor(
    message: string,
    readonly reason: string = 'sso_denied',
  ) {
    super(message);
  }
}

type StartOptions = { mode: 'login' | 'link'; redirect?: string };

const CONFIG_TTL_MS = 10 * 60 * 1000;
const HTTP_TIMEOUT_S = 10;

@Injectable()
export class SsoAuthService {
  private readonly logger = new Logger('SSO');
  private readonly configCache = new Map<
    string,
    { key: string; config: oidc.Configuration; at: number }
  >();

  constructor(
    @InjectKysely() private readonly db: KyselyDB,
    private readonly providers: SsoProviderService,
    private readonly userRepo: UserRepo,
    private readonly signupService: SignupService,
    private readonly tokenService: TokenService,
    private readonly environmentService: EnvironmentService,
    private readonly mfaService: MfaService,
    private readonly groupSync: GroupSyncService,
    @Inject(AUDIT_SERVICE) private readonly auditService: IAuditService,
    private readonly userSessionRepo: UserSessionRepo,
  ) {}

  private get appSecret() {
    return this.environmentService.getAppSecret();
  }

  async start(
    workspace: Workspace,
    providerId: string,
    opts: StartOptions,
    res: FastifyReply,
  ): Promise<string> {
    const provider = await this.providers.getEnabledConfig(
      workspace.id,
      providerId,
    );
    const state = oidc.randomState();
    const nonce = oidc.randomNonce();
    const codeVerifier = oidc.randomPKCECodeVerifier();
    const config = await this.getConfig(provider);
    const url = oidc
      .buildAuthorizationUrl(config, {
        redirect_uri: this.providers.callbackUrl(provider.id),
        scope: provider.scopes,
        state,
        nonce,
        code_challenge: await oidc.calculatePKCECodeChallenge(codeVerifier),
        code_challenge_method: 'S256',
      })
      .toString();

    res.setCookie(
      SSO_STATE_COOKIE,
      sealState(
        {
          providerId: provider.id,
          state,
          nonce,
          codeVerifier,
          mode: opts.mode,
          redirect: safeRedirect(opts.redirect),
        },
        this.appSecret,
      ),
      {
        httpOnly: true,
        sameSite: 'lax',
        path: '/api/sso',
        maxAge: 10 * 60,
        secure: this.environmentService.isHttps(),
      },
    );
    return url;
  }

  async callback(
    workspace: Workspace,
    providerId: string,
    req: FastifyRequest,
    res: FastifyReply,
  ): Promise<string> {
    const sealed = req.cookies?.[SSO_STATE_COOKIE];
    res.clearCookie(SSO_STATE_COOKIE, { path: '/api/sso' });
    const st = sealed ? openState(sealed, this.appSecret) : null;

    const failTo = (mode: SsoState['mode'] | undefined, message: string) => {
      const error = `ssoError=${encodeURIComponent(message)}`;
      return mode === 'link'
        ? `/settings/account/profile?${error}`
        : `/login?${error}`;
    };

    if (!st || st.providerId !== providerId) {
      this.auditFailed(workspace.id, null, 'sso_state_invalid', providerId);
      return failTo(st?.mode, 'Sign-in expired. Please try again.');
    }

    const query = req.query as Record<string, string>;
    if (query.error || !query.code) {
      this.auditFailed(workspace.id, null, 'sso_cancelled', providerId);
      return failTo(st.mode, 'Sign-in was cancelled.');
    }
    if (query.state !== st.state) {
      this.auditFailed(workspace.id, null, 'sso_state_invalid', providerId);
      return failTo(st.mode, 'Sign-in expired. Please try again.');
    }

    try {
      const provider = await this.providers.getEnabledConfig(
        workspace.id,
        providerId,
      );
      const { profile, groups } = await this.fetchProfile(provider, req, st);

      if (st.mode === 'link') {
        await this.linkToCurrentUser(req, workspace, provider, profile);
        return '/settings/account/profile?ssoLinked=1';
      }

      if (
        provider.groups.requiredGroup &&
        !passesRequiredGroup(
          provider.groups,
          groups.map((g) => ({ dn: g, name: g })),
        )
      ) {
        throw new SsoUserError(
          'You are not allowed to sign in with this provider.',
          'sso_not_in_required_group',
        );
      }

      const user = await this.resolveUser(workspace, provider, profile);

      if (provider.groups.sync) {
        try {
          await this.groupSync.sync(
            user,
            workspace.id,
            provider.groups,
            groups.map((g) => ({ dn: g, name: g })),
            'OIDC',
          );
        } catch (err: any) {
          this.logger.error(`Group sync failed: ${err?.message ?? err}`);
        }
      }

      const mfa = await this.mfaService.startSecondFactor(
        user.id,
        workspace,
        res,
      );
      const redirectQuery = `?redirect=${encodeURIComponent(st.redirect)}`;
      if (mfa?.userHasMfa) return `/login/mfa${redirectQuery}`;
      if (mfa?.requiresMfaSetup) return `/login/mfa/setup${redirectQuery}`;

      const authToken = await this.mfaService.createLoginSession(user, 'sso');
      res.setCookie('authToken', authToken, {
        httpOnly: true,
        sameSite: 'lax',
        path: '/',
        expires: this.environmentService.getCookieExpiresIn(),
        secure: this.environmentService.isHttps(),
      });
      return st.redirect;
    } catch (err: any) {
      if (err instanceof SsoUserError || err instanceof BadRequestException) {
        this.auditFailed(
          workspace.id,
          null,
          err instanceof SsoUserError ? err.reason : 'sso_denied',
          providerId,
        );
        return failTo(st.mode, err.message);
      }
      this.logger.warn(`SSO callback failed: ${err?.message ?? err}`);
      this.auditFailed(workspace.id, null, 'sso_error', providerId);
      return failTo(st.mode, 'Sign-in with this provider failed.');
    }
  }

  private auditFailed(
    workspaceId: string,
    userId: string | null,
    reason: string,
    providerId: string,
  ) {
    this.auditService.logWithContext(
      {
        event: AuditEvent.USER_LOGIN_FAILED,
        resourceType: AuditResource.USER,
        resourceId: userId ?? undefined,
        metadata: { reason, providerId },
      },
      { workspaceId, actorId: userId ?? undefined },
    );
  }

  async listLinkedAccounts(user: User, workspace: Workspace) {
    const rows = await this.db
      .selectFrom('authAccounts')
      .innerJoin(
        'authProviders',
        'authProviders.id',
        'authAccounts.authProviderId',
      )
      .select([
        'authProviders.id as providerId',
        'authProviders.name as providerName',
        'authAccounts.createdAt',
      ])
      .where('authAccounts.userId', '=', user.id)
      .where('authAccounts.workspaceId', '=', workspace.id)
      .where('authProviders.type', '=', 'oidc')
      .execute();
    return { items: rows };
  }

  async unlink(user: User, workspace: Workspace, providerId: string) {
    const full = await this.userRepo.findById(user.id, workspace.id);
    const all = await this.db
      .selectFrom('authAccounts')
      .innerJoin('authProviders', 'authProviders.id', 'authAccounts.authProviderId')
      .select(['authAccounts.authProviderId', 'authProviders.type'])
      .where('authAccounts.userId', '=', user.id)
      .where('authAccounts.workspaceId', '=', workspace.id)
      .execute();
    if (!all.some((a) => a.authProviderId === providerId && a.type === 'oidc')) {
      throw new BadRequestException('Sign-in provider not found');
    }
    if (full?.hasGeneratedPassword && all.length <= 1) {
      throw new BadRequestException(
        'Set a password first, otherwise you can no longer sign in.',
      );
    }
    await this.db
      .deleteFrom('authAccounts')
      .where('userId', '=', user.id)
      .where('workspaceId', '=', workspace.id)
      .where('authProviderId', '=', providerId)
      .execute();
    this.auditService.log({
      event: AuditEvent.USER_UPDATED,
      resourceType: AuditResource.USER,
      resourceId: user.id,
      metadata: { action: 'sso_unlinked', providerId },
    });
  }

  private async getConfig(provider: SsoProviderConfig) {
    const key = `${provider.issuer}|${provider.clientId}|${provider.clientSecret}`;
    const cached = this.configCache.get(provider.id);
    if (cached && cached.key === key && Date.now() - cached.at < CONFIG_TTL_MS) {
      return cached.config;
    }
    const issuerUrl = new URL(provider.issuer);
    const discoveryOptions = {
      timeout: HTTP_TIMEOUT_S,
      ...(allowInsecureHttp() && issuerUrl.protocol === 'http:'
        ? { execute: [oidc.allowInsecureRequests] }
        : {}),
    };
    let config = await oidc.discovery(
      issuerUrl,
      provider.clientId,
      undefined,
      oidc.ClientSecretBasic(provider.clientSecret),
      discoveryOptions,
    );
    if (pickClientAuth(config.serverMetadata().token_endpoint_auth_methods_supported) === 'post') {
      config = await oidc.discovery(
        issuerUrl,
        provider.clientId,
        undefined,
        oidc.ClientSecretPost(provider.clientSecret),
        discoveryOptions,
      );
    }
    this.configCache.set(provider.id, { key, config, at: Date.now() });
    return config;
  }

  private async fetchProfile(
    provider: SsoProviderConfig,
    req: FastifyRequest,
    st: SsoState,
  ): Promise<{ profile: SsoProfile; groups: string[] }> {
    const query = req.query as Record<string, string>;
    const redirectUri = this.providers.callbackUrl(provider.id);
    const config = await this.getConfig(provider);
    const currentUrl = new URL(redirectUri);
    for (const [k, v] of Object.entries(query)) {
      currentUrl.searchParams.set(k, v);
    }
    const tokens = await oidc.authorizationCodeGrant(config, currentUrl, {
      pkceCodeVerifier: st.codeVerifier,
      expectedState: st.state,
      expectedNonce: st.nonce,
      idTokenExpected: true,
    });
    let claims: Record<string, any> = { ...tokens.claims() };
    const needGroups =
      (provider.groups.sync || !!provider.groups.requiredGroup) &&
      groupsFromClaims(claims, provider.groupClaim).length === 0;
    if (!claims.email || !claims.name || needGroups) {
      try {
        const info = await oidc.fetchUserInfo(
          config,
          tokens.access_token,
          claims.sub,
        );
        claims = { ...info, ...claims };
        if (claims.email_verified === undefined) {
          claims.email_verified = info.email_verified;
        }
      } catch (err: any) {
        this.logger.warn(`Profile could not be fetched, using the ID token only: ${err?.message ?? err}`);
      }
    }
    return {
      profile: profileFromClaims(claims),
      groups: groupsFromClaims(claims, provider.groupClaim),
    };
  }

  private async resolveUser(
    workspace: Workspace,
    provider: SsoProviderConfig,
    profile: SsoProfile,
  ): Promise<User> {
    const account = await this.db
      .selectFrom('authAccounts')
      .select('userId')
      .where('authProviderId', '=', provider.id)
      .where('providerUserId', '=', profile.subject)
      .where('workspaceId', '=', workspace.id)
      .executeTakeFirst();

    if (account) {
      const user = await this.userRepo.findById(account.userId, workspace.id);
      if (!user || isUserDisabled(user)) {
        throw new SsoUserError(
          'This account is deactivated.',
          'sso_account_disabled',
        );
      }
      return user;
    }

    if (!profile.email) {
      throw new SsoUserError(
        'The provider did not send an email address. Ask an admin.',
        'sso_no_email',
      );
    }
    this.assertAllowedDomain(profile.email, workspace);

    const existing = await this.userRepo.findByEmail(profile.email, workspace.id);
    if (existing) {
      if (!profile.emailVerified) {
        throw new SsoUserError(
          'An account with this email already exists. Sign in with your password and connect the provider in your profile.',
          'sso_email_unverified',
        );
      }
      if (isUserDisabled(existing)) {
        throw new SsoUserError(
          'This account is deactivated.',
          'sso_account_disabled',
        );
      }
      if (
        hasUnprovenEmail(existing) ||
        !(await providerMayLink(this.db, workspace.id, provider.id, existing))
      ) {
        throw new SsoUserError(
          'An account with this email already exists. Sign in with your password and connect the provider in your profile.',
          'sso_link_not_allowed',
        );
      }
      await this.insertLink(existing.id, workspace.id, provider.id, profile.subject);
      return existing;
    }

    if (!provider.allowSignup) {
      throw new SsoUserError(
        'No account found. Ask an admin for an invitation.',
        'sso_no_account',
      );
    }

    if (!profile.emailVerified && workspace.emailDomains?.length) {
      throw new SsoUserError(
        'The provider did not confirm your email address, which this workspace requires. Ask an admin.',
        'sso_email_unverified',
      );
    }

    return executeTx(this.db, async (trx) => {
      const user = await this.signupService.signup(
        {
          name: (profile.name || profile.email.split('@')[0]).slice(0, 50),
          email: profile.email,
          password: randomBytes(48).toString('base64url') + 'Aa1!',
        },
        workspace.id,
        trx,
      );
      await trx
        .updateTable('users')
        .set({
          hasGeneratedPassword: true,
          ...(profile.emailVerified ? { emailVerifiedAt: new Date() } : {}),
        })
        .where('id', '=', user.id)
        .execute();
      await this.insertLink(user.id, workspace.id, provider.id, profile.subject, trx);
      return user;
    });
  }

  private assertAllowedDomain(email: string, workspace: Workspace) {
    try {
      validateAllowedEmail(email, workspace);
    } catch {
      throw new SsoUserError(
        'Your email domain is not allowed in this workspace.',
        'sso_domain_not_allowed',
      );
    }
  }

  private async linkToCurrentUser(
    req: FastifyRequest,
    workspace: Workspace,
    provider: SsoProviderConfig,
    profile: SsoProfile,
  ) {
    const token = req.cookies?.authToken;
    let payload: { sub: string; workspaceId: string; sessionId?: string };
    try {
      payload = await this.tokenService.verifyJwt(token, JwtType.ACCESS);
    } catch {
      throw new SsoUserError('Please sign in again and retry.');
    }
    if (payload.workspaceId !== workspace.id || !(await this.isSignedIn(payload))) {
      throw new SsoUserError('Please sign in again and retry.');
    }

    const taken = await this.db
      .selectFrom('authAccounts')
      .select('userId')
      .where('authProviderId', '=', provider.id)
      .where('providerUserId', '=', profile.subject)
      .executeTakeFirst();
    if (taken && taken.userId !== payload.sub) {
      throw new SsoUserError(
        'This account is already connected to another user.',
      );
    }
    if (taken) return;

    await this.db
      .deleteFrom('authAccounts')
      .where('userId', '=', payload.sub)
      .where('authProviderId', '=', provider.id)
      .execute();
    await this.insertLink(payload.sub, workspace.id, provider.id, profile.subject);
    this.auditService.logWithContext(
      {
        event: AuditEvent.USER_UPDATED,
        resourceType: AuditResource.USER,
        resourceId: payload.sub,
        metadata: { action: 'sso_linked', providerId: provider.id },
      },
      { workspaceId: workspace.id, actorId: payload.sub },
    );
  }

  private async isSignedIn(payload: { sub: string; workspaceId: string; sessionId?: string }) {
    const session = payload.sessionId
      ? await this.userSessionRepo.findActiveById(payload.sessionId)
      : undefined;
    if (!session || session.userId !== payload.sub || isIdleExpired(session)) return false;
    const user = await this.userRepo.findById(payload.sub, payload.workspaceId);
    return !!user && !isUserDisabled(user);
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
}
