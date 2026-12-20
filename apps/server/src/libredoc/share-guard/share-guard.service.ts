// LibreDoc (AGPL-3.0). Derived from LT4-Docs (https://github.com/Lolotron4/LT4-Docs_a_Docmost-Fork, AGPL-3.0).
import {
  BadRequestException,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { InjectKysely } from 'nestjs-kysely';
import { sql } from 'kysely';
import { RedisService } from '@nestjs-labs/nestjs-ioredis';
import type Redis from 'ioredis';
import { validate as isValidUUID } from 'uuid';
import { FastifyReply, FastifyRequest } from 'fastify';
import { KyselyDB } from '@docmost/db/types/kysely.types';
import { ShareRepo } from '@docmost/db/repos/share/share.repo';
import { PageRepo } from '@docmost/db/repos/page/page.repo';
import { Share, User, Workspace } from '@docmost/db/types/entity.types';
import { comparePasswordHash, hashPassword } from '../../common/helpers/utils';
import { EnvironmentService } from '../../integrations/environment/environment.service';
import {
  AUDIT_SERVICE,
  IAuditService,
} from '../../integrations/audit/audit.service';
import { AuditEvent, AuditResource } from '../../common/events/audit-events';
import { PageAccessService } from '../../core/page/page-access/page-access.service';
import { libredocDb } from '../database/types';
import {
  SHARE_EXPIRED,
  SHARE_PASSWORD_INVALID,
  SHARE_PASSWORD_REQUIRED,
  checkPasswordStrength,
  maxExpiryDays,
  parseExpiry,
  signUnlock,
  unlockCookieName,
  unlockExpiry,
  verifyUnlock,
} from './share-guard.util';

const FAIL_LIMIT = 30;
const FAIL_WINDOW_MS = 15 * 60_000;

export type ProtectedShare = {
  shareId: string;
  expiresAt: Date | null;
  passwordHash: string | null;
};

export type ShareGuardSettings = {
  expiresAt: string | null;
  hasPassword: boolean;
  maxExpiryDays: number;
};

@Injectable()
export class ShareGuardService {
  private readonly logger = new Logger(ShareGuardService.name);

  constructor(
    @InjectKysely() private readonly db: KyselyDB,
    private readonly shareRepo: ShareRepo,
    private readonly pageRepo: PageRepo,
    private readonly pageAccess: PageAccessService,
    private readonly redisService: RedisService,
    private readonly environmentService: EnvironmentService,
    @Inject(AUDIT_SERVICE) private readonly auditService: IAuditService,
  ) {}

  private get redis(): Redis {
    return this.redisService.getOrThrow();
  }

  private get appSecret() {
    return this.environmentService.getAppSecret();
  }

  async findProtectedSharesFor(
    pageIdOrSlug: string,
    workspaceId: string,
  ): Promise<ProtectedShare[]> {
    const start = isValidUUID(pageIdOrSlug)
      ? sql`p.id = ${pageIdOrSlug}::uuid`
      : sql`p.slug_id = ${pageIdOrSlug}`;
    const rows = await sql<{
      shareId: string;
      expiresAt: Date | null;
      passwordHash: string | null;
    }>`
      WITH RECURSIVE anc AS (
        SELECT p.id, p.parent_page_id, 0 AS level
        FROM pages p
        WHERE ${start} AND p.deleted_at IS NULL AND p.workspace_id = ${workspaceId}::uuid
        UNION ALL
        SELECT p.id, p.parent_page_id, a.level + 1
        FROM pages p
        JOIN anc a ON a.parent_page_id = p.id
        WHERE p.deleted_at IS NULL AND a.level < 25
      )
      SELECT s.id AS "shareId", ss.expires_at AS "expiresAt", ss.password_hash AS "passwordHash"
      FROM anc a
      JOIN shares s ON s.page_id = a.id AND s.workspace_id = ${workspaceId}::uuid
      JOIN libredoc_share_settings ss ON ss.share_id = s.id
      WHERE a.level = 0 OR s.include_sub_pages = true
    `.execute(this.db);
    return rows.rows;
  }

  assertAccess(
    shares: ProtectedShare[],
    cookies: Record<string, unknown> | undefined,
    now = new Date(),
  ) {
    const expired = shares.find(
      (s) => s.expiresAt && new Date(s.expiresAt).getTime() <= now.getTime(),
    );
    if (expired) {
      throw new HttpException(
        {
          statusCode: HttpStatus.GONE,
          code: SHARE_EXPIRED,
          message: 'This public link has expired.',
        },
        HttpStatus.GONE,
      );
    }
    const locked = shares.find(
      (s) =>
        s.passwordHash &&
        !verifyUnlock(
          this.appSecret,
          s.shareId,
          s.passwordHash,
          cookies?.[unlockCookieName(s.shareId)],
          now.getTime(),
        ),
    );
    if (locked) {
      throw new HttpException(
        {
          statusCode: HttpStatus.FORBIDDEN,
          code: SHARE_PASSWORD_REQUIRED,
          shareId: locked.shareId,
          message: 'This public link is protected by a password.',
        },
        HttpStatus.FORBIDDEN,
      );
    }
  }

  async isRestricted(pageIdOrSlug: string, workspaceId: string): Promise<boolean> {
    try {
      return (await this.findProtectedSharesFor(pageIdOrSlug, workspaceId)).length > 0;
    } catch (err) {
      this.logger.warn(`Share check failed: ${(err as any)?.message ?? err}`);
      return true;
    }
  }

  async pageIdOfAttachment(fileId: string, workspaceId: string): Promise<string | null> {
    if (!isValidUUID(fileId)) return null;
    const row = await this.db
      .selectFrom('attachments')
      .select('pageId')
      .where('id', '=', fileId)
      .where('workspaceId', '=', workspaceId)
      .executeTakeFirst();
    return row?.pageId ?? null;
  }

  async unlock(
    workspace: Workspace,
    shareRef: string,
    password: string,
    req: FastifyRequest,
    res: FastifyReply,
  ) {
    const share = await this.shareRepo.findById(shareRef);
    if (!share || share.workspaceId !== workspace.id) {
      throw new NotFoundException('Share not found');
    }
    const settings = await this.rowFor(share.id);
    const now = new Date();
    if (settings?.expiresAt && new Date(settings.expiresAt).getTime() <= now.getTime()) {
      throw new HttpException(
        { statusCode: HttpStatus.GONE, code: SHARE_EXPIRED, message: 'This public link has expired.' },
        HttpStatus.GONE,
      );
    }
    if (!settings?.passwordHash) return { ok: true };

    await this.assertNotLocked(share.id);
    const valid = await comparePasswordHash(password, settings.passwordHash).catch(() => false);
    if (!valid) {
      await this.registerFailure(share.id);
      this.auditService.logWithContext(
        {
          event: AuditEvent.SHARE_UNLOCK_FAILED,
          resourceType: AuditResource.SHARE,
          resourceId: share.id,
          spaceId: share.spaceId,
        },
        {
          workspaceId: workspace.id,
          ipAddress: req.ip,
          userAgent: String(req.headers['user-agent'] ?? '').slice(0, 500),
        },
      );
      throw new HttpException(
        {
          statusCode: HttpStatus.FORBIDDEN,
          code: SHARE_PASSWORD_INVALID,
          message: 'The password is wrong.',
        },
        HttpStatus.FORBIDDEN,
      );
    }

    const exp = unlockExpiry(now.getTime(), settings.expiresAt ? new Date(settings.expiresAt) : null);
    res.setCookie(
      unlockCookieName(share.id),
      signUnlock(this.appSecret, share.id, settings.passwordHash, exp),
      {
        httpOnly: true,
        sameSite: 'lax',
        secure: this.environmentService.isHttps(),
        path: '/',
        expires: new Date(exp),
      },
    );
    return { ok: true };
  }

  private failKey(shareId: string) {
    return `libredoc:share:fail:${shareId}`;
  }

  private async assertNotLocked(shareId: string) {
    try {
      const failures = Number((await this.redis.get(this.failKey(shareId))) ?? 0);
      if (failures >= FAIL_LIMIT) {
        throw new HttpException(
          'Too many wrong passwords. Please try again later.',
          HttpStatus.TOO_MANY_REQUESTS,
        );
      }
    } catch (err) {
      if (err instanceof HttpException) throw err;
      this.logger.warn(`Lock state unavailable: ${(err as any)?.message ?? err}`);
    }
  }

  private async registerFailure(shareId: string) {
    try {
      const key = this.failKey(shareId);
      await this.redis.multi().incr(key).pexpire(key, FAIL_WINDOW_MS).exec();
    } catch (err) {
      this.logger.warn(`Failed attempt not counted: ${(err as any)?.message ?? err}`);
    }
  }

  private async rowFor(shareId: string) {
    return libredocDb(this.db)
      .selectFrom('libredocShareSettings')
      .select(['expiresAt', 'passwordHash'])
      .where('shareId', '=', shareId)
      .executeTakeFirst();
  }

  private async loadEditableShare(user: User, workspace: Workspace, shareRef: string): Promise<Share> {
    const share = await this.shareRepo.findById(shareRef);
    if (!share || share.workspaceId !== workspace.id) {
      throw new NotFoundException('Share not found');
    }
    const page = await this.pageRepo.findById(share.pageId);
    if (!page || page.deletedAt) throw new NotFoundException('Page not found');
    await this.pageAccess.validateCanEdit(page, user);
    return share;
  }

  async getSettings(user: User, workspace: Workspace, shareRef: string): Promise<ShareGuardSettings> {
    const share = await this.loadEditableShare(user, workspace, shareRef);
    const row = await this.rowFor(share.id);
    return {
      expiresAt: row?.expiresAt ? new Date(row.expiresAt).toISOString() : null,
      hasPassword: !!row?.passwordHash,
      maxExpiryDays: maxExpiryDays(),
    };
  }

  async update(
    user: User,
    workspace: Workspace,
    dto: { shareId: string; expiresAt?: string | null; password?: string | null },
  ): Promise<ShareGuardSettings> {
    const share = await this.loadEditableShare(user, workspace, dto.shareId);
    const current = await this.rowFor(share.id);

    let expiresAt: Date | null = current?.expiresAt ? new Date(current.expiresAt) : null;
    let expiryChanged = false;
    if (dto.expiresAt !== undefined) {
      if (dto.expiresAt === null || dto.expiresAt === '') {
        expiresAt = null;
      } else {
        try {
          expiresAt = parseExpiry(dto.expiresAt);
        } catch (err) {
          throw new BadRequestException((err as Error).message);
        }
      }
      expiryChanged = expiresAt?.getTime() !== (current?.expiresAt ? new Date(current.expiresAt).getTime() : undefined);
    }

    let passwordHash = current?.passwordHash ?? null;
    let passwordChange: 'set' | 'removed' | null = null;
    if (dto.password !== undefined) {
      if (dto.password === null || dto.password === '') {
        if (passwordHash) passwordChange = 'removed';
        passwordHash = null;
      } else {
        const problem = checkPasswordStrength(dto.password);
        if (problem) throw new BadRequestException(problem);
        passwordHash = await hashPassword(dto.password);
        passwordChange = 'set';
      }
    }

    if (!expiresAt && !passwordHash) {
      await libredocDb(this.db)
        .deleteFrom('libredocShareSettings')
        .where('shareId', '=', share.id)
        .execute();
    } else {
      await libredocDb(this.db)
        .insertInto('libredocShareSettings')
        .values({
          shareId: share.id,
          workspaceId: workspace.id,
          expiresAt,
          passwordHash,
        } as any)
        .onConflict((oc) =>
          oc.column('shareId').doUpdateSet({
            expiresAt: expiresAt as any,
            passwordHash,
            updatedAt: new Date() as any,
          }),
        )
        .execute();
    }

    if (expiryChanged || passwordChange) {
      this.auditService.log({
        event: AuditEvent.SHARE_UPDATED,
        resourceType: AuditResource.SHARE,
        resourceId: share.id,
        spaceId: share.spaceId,
        changes: {
          before: {
            expiresAt: current?.expiresAt ? new Date(current.expiresAt).toISOString() : null,
            hasPassword: !!current?.passwordHash,
          },
          after: {
            expiresAt: expiresAt ? expiresAt.toISOString() : null,
            hasPassword: !!passwordHash,
          },
        },
        metadata: { pageId: share.pageId, password: passwordChange },
      });
    }

    return {
      expiresAt: expiresAt ? expiresAt.toISOString() : null,
      hasPassword: !!passwordHash,
      maxExpiryDays: maxExpiryDays(),
    };
  }
}
