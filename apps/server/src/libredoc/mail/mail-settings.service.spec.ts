import { ForbiddenException } from '@nestjs/common';
import { MailSettingsService, shortError, TEST_MAIL_RATE } from './mail-settings.service';
import { setWorkspaceRoles } from '../roles/role-store';

const WS = '99999999-9999-4999-8999-999999999999';
const workspace: any = { id: WS };
const admin: any = { id: 'a', workspaceId: WS, role: 'admin', email: 'admin@example.org' };
const member: any = { id: 'm', workspaceId: WS, role: 'member', email: 'm@example.org' };

const smtp = (o: any = {}) => ({
  getMailDriver: () => 'smtp',
  getMailFromAddress: () => 'libredoc@example.org',
  getMailFromName: () => 'LibreDoc',
  getMailBlockedRecipientDomains: () => [],
  getSmtpHost: () => 'mail.example.org',
  getSmtpPort: () => 587,
  getSmtpSecure: () => false,
  getSmtpIgnoreTLS: () => false,
  getSmtpRequireTLS: () => true,
  getSmtpUsername: () => 'u',
  getSmtpPassword: () => 'p',
  ...o,
});

function build(env: any = smtp(), sendEmail: any = jest.fn().mockResolvedValue(undefined)) {
  const audit = { log: jest.fn() };
  const svc = new MailSettingsService(env as any, { sendEmail } as any, audit as any);
  return { svc, sendEmail, audit };
}

describe('MailSettingsService', () => {
  beforeEach(() => setWorkspaceRoles(WS, []));

  it('Status und Testmail nur mit Recht "settings"', async () => {
    const { svc, sendEmail } = build();
    expect(() => svc.status(member)).toThrow(ForbiddenException);
    await expect(svc.sendTest(member, workspace)).rejects.toThrow(ForbiddenException);
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it('Testmail geht nur an die eigene Adresse', async () => {
    const { svc, sendEmail } = build();
    await expect(svc.sendTest(admin, workspace)).resolves.toEqual({ sent: true });
    expect(sendEmail).toHaveBeenCalledTimes(1);
    expect(sendEmail.mock.calls[0][0].to).toBe('admin@example.org');
  });

  it('ohne Mailserver (log): nicht gesendet, kein Versuch', async () => {
    const { svc, sendEmail } = build({ ...smtp(), getMailDriver: () => 'log' });
    await expect(svc.sendTest(admin, workspace)).resolves.toEqual({ sent: false, reason: 'not-configured' });
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it('gesperrte Empfaengerdomain wird gemeldet statt still verschluckt', async () => {
    const { svc, sendEmail } = build({ ...smtp(), getMailBlockedRecipientDomains: () => ['example.org'] });
    await expect(svc.sendTest(admin, workspace)).resolves.toEqual({ sent: false, reason: 'recipient-blocked' });
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it('Fehler des Mailservers: kurzer Text, Audit ohne Adresse und Fehlertext', async () => {
    const { svc, audit } = build(smtp(), jest.fn().mockRejectedValue(new Error('Invalid login: 535\r\nBad credentials for admin@example.org')));
    const r: any = await svc.sendTest(admin, workspace);
    expect(r).toMatchObject({ sent: false, reason: 'failed' });
    expect(r.error).not.toMatch(/[\r\n]/);
    const entry = audit.log.mock.calls[0][0];
    expect(entry).toMatchObject({ event: 'workspace.mail_test_sent', metadata: { driver: 'smtp', sent: false, reason: 'failed' } });
    expect(JSON.stringify(entry)).not.toMatch(/example\.org|535|credentials/);
  });

  it('Drosselung: nach 5 Testmails je Minute gesperrt', async () => {
    const { svc } = build();
    for (let i = 0; i < TEST_MAIL_RATE; i++) await svc.sendTest(admin, workspace);
    await expect(svc.sendTest(admin, workspace)).rejects.toThrow(ForbiddenException);
  });

  it('"available" gibt nur ja/nein ohne Details', () => {
    expect(build().svc.available()).toEqual({ available: true });
    expect(build({ ...smtp(), getMailDriver: () => 'log' }).svc.available()).toEqual({ available: false });
  });

  it('shortError: eine Zeile, begrenzt', () => {
    expect(shortError(new Error('a\nb\tc'))).toBe('a b c');
    expect(shortError('x'.repeat(1000)).length).toBe(300);
    expect(shortError(undefined)).toBe('');
  });
});
