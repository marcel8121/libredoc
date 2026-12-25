import { BadGatewayException, ForbiddenException } from '@nestjs/common';
import { UNUSABLE_ANSWER, UpdateCheckService } from './update-check.service';

jest.mock('../roles/role-store', () => ({
  hasPermission: (user: any) => user.admin === true,
}));

const admin = { admin: true } as any;
const tags = (...names: unknown[]) =>
  new Response(JSON.stringify(names.map((name) => ({ name, zipball_url: 'https://evil.example/' }))), { status: 200 });

function makeService() {
  const store = new Map<string, unknown>();
  const cache = {
    get: async (key: string) => store.get(key),
    set: async (key: string, value: unknown) => void store.set(key, value),
  };
  return { service: new UpdateCheckService(cache as any), store };
}

describe('UpdateCheckService', () => {
  let fetchMock: jest.SpyInstance;
  const env = { ...process.env };

  beforeEach(() => {
    for (const key of ['HTTP_PROXY', 'HTTPS_PROXY', 'http_proxy', 'https_proxy']) {
      delete process.env[key];
    }
    fetchMock = jest.spyOn(global, 'fetch');
  });

  afterEach(() => {
    fetchMock.mockRestore();
    process.env = { ...env };
  });

  it('is for settings administrators only', async () => {
    const { service } = makeService();
    await expect(service.check({} as any)).rejects.toThrow(ForbiddenException);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('asks GitHub without any data, builds the URL itself and caches', async () => {
    fetchMock.mockImplementation(async () =>
      tags('v1.1.9', 'nightly', 'v1.1.30', 'v2.0.0-rc1', 'v1.1.27'),
    );
    const { service } = makeService();

    const expected = {
      latestVersion: '1.1.30',
      releaseUrl: 'https://github.com/marcel8121/libredoc/releases/tag/v1.1.30',
    };
    expect(await service.check(admin)).toEqual(expected);
    expect(await service.check(admin)).toEqual(expected);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe(
      'https://api.github.com/repos/marcel8121/libredoc/tags?per_page=100',
    );
    expect(init.headers).toEqual({
      'User-Agent': 'LibreDoc',
      Accept: 'application/vnd.github+json',
    });
    expect(init.redirect).toBe('error');
    expect(init.body).toBeUndefined();
  });

  it.each(['1.1', 'v1.1.2-rc1', 'latest', 'v1.1.2/../x', 7, undefined])(
    'refuses the tag %p',
    async (tag) => {
      fetchMock.mockImplementation(async () => tags(tag));
      const { service, store } = makeService();
      await expect(service.check(admin)).rejects.toThrow(BadGatewayException);
      expect(store.size).toBe(0);
    },
  );

  it('tells a missing connection apart from an unusable answer', async () => {
    const codeOf = async (answer: () => Promise<Response>) => {
      fetchMock.mockImplementation(answer);
      const err = await makeService().service.check(admin).catch((e) => e);
      return err.getResponse().code;
    };
    expect(await codeOf(() => Promise.reject(new Error('ENOTFOUND')))).toBeUndefined();
    expect(await codeOf(async () => new Response('', { status: 404 }))).toBe(UNUSABLE_ANSWER);
    expect(await codeOf(async () => new Response('<html>', { status: 200 }))).toBe(UNUSABLE_ANSWER);
    expect(await codeOf(async () => tags())).toBe(UNUSABLE_ANSWER);
  });

  it.each([
    ['no network', () => Promise.reject(new Error('ENOTFOUND'))],
    ['an error status', async () => new Response('', { status: 404 })],
    ['no JSON', async () => new Response('<html>', { status: 200 })],
    ['a huge answer', async () => tags('v1.1.30', 'x'.repeat(600_000))],
  ])('fails without caching on %s', async (_name, answer) => {
    fetchMock.mockImplementation(answer);
    const { service, store } = makeService();
    await expect(service.check(admin)).rejects.toThrow(BadGatewayException);
    expect(store.size).toBe(0);
  });
});
