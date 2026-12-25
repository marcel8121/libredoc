import { BadRequestException, ForbiddenException, Inject, Injectable } from '@nestjs/common';
import { User, Workspace } from '@docmost/db/types/entity.types';
import { EnvironmentService } from '../../integrations/environment/environment.service';
import { MailService } from '../../integrations/mail/mail.service';
import { AUDIT_SERVICE, IAuditService } from '../../integrations/audit/audit.service';
import { AuditResource } from '../../common/events/audit-events';
import { hasPermission } from '../roles/role-store';
import { LibredocAuditEvent, asAuditEvent } from '../audit/libredoc-audit-events';
import { WindowLimiter } from '../common/window-limiter';
import { sameEndpoint } from '../common/endpoint';
import { SystemSettingsStore } from '../system-settings/system-settings.store';
import { MailStatus, clean } from './mail-status';
import { MailConfigService, SavedMailSettings } from './mail-config.service';
import type { MailEncryption, UpdateMailSettingsDto } from './mail.dto';

export type MailFailure = 'auth' | 'connection' | 'certificate' | 'encryption' | 'address';

export type TestMailResult =
  | { sent: true }
  | { sent: false; reason: 'not-configured' | 'recipient-blocked' | 'failed'; hint?: MailFailure; error?: string };

export interface MailSettingsForm {
  host: string;
  port: number | null;
  encryption: MailEncryption;
  username: string;
  fromAddress: string;
  fromName: string;
  hasPassword: boolean;
}

export type MailSettingsView = MailStatus & { managedByServer: boolean; settings: MailSettingsForm };

export const TEST_MAIL_RATE = 5;

/** One line, limited, without control characters. */
export function shortError(err: unknown, secrets: (string | null | undefined)[] = []): string {
  let raw = err instanceof Error ? err.message : String(err ?? '');
  for (const secret of secrets) {
    if (!secret) continue;
    for (const variant of [secret, Buffer.from(secret).toString('base64')]) {
      raw = raw.split(variant).join('***');
    }
  }
  return raw.replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, 300);
}

export function classifyMailError(err: any): MailFailure | undefined {
  const code = String(err?.code ?? '');
  const text = `${code} ${err?.message ?? ''}`;
  if (code === 'EAUTH') return 'auth';
  if (/CERT|SELF_SIGNED|UNABLE_TO_VERIFY|certificate|altnames/i.test(text)) return 'certificate';
  if (code === 'ETLS' || /STARTTLS|wrong version number|ssl3_|tls_/i.test(text)) return 'encryption';
  if (code === 'EENVELOPE') return 'address';
  if (/ECONNECTION|ESOCKET|ETIMEDOUT|EDNS|ECONNREFUSED|ENOTFOUND|EAI_AGAIN/.test(text)) return 'connection';
  return undefined;
}

@Injectable()
export class MailSettingsService {
  private readonly limiter = new WindowLimiter(TEST_MAIL_RATE, 60_000);

  constructor(
    private readonly env: EnvironmentService,
    private readonly config: MailConfigService,
    private readonly store: SystemSettingsStore,
    private readonly mail: MailService,
    @Inject(AUDIT_SERVICE) private readonly audit: IAuditService,
  ) {}

  private assertAdmin(user: User) {
    if (!hasPermission(user, 'settings')) throw new ForbiddenException();
  }

  private assertEditable() {
    if (this.config.managedByServer()) {
      throw new BadRequestException('The mail server is set by the server configuration (.env)');
    }
  }

  async available(): Promise<{ available: boolean }> {
    return { available: (await this.config.status()).ready };
  }

  async status(user: User): Promise<MailSettingsView> {
    this.assertAdmin(user);
    const status = await this.config.status();
    const managedByServer = this.config.managedByServer();
    const saved = await this.config.saved();
    const settings: MailSettingsForm = managedByServer
      ? {
          host: status.host ?? '',
          port: status.port,
          encryption: status.tls === 'implicit' ? 'tls' : 'starttls',
          username: clean(this.env.getSmtpUsername()) ?? '',
          fromAddress: status.fromAddress ?? '',
          fromName: status.fromName,
          hasPassword: !!clean(this.env.getSmtpPassword()),
        }
      : {
          host: saved?.host ?? '',
          port: saved?.port ?? 587,
          encryption: saved?.encryption ?? 'starttls',
          username: saved?.username ?? '',
          fromAddress: saved?.fromAddress ?? '',
          fromName: saved?.fromName ?? status.fromName,
          hasPassword: !!saved?.password,
        };
    return { ...status, managedByServer, settings };
  }

