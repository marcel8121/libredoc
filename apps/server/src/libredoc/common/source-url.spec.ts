import { EnvironmentService } from '../../integrations/environment/environment.service';

// LIBREDOC_SOURCE_URL (AGPL-3.0, Abschnitt 13): nur http(s), sonst Standard
const make = (value?: string) =>
  new EnvironmentService({ get: (k: string) => (k === 'LIBREDOC_SOURCE_URL' ? value : undefined) } as any);
const DEFAULT = 'https://github.com/marcel8121/libredoc';

describe('LIBREDOC_SOURCE_URL', () => {
  it('Standard ohne Angabe', () => expect(make().getLibredocSourceUrl()).toBe(DEFAULT));
  it('eigene https-Adresse', () => expect(make('https://git.example.org/me/libredoc').getLibredocSourceUrl()).toBe('https://git.example.org/me/libredoc'));
  it('http ist erlaubt (internes Netz)', () => expect(make('http://git.intern/libredoc').getLibredocSourceUrl()).toBe('http://git.intern/libredoc'));
  it.each(['javascript:alert(1)', 'data:text/html,x', 'ftp://x/y', 'kein url', 'file:///etc/passwd'])('%s wird verworfen', (v) =>
    expect(make(v).getLibredocSourceUrl()).toBe(DEFAULT));
});
