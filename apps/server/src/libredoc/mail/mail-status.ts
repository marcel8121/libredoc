// LibreDoc (AGPL-3.0).
export interface MailEnv {
  getMailDriver(): string;
  getMailFromAddress(): string;
  getMailFromName(): string;
  getMailBlockedRecipientDomains(): string[];
  getSmtpHost(): string;
  getSmtpPort(): number;
  getSmtpSecure(): boolean;
  getSmtpIgnoreTLS(): boolean;
  getSmtpRequireTLS(): boolean;
  getSmtpUsername(): string;
  getSmtpPassword(): string;
}

export type MailTls = 'implicit' | 'starttls-required' | 'starttls-optional' | 'none';

export type MailWarning =
  | 'log-driver'
  | 'external-provider'
  | 'no-host'
  | 'no-from-address'
  | 'tls-disabled'
  | 'tls-optional'
  | 'no-credentials';

export interface MailStatus {
  driver: string;
  sends: boolean;
  ready: boolean;
  fromAddress: string | null;
  fromName: string;
  host: string | null;
  port: number | null;
  tls: MailTls | null;
  hasCredentials: boolean;
  blockedDomains: string[];
  warnings: MailWarning[];
}

const clean = (v: unknown): string | null => {
  const s = typeof v === 'string' ? v.trim() : '';
  return s ? s : null;
};

export function buildMailStatus(env: MailEnv): MailStatus {
  const driver = (clean(env.getMailDriver()) ?? 'log').toLowerCase();
  const fromAddress = clean(env.getMailFromAddress());
  const warnings: MailWarning[] = [];
  const base = {
    driver,
    fromAddress,
    fromName: clean(env.getMailFromName()) ?? 'LibreDoc',
    blockedDomains: env.getMailBlockedRecipientDomains(),
  };

  if (driver === 'smtp') {
    const host = clean(env.getSmtpHost());
    const port = Number.isFinite(env.getSmtpPort()) ? env.getSmtpPort() : null;
    const secure = env.getSmtpSecure();
    const ignoreTls = env.getSmtpIgnoreTLS();
    const tls: MailTls = secure
      ? 'implicit'
      : ignoreTls
        ? 'none'
        : env.getSmtpRequireTLS()
          ? 'starttls-required'
          : 'starttls-optional';
    const hasCredentials = !!(clean(env.getSmtpUsername()) && clean(env.getSmtpPassword()));
    if (!host) warnings.push('no-host');
    if (!fromAddress) warnings.push('no-from-address');
    if (tls === 'none') warnings.push('tls-disabled');
    if (tls === 'starttls-optional') warnings.push('tls-optional');
    if (!hasCredentials) warnings.push('no-credentials');
    return {
      ...base,
      sends: true,
      ready: !!host && !!fromAddress,
      host,
      port,
      tls,
      hasCredentials,
      warnings,
    };
  }

  if (driver === 'postmark') {
    warnings.push('external-provider');
    if (!fromAddress) warnings.push('no-from-address');
    return {
      ...base,
      sends: true,
      ready: !!fromAddress,
      host: null,
      port: null,
      tls: null,
      hasCredentials: true,
      warnings,
    };
  }

  warnings.push('log-driver');
  return { ...base, driver: 'log', sends: false, ready: false, host: null, port: null, tls: null, hasCredentials: false, warnings };
}
