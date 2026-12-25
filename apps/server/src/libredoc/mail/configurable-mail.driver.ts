// LibreDoc (AGPL-3.0).
import { Inject, Injectable } from '@nestjs/common';
import { MailDriver, MailSender } from '../../integrations/mail/drivers/interfaces/mail-driver.interface';
import { LogDriver, SmtpDriver } from '../../integrations/mail/drivers';
import { MailConfig, SMTPConfig } from '../../integrations/mail/interfaces';
import { MailMessage } from '../../integrations/mail/interfaces/mail.message';
import { MAIL_CONFIG_TOKEN } from '../../integrations/mail/mail.constants';
import { createMailDriver } from '../../integrations/mail/providers/mail.provider';
import { MailConfigService, ResolvedMailSettings } from './mail-config.service';

export function smtpOptions(s: ResolvedMailSettings): SMTPConfig {
  return {
    host: s.host,
    port: s.port,
    secure: s.encryption === 'tls',
    requireTLS: s.encryption === 'starttls',
    ignoreTLS: false,
    tls: { minVersion: 'TLSv1.2', rejectUnauthorized: true },
    auth: s.username && s.password ? { user: s.username, pass: s.password } : undefined,
    connectionTimeout: 15_000,
    greetingTimeout: 15_000,
    socketTimeout: 60_000,
  };
}

@Injectable()
export class ConfigurableMailDriver implements MailDriver {
  private readonly serverDriver: MailDriver;

  constructor(
    @Inject(MAIL_CONFIG_TOKEN) config: MailConfig,
    private readonly mailConfig: MailConfigService,
  ) {
    this.serverDriver = createMailDriver(config);
  }

  async getSender(): Promise<MailSender | null> {
    const s = await this.mailConfig.saved();
    // Quoted so that commas in the name cannot split the address list.
    return s ? { address: s.fromAddress, name: `"${s.fromName}"` } : null;
  }

  async sendMail(message: MailMessage): Promise<void> {
    if (this.mailConfig.managedByServer()) return this.serverDriver.sendMail(message);
    const s = await this.mailConfig.saved();
    const driver = s ? new SmtpDriver(smtpOptions(s)) : new LogDriver();
    return driver.sendMail(message);
  }
}
