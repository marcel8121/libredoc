import { MailEnv, buildMailStatus } from './mail-status';

const env = (o: Partial<Record<keyof MailEnv, any>> = {}): MailEnv =>
  ({
    getMailDriver: () => 'log',
    getMailFromAddress: () => '',
    getMailFromName: () => 'LibreDoc',
    getMailBlockedRecipientDomains: () => [],
    getSmtpHost: () => '',
    getSmtpPort: () => NaN,
    getSmtpSecure: () => false,
    getSmtpIgnoreTLS: () => false,
    getSmtpRequireTLS: () => true,
    getSmtpUsername: () => '',
    getSmtpPassword: () => '',
    ...Object.fromEntries(Object.entries(o).map(([k, v]) => [k, () => v])),
  }) as MailEnv;

describe('buildMailStatus', () => {
  it('Standard (log): es wird nichts versendet', () => {
    const s = buildMailStatus(env());
    expect(s).toMatchObject({ driver: 'log', sends: false, ready: false, warnings: ['log-driver'] });
  });

  it('unbekannter Treiber gilt wie log', () => {
    expect(buildMailStatus(env({ getMailDriver: 'irgendwas' })).sends).toBe(false);
  });

  it('SMTP vollstaendig: bereit, STARTTLS Pflicht, Zugangsdaten nur als ja/nein', () => {
    const s = buildMailStatus(
      env({ getMailDriver: 'SMTP', getSmtpHost: 'mail.example.org', getSmtpPort: 587, getMailFromAddress: 'libredoc@example.org', getSmtpUsername: 'dienst', getSmtpPassword: 'geheim-123' }),
    );
    expect(s).toMatchObject({ driver: 'smtp', sends: true, ready: true, host: 'mail.example.org', port: 587, tls: 'starttls-required', hasCredentials: true, warnings: [] });
    expect(JSON.stringify(s)).not.toMatch(/geheim-123|dienst/);
  });

  it('SMTP: TLS-Arten', () => {
    const base = { getMailDriver: 'smtp', getSmtpHost: 'h', getMailFromAddress: 'a@b.c', getSmtpUsername: 'u', getSmtpPassword: 'p' };
    expect(buildMailStatus(env({ ...base, getSmtpSecure: true, getSmtpPort: 465 })).tls).toBe('implicit');
    const none = buildMailStatus(env({ ...base, getSmtpIgnoreTLS: true }));
    expect(none.tls).toBe('none');
    expect(none.warnings).toContain('tls-disabled');
    const optional = buildMailStatus(env({ ...base, getSmtpRequireTLS: false }));
    expect(optional.tls).toBe('starttls-optional');
    expect(optional.warnings).toContain('tls-optional');
  });

  it('SMTP ohne Host oder Absender ist nicht bereit', () => {
    const s = buildMailStatus(env({ getMailDriver: 'smtp' }));
    expect(s.ready).toBe(false);
    expect(s.warnings).toEqual(expect.arrayContaining(['no-host', 'no-from-address', 'no-credentials']));
  });

  it('Postmark wird als externer Dienst gewarnt', () => {
    const s = buildMailStatus(env({ getMailDriver: 'postmark', getMailFromAddress: 'a@b.c' }));
    expect(s).toMatchObject({ sends: true, ready: true });
    expect(s.warnings).toContain('external-provider');
  });
});
