// LibreDoc (AGPL-3.0).
import 'reflect-metadata';
import { BadRequestException, ForbiddenException, ValidationPipe } from '@nestjs/common';
import { AiService } from './ai.service';
import { UpdateAiConnectionDto } from './ai.dto';
import { setWorkspaceRoles } from '../roles/role-store';

const WS = '99999999-9999-4999-8999-999999999999';
const workspace: any = { id: WS };
const admin: any = { id: 'a', workspaceId: WS, role: 'admin' };
const member: any = { id: 'm', workspaceId: WS, role: 'member' };

const dto = (o: any = {}): UpdateAiConnectionDto => ({
  serviceType: 'openai-compatible',
  url: 'http://ai.internal:8000/v1',
  model: 'm',
  apiKey: 'key-secret-1',
  allowExternal: false,
  ...o,
});

function build(env: Record<string, string> = {}, address = '10.0.0.5') {
  let row: any = null;
  const store = {
    get: jest.fn(async () => row),
    save: jest.fn(async (_w, _k, value, secret) => {
      row = { value, secret: secret === undefined ? (row?.secret ?? null) : secret };
    }),
    remove: jest.fn(async () => {
      row = null;
    }),
  };
  const db: any = {
    selectFrom: () => ({ select: () => ({ where: () => ({ executeTakeFirst: async () => ({ ai: {} }) }) }) }),
  };
  const guard = { validate: jest.fn(async () => ({ hostname: 'h', address, family: 4 })) };
  const audit = { log: jest.fn() };
  const svc = new AiService(db, { get: (k: string) => env[k] } as any, guard as any, audit as any, store as any);
  return { svc, store, audit };
}

beforeEach(() => setWorkspaceRoles(WS, []));

describe('AI settings', () => {
  it('requires the "settings" permission', async () => {
    const { svc } = build();
    await expect(svc.saveConnection(member, workspace, dto())).rejects.toThrow(ForbiddenException);
    await expect(svc.removeConnection(member, workspace)).rejects.toThrow(ForbiddenException);
    await expect(svc.testConnection(member, workspace)).rejects.toThrow(ForbiddenException);
  });

  it('is off without server or saved settings', async () => {
    const { svc } = build();
    expect((await svc.resolveConfig(WS)).cfg).toMatchObject({ available: false, reason: 'not-configured' });
  });

  it('applies saved settings at once and never returns or logs the key', async () => {
    const { svc, audit } = build();
    const view = await svc.saveConnection(admin, workspace, dto({ chatModel: 'c' }));
    expect(view).toMatchObject({ available: true, level: 'local', managedByServer: false, connection: { hasApiKey: true } });
    expect(JSON.stringify([view, audit.log.mock.calls])).not.toContain('key-secret-1');
    expect((await svc.resolveConfig(WS)).cfg).toMatchObject({ apiKey: 'key-secret-1', model: 'm', chatModel: 'c' });
    await svc.removeConnection(admin, workspace);
    expect((await svc.resolveConfig(WS)).cfg.available).toBe(false);
  });

  it('asks for the key again when the address changes', async () => {
    const { svc } = build();
    await svc.saveConnection(admin, workspace, dto());
    await svc.saveConnection(admin, workspace, dto({ apiKey: undefined, model: 'n' }));
    await expect(svc.saveConnection(admin, workspace, dto({ apiKey: undefined, url: 'http://evil.test/v1' }))).rejects.toThrow(BadRequestException);
    await svc.saveConnection(admin, workspace, dto({ apiKey: undefined, removeApiKey: true, url: 'http://other/v1' }));
    expect((await svc.resolveConfig(WS)).cfg.apiKey).toBeUndefined();
  });

  it('needs the explicit switch for external services', async () => {
    const { svc } = build({}, '93.184.216.34');
    expect(await svc.saveConnection(admin, workspace, dto())).toMatchObject({ available: false, reason: 'external-not-allowed' });
    await expect(svc.testConnection(admin, workspace)).resolves.toEqual({ ok: false, reason: 'external-not-allowed' });
    expect(await svc.saveConnection(admin, workspace, dto({ allowExternal: true }))).toMatchObject({ available: true, level: 'external' });
  });

  it('lets the server configuration win and refuses changes', async () => {
    const { svc, store } = build({ AI_DRIVER: 'ollama', AI_COMPLETION_MODEL: 'env-model', OLLAMA_API_URL: 'http://o:11434' });
    expect(await svc.adminSettings(admin, workspace)).toMatchObject({
      managedByServer: true,
      connection: { serviceType: 'ollama', url: 'http://o:11434', model: 'env-model' },
    });
    await expect(svc.saveConnection(admin, workspace, dto())).rejects.toThrow(BadRequestException);
    expect(store.save).not.toHaveBeenCalled();
  });

  it('audits every test', async () => {
    const { svc, audit } = build();
    await expect(svc.testConnection(admin, workspace)).resolves.toEqual({ ok: false, reason: 'not-configured' });
    expect(audit.log.mock.calls[0][0]).toMatchObject({ event: 'ai.tested', metadata: { ok: false } });
  });
});

describe('UpdateAiConnectionDto', () => {
  const pipe = new ValidationPipe({ whitelist: true, transform: true });
  const check = (o: any) => pipe.transform(dto(o), { type: 'body', metatype: UpdateAiConnectionDto });

  it('accepts internal addresses', async () => {
    for (const url of ['http://ollama:11434', 'http://my_ai:8000/v1', 'https://10.0.0.5/v1']) {
      await expect(check({ url })).resolves.toBeTruthy();
    }
  });

  it.each([
    { url: 'ftp://a/v1' },
    { url: 'ollama:11434' },
    { url: 'http://u:p@a/v1' },
    { url: 'http://a/v1?x=1' },
    { serviceType: 'openai' },
    { model: 'a b' },
    { model: '' },
    { apiKey: 'a\r\nX: y' },
    { allowExternal: 'yes' },
  ])('rejects %j', async (o) => {
    await expect(check(o)).rejects.toThrow();
  });
});
