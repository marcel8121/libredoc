// LibreDoc (AGPL-3.0).
import { ForbiddenException, Inject, Injectable } from '@nestjs/common';
import { User, Workspace } from '@docmost/db/types/entity.types';
import { EnvironmentService } from '../../integrations/environment/environment.service';
import { MailService } from '../../integrations/mail/mail.service';
import { AUDIT_SERVICE, IAuditService } from '../../integrations/audit/audit.service';
import { AuditResource } from '../../common/events/audit-events';
import { hasPermission } from '../roles/role-store';
import { LibredocAuditEvent, asAuditEvent } from '../audit/libredoc-audit-events';
import { WindowLimiter } from '../common/window-limiter';
import { MailStatus, buildMailStatus } from './mail-status';

export type TestMailResult =
  | { sent: true }
  | { sent: false; reason: 'not-configured' | 'recipient-blocked' | 'failed'; error?: string };

export const TEST_MAIL_RATE = 5;

export function shortError(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err ?? '');
  return raw.replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, 300);
}

@Injectable()
export class MailSettingsService {
  private readonly limiter = new WindowLimiter(TEST_MAIL_RATE, 60_000);

  constructor(
    private readonly env: EnvironmentService,
    private readonly mail: MailService,
    @Inject(AUDIT_SERVICE) private readonly audit: IAuditService,
  ) {}

  available(): { available: boolean } {
    return { available: buildMailStatus(this.env).ready };
  }

  status(user: User): MailStatus {
    if (!hasPermission(user, 'settings')) throw new ForbiddenException();
    return buildMailStatus(this.env);
  }

  async sendTest(user: User, workspace: Workspace): Promise<TestMailResult> {
    if (!hasPermission(user, 'settings')) throw new ForbiddenException();
    if (!this.limiter.take(user.id)) {
      throw new ForbiddenException('Too many test e-mails, try again in a minute');
    }
    const status = buildMailStatus(this.env);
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
        result = { sent: false, reason: 'failed', error: shortError(err) };
      }
    }
    this.audit.log({
      event: asAuditEvent(LibredocAuditEvent.MAIL_TEST_SENT),
      resourceType: AuditResource.WORKSPACE,
      resourceId: workspace.id,
      metadata: { driver: status.driver, sent: result.sent, ...(result.sent === false ? { reason: result.reason } : {}) },
    });
    return result;
  }

  private isBlocked(email: string, status: MailStatus): boolean {
    const domain = email?.split('@')[1]?.toLowerCase();
    return !!domain && status.blockedDomains.includes(domain);
  }
}
