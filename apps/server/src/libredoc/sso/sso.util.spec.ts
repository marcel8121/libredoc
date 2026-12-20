import {
  pickClientAuth,
  groupsFromClaims,
  isAllowedIssuer,
  normalizeScopes,
  openState,
  profileFromClaims,
  safeRedirect,
  sealState,
  encryptClientSecret,
  decryptClientSecret,
} from './sso.util';

const APP = 'a-long-test-secret-with-enough-entropy-1234567890';

describe('profileFromClaims', () => {
  it('lowercases the email and only trusts email_verified === true', () => {
    expect(profileFromClaims({ sub: '1', email: ' Ada@Example.ORG ', email_verified: true })).toMatchObject({
      email: 'ada@example.org',
      emailVerified: true,
    });
    for (const v of [false, 'true', 1, undefined]) {
      expect(profileFromClaims({ sub: '1', email: 'a@b.c', email_verified: v }).emailVerified).toBe(false);
    }
    expect(profileFromClaims({ sub: '1', email_verified: true }).emailVerified).toBe(false);
    expect(profileFromClaims({ sub: '1', email: '  ' }).email).toBeNull();
  });

  it('derives the name from the available claims', () => {
    expect(profileFromClaims({ sub: '1', name: 'Ada L.' }).name).toBe('Ada L.');
    expect(profileFromClaims({ sub: '1', given_name: 'Ada', family_name: 'Lovelace' }).name).toBe('Ada Lovelace');
    expect(profileFromClaims({ sub: '1', preferred_username: 'ada' }).name).toBe('ada');
    expect(profileFromClaims({ sub: 42 }).subject).toBe('42');
  });
});

describe('groupsFromClaims', () => {
  it('reads lists, strings, objects (Zitadel roles) and dotted paths (Keycloak)', () => {
    expect(groupsFromClaims({ groups: ['a', ' b ', 'a', 5, ''] }, 'groups')).toEqual(['a', 'b']);
    expect(groupsFromClaims({ groups: 'solo' }, 'groups')).toEqual(['solo']);
    expect(
      groupsFromClaims({ 'urn:zitadel:iam:org:project:roles': { admin: { o: 'x' }, reader: {} } }, 'urn:zitadel:iam:org:project:roles'),
    ).toEqual(['admin', 'reader']);
    expect(groupsFromClaims({ realm_access: { roles: ['r1', 'r2'] } }, 'realm_access.roles')).toEqual(['r1', 'r2']);
  });

  it('returns an empty list for missing or odd values', () => {
    expect(groupsFromClaims({}, 'groups')).toEqual([]);
    expect(groupsFromClaims({ groups: 5 }, 'groups')).toEqual([]);
    expect(groupsFromClaims({ groups: null }, 'groups')).toEqual([]);
    expect(groupsFromClaims({ groups: ['a'] }, '')).toEqual([]);
  });

  it('caps the number of groups', () => {
    const many = Array.from({ length: 2000 }, (_, i) => `g${i}`);
    expect(groupsFromClaims({ groups: many }, 'groups')).toHaveLength(500);
  });
});

describe('safeRedirect', () => {
  it('only allows local paths', () => {
    expect(safeRedirect('/s/space/p/page')).toBe('/s/space/p/page');
    for (const bad of ['//evil.org', 'https://evil.org', '/\\evil', 'javascript:alert(1)', '', undefined, null]) {
      expect(safeRedirect(bad as any)).toBe('/home');
    }
    expect(safeRedirect('/' + 'a'.repeat(5000))).toHaveLength(1000);
  });
});

describe('isAllowedIssuer', () => {
  it('requires https unless insecure http is explicitly enabled', () => {
    expect(isAllowedIssuer('https://auth.example.org/application/o/x/', false)).toBe(true);
    expect(isAllowedIssuer('http://auth.example.org', false)).toBe(false);
    expect(isAllowedIssuer('http://oidc-test:9000', true)).toBe(true);
  });

  it('rejects credentials, fragments, other schemes and garbage', () => {
    expect(isAllowedIssuer('https://user:pw@auth.example.org', false)).toBe(false);
    expect(isAllowedIssuer('https://auth.example.org/#x', false)).toBe(false);
    expect(isAllowedIssuer('ftp://auth.example.org', true)).toBe(false);
    expect(isAllowedIssuer('file:///etc/passwd', true)).toBe(false);
    expect(isAllowedIssuer('not a url', true)).toBe(false);
  });
});

describe('normalizeScopes', () => {
  it('always contains openid, email and profile and appends valid extras', () => {
    expect(normalizeScopes(undefined)).toBe('openid email profile');
    expect(normalizeScopes('groups offline_access')).toBe('openid email profile groups offline_access');
    expect(normalizeScopes('openid groups groups')).toBe('openid email profile groups');
  });

  it('drops invalid scope tokens', () => {
    expect(normalizeScopes('a"b ok')).toBe('openid email profile ok');
  });
});

describe('state and secrets', () => {
  const data = {
    providerId: 'p',
    state: 's',
    nonce: 'n',
    codeVerifier: 'v',
    mode: 'login' as const,
    redirect: '/home',
  };

  it('round-trips the sealed state and rejects tampering, other keys and expiry', () => {
    const sealed = sealState(data, APP);
    expect(openState(sealed, APP)).toMatchObject(data);
    expect(openState(sealed, APP + 'x')).toBeNull();
    expect(openState(sealed.slice(0, -4) + 'AAAA', APP)).toBeNull();
    expect(openState('garbage', APP)).toBeNull();
    const spy = jest.spyOn(Date, 'now').mockReturnValue(Date.now() + 11 * 60 * 1000);
    expect(openState(sealed, APP)).toBeNull();
    spy.mockRestore();
  });

  it('client secrets are bound to their purpose', () => {
    const enc = encryptClientSecret('shh', APP);
    expect(decryptClientSecret(enc, APP)).toBe('shh');
    expect(enc).not.toContain('shh');
    // der Zustand ist kein Client-Geheimnis und umgekehrt
    expect(() => decryptClientSecret(sealState(data, APP), APP)).toThrow();
  });
});

describe('pickClientAuth', () => {
  it('Standard ist client_secret_basic (OpenID-Connect-Vorgabe, so erwartet es z. B. Authelia)', () => {
    expect(pickClientAuth(undefined)).toBe('basic');
    expect(pickClientAuth([])).toBe('basic');
    expect(pickClientAuth(['client_secret_post', 'client_secret_basic'])).toBe('basic');
    expect(pickClientAuth(['client_secret_basic'])).toBe('basic');
  });
  it('Post nur, wenn der Anbieter Basic nicht anbietet', () => {
    expect(pickClientAuth(['client_secret_post'])).toBe('post');
    expect(pickClientAuth(['private_key_jwt'])).toBe('basic');
  });
});

