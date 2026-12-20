import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { LIBREDOC_ACCENT_PATTERN, LIBREDOC_THEME_IDS } from './theme-ids';

describe('Farbschemata (B17)', () => {
  it('Kennungen stimmen mit dem Client ueberein', () => {
    const clientFile = join(__dirname, '../../../../client/src/libredoc/theme/themes.ts');
    const src = readFileSync(clientFile, 'utf8');
    const ids = [...src.matchAll(/^\s*(?:\{\s*)?id: "([a-z]+)"/gm)].map((m) => m[1]);
    expect(ids).toEqual([...LIBREDOC_THEME_IDS]);
  });

  it('Akzentfarbe: nur #rrggbb oder leer', () => {
    for (const ok of ['', '#1b72f2', '#FFFFFF']) expect(LIBREDOC_ACCENT_PATTERN.test(ok)).toBe(true);
    for (const bad of ['red', '#fff', '#12345', '#1b72f2; x', 'url(x)', '#1b72f2\n', ' #1b72f2'])
      expect(LIBREDOC_ACCENT_PATTERN.test(bad)).toBe(false);
  });
});