  async update(user: User, workspace: Workspace, dto: UpdateMailSettingsDto): Promise<MailSettingsView> {
    this.assertAdmin(user);
    this.assertEditable();
    const before = await this.store.get<SavedMailSettings>(workspace.id, 'mail');
    const next: SavedMailSettings = {
      host: dto.host,
      port: dto.port,
      encryption: dto.encryption,
      username: dto.username ?? '',
      fromAddress: dto.fromAddress,
      fromName: dto.fromName?.trim() || 'LibreDoc',
    };
    let password: string | null | undefined = undefined;
    if (!next.username) password = null;
    else if (dto.password) password = dto.password;
    else if (
      before?.secret &&
      !sameEndpoint(`${next.host}:${next.port}`, `${before.value.host}:${before.value.port}`)
    ) {
      // The stored password must never be sent to a different server.
      throw new BadRequestException('The server address was changed. Enter the password again.');
    }
    await this.store.save(workspace.id, 'mail', next, password, user.id);

    const changed = (Object.keys(next) as (keyof SavedMailSettings)[]).filter((k) => next[k] !== before?.value[k]);
    this.auditChange(workspace.id, [...changed, ...(password || (password === null && before?.secret) ? ['password'] : [])]);
    return this.status(user);
  }

  async remove(user: User, workspace: Workspace): Promise<MailSettingsView> {
    this.assertAdmin(user);
    this.assertEditable();
    await this.store.remove(workspace.id, 'mail');
    this.auditChange(workspace.id, ['removed']);
    return this.status(user);
  }

  async sendTest(user: User, workspace: Workspace): Promise<TestMailResult> {
    this.assertAdmin(user);
    if (!this.limiter.take(user.id)) {
      throw new ForbiddenException('Too many test e-mails, try again in a minute');
    }
    const status = await this.config.status();
    let result: TestMailResult;
    if (!status.ready) {
      result = { sent: false, reason: 'not-configured' };
    } else if (this.isBlocked(user.email, status)) {
      result = { sent: false, reason: 'recipient-blocked' };
    } else {
      try {
        await this.mail.sendEmail({
          to: user.email,
          subject: 'LibreDoc: Testmail / test e-mail',
          text: 'Diese Testmail bestätigt, dass LibreDoc E-Mails versenden kann.\nThis test e-mail confirms that LibreDoc can send e-mails.',
          html: '<p>Diese Testmail bestätigt, dass LibreDoc E-Mails versenden kann.</p><p>This test e-mail confirms that LibreDoc can send e-mails.</p>',
        });
        result = { sent: true };
      } catch (err) {
        const hint = classifyMailError(err);
        const password = this.config.managedByServer()
          ? this.env.getSmtpPassword()
          : (await this.config.saved())?.password;
        // A rejected login may echo the credentials in the server's answer.
        result = {
          sent: false,
          reason: 'failed',
          hint,
          ...(hint === 'auth' ? {} : { error: shortError(err, [password]) }),
        };
      }
    }
    // Neither address nor error text goes into the audit log.
    this.audit.log({
      event: asAuditEvent(LibredocAuditEvent.MAIL_TEST_SENT),
      resourceType: AuditResource.WORKSPACE,
      resourceId: workspace.id,
      metadata: { driver: status.driver, sent: result.sent, ...(result.sent === false ? { reason: result.reason } : {}) },
    });
    return result;
  }

  private auditChange(workspaceId: string, fields: string[]) {
    this.audit.log({
      event: asAuditEvent(LibredocAuditEvent.MAIL_SETTINGS_UPDATED),
      resourceType: AuditResource.WORKSPACE,
      resourceId: workspaceId,
      metadata: { fields },
    });
  }

  private isBlocked(email: string, status: MailStatus): boolean {
    const domain = email?.split('@')[1]?.toLowerCase();
    return !!domain && status.blockedDomains.includes(domain);
  }
}
