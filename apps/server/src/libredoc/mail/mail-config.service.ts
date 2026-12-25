// LibreDoc (AGPL-3.0).
import { Injectable } from '@nestjs/common';
import { EnvironmentService } from '../../integrations/environment/environment.service';
import { SystemSettingsStore } from '../system-settings/system-settings.store';
import type { MailEncryption } from './mail.dto';
import { MailStatus, buildMailStatus, clean } from './mail-status';

export interface SavedMailSettings {
  host: string;
  port: number;
  encryption: MailEncryption;
  username: string;
  fromAddress: string;
  fromName: string;
}

export type ResolvedMailSettings = SavedMailSettings & { password: string | null };

@Injectable()
export class MailConfigService {
  constructor(
    private readonly env: EnvironmentService,
    private readonly store: SystemSettingsStore,
  ) {}

  /** A real driver (or a cloud instance) means the environment decides. */
  managedByServer(): boolean {
    const driver = (clean(this.env.getMailDriver()) ?? 'log').toLowerCase();
    return driver !== 'log' || this.env.isCloud();
  }

  /** Read on every use, so that changes apply to all instances at once. */
  async saved(): Promise<ResolvedMailSettings | null> {
    if (this.managedByServer()) return null;
    const row = await this.store.getForInstance<SavedMailSettings>('mail');
    return row ? { ...row.value, password: row.secret } : null;
  }

  async status(): Promise<MailStatus> {
    if (this.managedByServer()) return buildMailStatus(this.env);
    const s = await this.saved();
    const blockedDomains = this.env.getMailBlockedRecipientDomains();
    if (!s) {
      return {
        driver: 'log',
        sends: false,
        ready: false,
        fromAddress: null,
        fromName: clean(this.env.getMailFromName()) ?? 'LibreDoc',
        blockedDomains,
        host: null,
        port: null,
        tls: null,
        hasCredentials: false,
        warnings: ['log-driver'],
      };
    }
    const hasCredentials = !!(s.username && s.password);
    return {
      driver: 'smtp',
      sends: true,
      ready: true,
      fromAddress: s.fromAddress,
      fromName: s.fromName,
      blockedDomains,
      host: s.host,
      port: s.port,
      tls: s.encryption === 'tls' ? 'implicit' : 'starttls-required',
      hasCredentials,
      warnings: hasCredentials ? [] : ['no-credentials'],
    };
  }
}
