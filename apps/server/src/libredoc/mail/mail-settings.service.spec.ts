// LibreDoc (AGPL-3.0).
import 'reflect-metadata';
import { BadRequestException, ForbiddenException, ValidationPipe } from '@nestjs/common';
import { classifyMailError, MailSettingsService, shortError, TEST_MAIL_RATE } from './mail-settings.service';
import { MailConfigService } from './mail-config.service';
import { ConfigurableMailDriver, smtpOptions } from './configurable-mail.driver';
import { SystemSettingsStore } from '../system-settings/system-settings.store';
import { UpdateMailSettingsDto } from './mail.dto';
import { setWorkspaceRoles } from '../roles/role-store';
import { SmtpDriver } from '../../integrations/mail/drivers';
import { MailService } from '../../integrations/mail/mail.service';

const WS = '99999999-9999-4999-8999-999999999999';
const workspace: any = { id: WS };
const admin: any = { id: 'a', workspaceId: WS, role: 'admin', email: 'admin@example.org' };
const member: any = { id: 'm', workspaceId: WS, role: 'member', email: 'm@example.org' };

const env = (o: any = {}): any => ({
  getAppSecret: () => 'x'.repeat(40),
  isCloud: () => false,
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
  ...o,
});

const serverEnv = () =>
  env({
    getMailDriver: () => 'smtp',
    getMailFromAddress: () => 'libredoc@example.org',
    getSmtpHost: () => 'env.example.org',
    getSmtpPort: () => 587,
    getSmtpUsername: () => 'u',
    getSmtpPassword: () => 'env-secret',
  });

/** Store with the real encryption, rows kept in memory. */
function memoryStore(e: any) {
  const rows = new Map<string, any>();
  const real = new SystemSettingsStore({} as any, e);
  const get = async (_ws: string, key: string) => {
    const row = rows.get(key);
    return row ? (real as any).open(key, row) : null;
  };
  const store = {
    rows,
    get,
    getForInstance: (key: string) => get(WS, key),
    save: async (_ws: string, key: any, value: any, secret: any) => {
      const kept = rows.get(key)?.secret ?? null;
      const { encryptSecret } = require('../common/secret-crypto');
      rows.set(key, {
        value,
        secret: secret === undefined ? kept : secret && encryptSecret(secret, e.getAppSecret(), 'system-settings:smtp-password'),
      });
    },
    remove: async (_ws: string, key: string) => void rows.delete(key),
  };
  return store as any;
}

function build(e: any = env(), sendEmail: any = jest.fn().mockResolvedValue(undefined)) {
  const audit = { log: jest.fn() };
  const store = memoryStore(e);
  const config = new MailConfigService(e, store);
  const svc = new MailSettingsService(e, config, store, { sendEmail } as any, audit as any);
  return { svc, sendEmail, audit, store, config, env: e };
}

const dto = (o: any = {}): UpdateMailSettingsDto => ({
  host: 'mail.example.org',
  port: 587,
  encryption: 'starttls',
  username: 'svc',
  password: 'pw-secret-1',
  fromAddress: 'libredoc@example.org',
  fromName: 'Stadt, Wiki',
  ...o,
});

beforeEach(() => setWorkspaceRoles(WS, []));

