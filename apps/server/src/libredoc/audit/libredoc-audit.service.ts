// LibreDoc (AGPL-3.0). Derived from LT4-Docs (https://github.com/Lolotron4/LT4-Docs_a_Docmost-Fork, AGPL-3.0).
import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { InjectKysely } from 'nestjs-kysely';
import { ClsService } from 'nestjs-cls';
import { sql } from 'kysely';
import { isIP } from 'node:net';
import { KyselyDB } from '@docmost/db/types/kysely.types';
import {
  AuditLogContext,
  IAuditService,
} from '../../integrations/audit/audit.service';
import { ActorType, AuditLogPayload } from '../../common/events/audit-events';
import {
  AUDIT_CONTEXT_KEY,
  AuditContext,
} from '../../common/middlewares/audit-context.middleware';

export const DEFAULT_AUDIT_RETENTION_DAYS = 365;
export const ALLOWED_AUDIT_RETENTION_DAYS = [30, 90, 180, 365, 730, 1825];
const CLEANUP_INTERVAL_MS = 6 * 60 * 60 * 1000;

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isUuid = (v: unknown): v is string =>
  typeof v === 'string' && UUID_RE.test(v);

@Injectable()
export class LibredocAuditService
  implements IAuditService, OnModuleInit, OnModuleDestroy
{
  private readonly logger = new Logger('Audit');
  private timer?: NodeJS.Timeout;

  constructor(
    @InjectKysely() private readonly db: KyselyDB,
    private readonly cls: ClsService,
  ) {}

  onModuleInit() {
    this.timer = setInterval(() => void this.cleanup(), CLEANUP_INTERVAL_MS);
    this.timer.unref?.();
    setTimeout(() => void this.cleanup(), 60_000).unref?.();
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  private context(): AuditContext | undefined {
    try {
      return this.cls.isActive()
        ? this.cls.get<AuditContext>(AUDIT_CONTEXT_KEY)
        : undefined;
    } catch {
      return undefined;
    }
  }

  private async resolveWorkspaceId(
    ctx: Partial<AuditLogContext> | undefined,
    actorId?: string | null,
    payloads: AuditLogPayload[] = [],
  ) {
    if (ctx?.workspaceId) return ctx.workspaceId;
    const userId =
      actorId ??
      payloads.find((p) => p.resourceType === 'user' && isUuid(p.resourceId))
        ?.resourceId;
    if (!userId) return null;
    const row = await this.db
      .selectFrom('users')
      .select('workspaceId')
      .where('id', '=', userId)
      .executeTakeFirst();
    return row?.workspaceId ?? null;
  }

  private async write(
    payloads: AuditLogPayload[],
    ctx: Partial<AuditLogContext> & { actorType?: ActorType },
  ) {
    if (payloads.length === 0) return;
    try {
      const actorId = ctx.actorId ?? null;
      const workspaceId = await this.resolveWorkspaceId(ctx, actorId, payloads);
      if (!workspaceId) return;
      const ip =
        ctx.ipAddress && isIP(ctx.ipAddress.replace(/^::ffff:/, ''))
          ? ctx.ipAddress
          : null;
      await this.db
        .insertInto('audit')
        .values(
          payloads.map((p) => ({
            workspaceId,
            actorId,
            actorType: ctx.actorType ?? (actorId ? 'user' : 'system'),
            event: p.event,
            resourceType: p.resourceType,
            resourceId: isUuid(p.resourceId) ? p.resourceId : null,
            spaceId: isUuid(p.spaceId) ? p.spaceId : null,
            changes: p.changes ? (p.changes as any) : null,
            metadata: p.metadata ? (p.metadata as any) : null,
            ipAddress: ip,
            userAgent: ctx.userAgent?.slice(0, 500) ?? null,
          })),
        )
        .execute();
    } catch (err) {
      this.logger.error(`Audit entry could not be written: ${err}`);
    }
  }

  log(payload: AuditLogPayload): void {
    const ctx = this.context();
    void this.write([payload], { ...(ctx ?? {}) } as any);
  }

  logWithContext(payload: AuditLogPayload, context: AuditLogContext): void {
    const ctx = this.context();
    void this.write([payload], {
      ipAddress: ctx?.ipAddress ?? undefined,
      userAgent: ctx?.userAgent ?? undefined,
      ...context,
    });
  }

  logBatchWithContext(
    payloads: AuditLogPayload[],
    context: AuditLogContext,
  ): void {
    const ctx = this.context();
    void this.write(payloads, {
      ipAddress: ctx?.ipAddress ?? undefined,
      userAgent: ctx?.userAgent ?? undefined,
      ...context,
    });
  }

  setActorId(actorId: string): void {
    const ctx = this.context();
    if (ctx) ctx.actorId = actorId;
  }

  setActorType(actorType: ActorType): void {
    const ctx = this.context();
    if (ctx) ctx.actorType = actorType;
  }

  async updateRetention(
    workspaceId: string,
    retentionDays: number,
  ): Promise<void> {
    await this.db
      .updateTable('workspaces')
      .set({ auditRetentionDays: retentionDays } as any)
      .where('id', '=', workspaceId)
      .execute();
  }

  async cleanup(): Promise<void> {
    try {
      const res = await sql`
        delete from audit a using workspaces w
        where a.workspace_id = w.id
          and a.created_at < now() - make_interval(days => coalesce(w.audit_retention_days, ${DEFAULT_AUDIT_RETENTION_DAYS})::int)
      `.execute(this.db);
      const n = Number(res.numAffectedRows ?? 0);
      if (n) this.logger.log(`${n} expired audit entries deleted`);
    } catch (err) {
      this.logger.error(`Audit cleanup failed: ${err}`);
    }
  }
}
