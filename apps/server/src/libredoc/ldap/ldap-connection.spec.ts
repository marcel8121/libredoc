import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { AddressInfo, createServer, Server, Socket } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer as createTlsServer, TLSSocket } from 'node:tls';
import {
  CA_HAS_PRIVATE_KEY,
  closeLdapClient,
  createLdapClient,
  explainLdapError,
  INVALID_CA,
  LdapEndpoint,
  normaliseCaBundle,
  secureConnection,
} from './ldap-connection';
import { LdapService } from './ldap.service';

const BIND = 0x60;
const SEARCH = 0x63;
const EXTENDED = 0x77;
const AD_WRONG_PASSWORD = '80090308: LdapErr: DSID-0C09, comment: x, data 52e, v1';

let dir: string;
let ca: string;
let otherCa: string;
let tlsContext: { key: Buffer; cert: Buffer };
const servers: Server[] = [];
const sockets = new Set<Socket>();

const file = (name: string) => join(dir, name);
const openssl = (...args: string[]) =>
  execFileSync('openssl', args, { cwd: dir, stdio: 'ignore' });

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'ldap-spec-'));
  for (const name of ['ca', 'other']) {
    openssl('req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '2',
      '-keyout', `${name}.key`, '-out', `${name}.crt`, '-subj', `/CN=${name}`);
  }
  openssl('req', '-newkey', 'rsa:2048', '-nodes', '-keyout', 's.key', '-out', 's.csr', '-subj', '/CN=localhost');
  writeFileSync(file('san'), 'subjectAltName=DNS:localhost');
  openssl('x509', '-req', '-in', 's.csr', '-CA', 'ca.crt', '-CAkey', 'ca.key',
    '-CAcreateserial', '-days', '2', '-extfile', 'san', '-out', 's.crt');
  ca = readFileSync(file('ca.crt'), 'utf8');
  otherCa = readFileSync(file('other.crt'), 'utf8');
  tlsContext = { key: readFileSync(file('s.key')), cert: readFileSync(file('s.crt')) };
}, 60_000);