describe('MailSettingsService', () => {
  it('requires the "settings" permission', async () => {
    const { svc } = build();
    await expect(svc.status(member)).rejects.toThrow(ForbiddenException);
    await expect(svc.update(member, workspace, dto())).rejects.toThrow(ForbiddenException);
    await expect(svc.remove(member, workspace)).rejects.toThrow(ForbiddenException);
    await expect(svc.sendTest(member, workspace)).rejects.toThrow(ForbiddenException);
  });

  it('is off without server or saved settings', async () => {
    const { svc, sendEmail } = build();
    await expect(svc.available()).resolves.toEqual({ available: false });
    await expect(svc.sendTest(admin, workspace)).resolves.toEqual({ sent: false, reason: 'not-configured' });
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it('never returns or logs the password and stores it encrypted', async () => {
    const { svc, store, audit } = build();
    const view = await svc.update(admin, workspace, dto());
    expect(view).toMatchObject({ ready: true, managedByServer: false, settings: { hasPassword: true, host: 'mail.example.org' } });
    expect(JSON.stringify(view)).not.toContain('pw-secret-1');
    expect(JSON.stringify(audit.log.mock.calls)).not.toContain('pw-secret-1');
    expect(audit.log.mock.calls[0][0].metadata.fields).toContain('password');
    expect(store.rows.get('mail').secret).toMatch(/^lr1:/);
  });

  it('keeps the password unless the server address changes', async () => {
    const { svc, config } = build();
    await svc.update(admin, workspace, dto());
    await svc.update(admin, workspace, dto({ password: undefined, fromName: 'Other' }));
    expect((await config.saved())!.password).toBe('pw-secret-1');
    await expect(svc.update(admin, workspace, dto({ password: undefined, host: 'evil.example.net' }))).rejects.toThrow(BadRequestException);
    await expect(svc.update(admin, workspace, dto({ password: undefined, port: 2525 }))).rejects.toThrow(BadRequestException);
    await svc.update(admin, workspace, dto({ password: 'new', host: 'other.example.org' }));
    expect((await config.saved())!.password).toBe('new');
    await svc.update(admin, workspace, dto({ username: '', password: undefined, host: 'relay' }));
    expect((await config.saved())!.password).toBeNull();
  });

  it('lets the server configuration win and refuses changes', async () => {
    const { svc, store, config } = build(serverEnv());
    await store.save(WS, 'mail', dto(), 'other');
    const view = await svc.status(admin);
    expect(view).toMatchObject({ managedByServer: true, host: 'env.example.org', settings: { hasPassword: true } });
    expect(JSON.stringify(view)).not.toContain('env-secret');
    await expect(config.saved()).resolves.toBeNull();
    await expect(svc.update(admin, workspace, dto())).rejects.toThrow(BadRequestException);
    await expect(svc.remove(admin, workspace)).rejects.toThrow(BadRequestException);
  });

  it('sends the test only to the own address and limits the rate', async () => {
    const { svc, sendEmail } = build(serverEnv());
    await expect(svc.sendTest(admin, workspace)).resolves.toEqual({ sent: true });
    expect(sendEmail.mock.calls[0][0].to).toBe('admin@example.org');
    for (let i = 1; i < TEST_MAIL_RATE; i++) await svc.sendTest(admin, workspace);
    await expect(svc.sendTest(admin, workspace)).rejects.toThrow(ForbiddenException);
  });

  it('reports blocked recipient domains', async () => {
    const e = serverEnv();
    e.getMailBlockedRecipientDomains = () => ['example.org'];
    await expect(build(e).svc.sendTest(admin, workspace)).resolves.toEqual({ sent: false, reason: 'recipient-blocked' });
  });

  it('explains failures without leaking secrets and audits the test', async () => {
    const failing = (code: string, message: string) => jest.fn().mockRejectedValue(Object.assign(new Error(message), { code }));
    const auth = build(serverEnv(), failing('EAUTH', '535 env-secret'));
    await expect(auth.svc.sendTest(admin, workspace)).resolves.toEqual({ sent: false, reason: 'failed', hint: 'auth', error: undefined });
    const conn = build(serverEnv(), failing('ESOCKET', 'connect ECONNREFUSED\r\nenv-secret'));
    const r: any = await conn.svc.sendTest(admin, workspace);
    expect(r).toMatchObject({ hint: 'connection', error: 'connect ECONNREFUSED ***' });
    const entry = conn.audit.log.mock.calls[0][0];
    expect(entry.event).toBe('workspace.mail_test_sent');
    expect(JSON.stringify(entry)).not.toMatch(/example\.org|ECONNREFUSED|secret/);
  });

  it('classifies and shortens errors', () => {
    expect(classifyMailError({ code: 'ESOCKET', message: 'self-signed certificate' })).toBe('certificate');
    expect(classifyMailError({ code: 'ETLS', message: 'STARTTLS failed' })).toBe('encryption');
    expect(classifyMailError(new Error('boom'))).toBeUndefined();
    expect(shortError(new Error('a'.repeat(500)))).toHaveLength(300);
  });
});

describe('ConfigurableMailDriver', () => {
  it('picks up saved changes without restart', async () => {
    const send = jest.spyOn(SmtpDriver.prototype, 'sendMail').mockResolvedValue(undefined);
    const { svc, config, env: e } = build();
    const driver = new ConfigurableMailDriver({ driver: 'log' } as any, config);
    const mail = new MailService(driver, e, {} as any);

    await mail.sendEmail({ to: 'a@example.org', subject: 's' });
    expect(send).not.toHaveBeenCalled();

    await svc.update(admin, workspace, dto());
    await mail.sendEmail({ to: 'a@example.org', subject: 's' });
    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0][0].from).toContain('"Stadt, Wiki" <libredoc@example.org>');

    await svc.remove(admin, workspace);
    await mail.sendEmail({ to: 'a@example.org', subject: 's' });
    expect(send).toHaveBeenCalledTimes(1);
    send.mockRestore();
  });

  it('always encrypts and verifies the certificate', () => {
    const base = { ...dto(), password: 'p', username: 'u' } as any;
    expect(smtpOptions(base)).toMatchObject({ secure: false, requireTLS: true, ignoreTLS: false, tls: { rejectUnauthorized: true, minVersion: 'TLSv1.2' } });
    expect(smtpOptions({ ...base, encryption: 'tls' })).toMatchObject({ secure: true });
  });
});

describe('UpdateMailSettingsDto', () => {
  const pipe = new ValidationPipe({ whitelist: true, transform: true });
  const check = (o: any) => pipe.transform(dto(o), { type: 'body', metatype: UpdateMailSettingsDto });

  it('accepts host names and IP addresses', async () => {
    for (const host of ['mail', 'mail.example.org', '10.0.0.5', '2001:db8::1']) {
      await expect(check({ host })).resolves.toBeTruthy();
    }
  });

  it.each([
    { host: 'smtp://mail' },
    { host: 'mail:25' },
    { host: 'a b' },
    { host: '' },
    { port: 0 },
    { port: 70000 },
    { encryption: 'none' },
    { fromAddress: 'a@b.org\r\nBcc: x@y.org' },
    { fromName: 'x\r\nBcc: y' },
    { fromName: 'x <evil@example.org>' },
    { fromName: 'a"b' },
  ])('rejects %j', async (o) => {
    await expect(check(o)).rejects.toThrow();
  });
});
