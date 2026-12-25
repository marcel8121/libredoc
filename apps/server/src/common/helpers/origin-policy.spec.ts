import { baseSecurityHeaders, configuredOrigins, isOriginAllowed, parseOrigins } from './origin-policy';

describe('parseOrigins', () => {
  it('only http(s), normalised, invalid input discarded', () => {
    expect(parseOrigins('https://wiki.example.org/pfad, http://localhost:3000 ,javascript:alert(1),ftp://x,kein url,,')).toEqual([
      'https://wiki.example.org',
      'http://localhost:3000',
    ]);
    expect(parseOrigins(undefined)).toEqual([]);
  });
});

describe('isOriginAllowed', () => {
  const allowed = ['https://wiki.example.org'];
  it('allowed without origin (programs, same origin)', () => {
    expect(isOriginAllowed(undefined, 'wiki.example.org', allowed)).toBe(true);
    expect(isOriginAllowed('', 'x', allowed)).toBe(true);
  });
  it('same origin as the requested host', () => {
    expect(isOriginAllowed('https://wiki.example.org', 'wiki.example.org', [])).toBe(true);
    expect(isOriginAllowed('http://192.168.1.5:3000', '192.168.1.5:3000', [])).toBe(true);
    expect(isOriginAllowed('https://WIKI.example.org', 'wiki.EXAMPLE.org', [])).toBe(true);
  });
  it('APP_URL and allowed origins', () => {
    expect(isOriginAllowed('https://wiki.example.org', 'intern:3000', allowed)).toBe(true);
    expect(isOriginAllowed('https://portal.example.org', 'intern:3000', [...allowed, 'https://portal.example.org'])).toBe(true);
  });
  it.each([
    'https://evil.example', 'https://wiki.example.org.evil.example', 'https://evil.example/wiki.example.org', 'http://wiki.example.org',
    'null', 'file:///x', 'chrome-extension://abc', 'javascript:alert(1)', 'kein url', 'https://wiki.example.org:8443',
  ])('fremde Herkunft %s wird abgelehnt', (o) => {
    expect(isOriginAllowed(o, 'intern:3000', allowed)).toBe(false);
  });
  it('host comparison: partial matches do not count', () => {
    expect(isOriginAllowed('https://evil.example', 'evil.example.org', [])).toBe(false);
    expect(isOriginAllowed('https://a.example', undefined, [])).toBe(false);
  });
});

describe('configuredOrigins', () => {
  it('only uses APP_URL', () => {
    expect(configuredOrigins({ APP_URL: 'https://a.example/x' } as any)).toEqual(['https://a.example']);
  });
});

describe('baseSecurityHeaders', () => {
  it('HSTS only for https', () => {
    expect(baseSecurityHeaders(false)['Strict-Transport-Security']).toBeUndefined();
    expect(baseSecurityHeaders(true)['Strict-Transport-Security']).toContain('max-age=31536000');
    expect(baseSecurityHeaders(false)['X-Content-Type-Options']).toBe('nosniff');
    expect(baseSecurityHeaders(false)['Permissions-Policy']).toContain('camera=()');
  });
});