afterEach(() => {
  sockets.forEach((s) => s.destroy());
  sockets.clear();
  servers.splice(0).forEach((s) => s.close());
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const reply = (id: number, op: number, code = 0, message = '') => {
  const text = Buffer.from(message);
  return Buffer.concat([
    Buffer.from([0x30, 12 + text.length, 2, 1, id, op, 7 + text.length, 0x0a, 1, code, 4, 0, 4, text.length]),
    text,
  ]);
};

function speakLdap(socket: Socket, bindCode: number) {
  socket.on('error', () => undefined);
  socket.on('data', (d: Buffer) => {
    if (d[5] === BIND) socket.write(reply(d[4], 0x61, bindCode, bindCode ? AD_WRONG_PASSWORD : ''));
    else if (d[5] === SEARCH) socket.write(reply(d[4], 0x65));
  });
}

async function listen(server: Server): Promise<number> {
  servers.push(server);
  server.on('connection', (s) => sockets.add(s));
  await new Promise<void>((done) => server.listen(0, done));
  return (server.address() as AddressInfo).port;
}

const ldapsServer = (bindCode = 0) =>
  listen(createTlsServer(tlsContext, (s) => speakLdap(s, bindCode)));

/** Like a domain controller: resets when TLS starts without the StartTLS request. */
const plainServer = (startTls: 'ok' | 'unavailable' | 'hangs' = 'ok') =>
  listen(
    createServer((s) => {
      s.on('error', () => undefined);
      s.once('data', (d: Buffer) => {
        if (d[5] !== EXTENDED) return s.resetAndDestroy();
        if (startTls === 'unavailable') return s.write(reply(d[4], 0x78, 52));
        s.write(reply(d[4], 0x78));
        if (startTls === 'ok') {
          speakLdap(new TLSSocket(s, { isServer: true, ...tlsContext }), 0);
        }
      });
    }),
  );

async function attempt(endpoint: LdapEndpoint, timeoutMs = 4000): Promise<string> {
  const client = createLdapClient(endpoint, timeoutMs);
  try {
    await secureConnection(client, endpoint, timeoutMs);
    await client.bind('cn=service', 'secret');
    return 'ok';
  } catch (err) {
    return explainLdapError(err, endpoint);
  } finally {
    await closeLdapClient(client);
  }
}

const ldaps = (port: number, caCert: string | null, host = 'localhost') =>
  attempt({ url: `ldaps://${host}:${port}`, startTls: true, caCert });
const startTls = (port: number, caCert: string | null, timeoutMs?: number) =>
  attempt({ url: `ldap://localhost:${port}`, startTls: true, caCert }, timeoutMs);

describe('LDAP connection', () => {
  it('connects with ldaps and a private CA', async () => {
    expect(await ldaps(await ldapsServer(), ca)).toBe('ok');
  });

  it('connects with StartTLS and a private CA', async () => {
    expect(await startTls(await plainServer(), ca)).toBe('ok');
  });

  it('accepts a bundle of several CAs', async () => {
    const bundle = normaliseCaBundle(`${otherCa}\n${ca}`);
    expect(await startTls(await plainServer(), bundle)).toBe('ok');
  });

  it.each([['missing', null], ['wrong', 'other']])('refuses a %s CA', async (_name, which) => {
    const cert = which ? otherCa : null;
    expect(await ldaps(await ldapsServer(), cert)).toMatch(/unknown authority/);
    expect(await startTls(await plainServer(), cert)).toMatch(/unknown authority/);
  });

  it('refuses a certificate issued for another name', async () => {
    expect(await ldaps(await ldapsServer(), ca, '127.0.0.1')).toMatch(/different name/);
  });

  it('never sends a password without StartTLS', async () => {
    const endpoint = { url: `ldap://localhost:${await plainServer()}`, startTls: false, caCert: null };
    await expect(secureConnection(createLdapClient(endpoint), endpoint)).rejects.toThrow('StartTLS is required');
  });

  it('explains a server that drops the ldaps connection', async () => {
    const port = await listen(
      createServer((s) => {
        s.on('error', () => undefined);
        s.once('data', () => s.resetAndDestroy());
      }),
    );
    expect(await ldaps(port, ca)).toMatch(/no certificate for LDAPS/);
  });

  it('explains a server without StartTLS', async () => {
    expect(await startTls(await plainServer('unavailable'), ca)).toMatch(/does not offer StartTLS/);
  });

  it('gives up on a server that never finishes StartTLS', async () => {
    expect(await startTls(await plainServer('hangs'), ca, 500)).toMatch(/does not answer/);
  });

  it('explains a closed port, an unknown host and a rejected service account', async () => {
    const port = await listen(createServer());
    await new Promise((done) => servers.pop().close(done));
    expect(await ldaps(port, ca)).toMatch(/refuses the connection/);
    expect(await ldaps(636, ca, 'does-not-exist.invalid')).toMatch(/name was not found/);
    expect(await ldaps(await ldapsServer(49), ca)).toBe('The service account or its password is wrong.');
  });
});

describe('CA certificate input', () => {
  it('accepts PEM and bare Base-64, treats empty as none', () => {
    const bare = ca.replace(/-----[^-]+-----/g, '').trim();
    expect(normaliseCaBundle(bare)).toBe(normaliseCaBundle(ca));
    expect(normaliseCaBundle('  ')).toBeNull();
  });

  it('refuses private keys and garbage', () => {
    expect(() => normaliseCaBundle(readFileSync(file('ca.key'), 'utf8'))).toThrow(CA_HAS_PRIVATE_KEY);
    expect(() => normaliseCaBundle('hello world!')).toThrow(INVALID_CA);
    expect(() => normaliseCaBundle('aGVsbG8=')).toThrow(INVALID_CA);
  });
});

describe('LdapService.testConfig', () => {
  const log = jest.fn();
  const service = (allowed = true) =>
    new LdapService(
      null,
      { getAppSecret: () => 'x'.repeat(32) } as any,
      { createForUser: () => ({ cannot: () => !allowed }) } as any,
      null, null, null, null, null,
      { log } as any,
    );
  const run = (dto: any, allowed?: boolean) =>
    service(allowed).testConfig({} as any, { id: 'w' } as any, dto);
  beforeEach(() => log.mockClear());

  it('reports each step and records the test without secrets', async () => {
    const url = `ldaps://localhost:${await ldapsServer()}`;
    const result = await run({ url, caCert: ca, bindDn: 'cn=svc', bindPassword: 'top-secret', baseDn: 'dc=x' });
    expect(result.ok).toBe(true);
    expect(result.steps.map((s) => `${s.key}:${s.status}`)).toEqual(['connect:ok', 'bind:ok', 'search:ok']);
    expect(result.certificate.subject).toBe('localhost');
    expect(log).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(log.mock.calls)).not.toContain('top-secret');
  });

  it('names the step that failed', async () => {
    const url = `ldaps://localhost:${await ldapsServer(49)}`;
    const result = await run({ url, caCert: ca, bindDn: 'cn=svc', bindPassword: 'x' });
    expect(result.ok).toBe(false);
    expect(result.steps[result.steps.length - 1]).toMatchObject({ key: 'bind', status: 'failed' });
    expect(log.mock.calls[0][0].metadata).toMatchObject({ ok: false, failedStep: 'bind' });
  });

  it('refuses unencrypted transport and people who are not administrators', async () => {
    expect((await run({ url: 'ldap://localhost:389' })).ok).toBe(false);
    await expect(run({ url: 'ldaps://localhost' }, false)).rejects.toThrow('Forbidden');
  });
});
