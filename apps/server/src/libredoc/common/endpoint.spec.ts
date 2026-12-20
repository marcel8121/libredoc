import { sameEndpoint } from './endpoint';

describe('sameEndpoint', () => {
  it('ignoriert Schreibweise und Schrägstrich am Ende', () => {
    expect(sameEndpoint('https://Idp.Example.org/', 'https://idp.example.org')).toBe(true);
    expect(sameEndpoint(' ldaps://dc1:636 ', 'ldaps://DC1:636/')).toBe(true);
  });

  it('erkennt andere Hosts, Ports und Pfade', () => {
    expect(sameEndpoint('https://a.example.org', 'https://b.example.org')).toBe(false);
    expect(sameEndpoint('ldaps://dc1:636', 'ldaps://dc1:637')).toBe(false);
    expect(sameEndpoint('https://a.example.org/x', 'https://a.example.org/y')).toBe(false);
    expect(sameEndpoint('ldap://dc1', 'ldaps://dc1')).toBe(false);
  });

  it('behandelt leere Werte gleich', () => {
    expect(sameEndpoint(null, '')).toBe(true);
    expect(sameEndpoint(undefined, 'https://x')).toBe(false);
  });
});
