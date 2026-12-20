import { ForbiddenException } from '@nestjs/common';
import { AnnouncementService, announcementText, announcementTitle } from './announcement.service';

jest.mock('../roles/role-store', () => ({ hasPermission: jest.fn() }));
import { hasPermission } from '../roles/role-store';

const svc = () => new AnnouncementService({} as any, { log: jest.fn() } as any);

describe('Ankuendigungstext', () => {
  it('vereinheitlicht Zeilenumbrueche und entfernt Steuerzeichen', () => {
    expect(announcementText('a\r\nb\rc')).toBe('a\nb\nc');
    expect(announcementText('x\u0000y\u0007z\u202Ew')).toBe('xyzw');
    expect(announcementText('  hallo  ')).toBe('hallo');
    expect(announcementText(null)).toBe('');
  });

  it('laesst HTML unveraendert als Text stehen (Darstellung erfolgt nur als Text)', () => {
    expect(announcementText('<script>alert(1)</script>')).toBe('<script>alert(1)</script>');
  });

  it('Titel hat keine Zeilenumbrueche', () => {
    expect(announcementTitle('Wartung\n\nheute')).toBe('Wartung heute');
    expect(announcementTitle('  \n ')).toBe('');
  });
});

describe('Rechte', () => {
  const user: any = { id: 'u', workspaceId: 'w' };
  const ws: any = { id: 'w' };

  it('Verwaltung nur mit Recht "settings"', async () => {
    (hasPermission as jest.Mock).mockReturnValue(false);
    const s = svc();
    await expect(s.list(user, ws)).rejects.toThrow(ForbiddenException);
    await expect(s.create(user, ws, { title: 'x' } as any)).rejects.toThrow(ForbiddenException);
    await expect(s.update(user, ws, { announcementId: 'a' } as any)).rejects.toThrow(ForbiddenException);
    await expect(s.archive(user, ws, 'a', true)).rejects.toThrow(ForbiddenException);
    await expect(s.remove(user, ws, 'a')).rejects.toThrow(ForbiddenException);
    expect(hasPermission).toHaveBeenCalledWith(user, 'settings');
  });

  it('ohne Arbeitsbereich gibt es keine Banner', async () => {
    expect(await svc().current(null, false)).toEqual([]);
  });

  it('Ende muss nach dem Beginn liegen', async () => {
    (hasPermission as jest.Mock).mockReturnValue(true);
    await expect(
      svc().create(user, ws, { title: 'x', startsAt: '2027-01-02T00:00:00Z', endsAt: '2027-01-01T00:00:00Z' } as any),
    ).rejects.toThrow('after the start');
  });
});
