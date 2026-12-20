import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { SessionAdminService } from './session-admin.service';
import { setWorkspaceRoles } from '../roles/role-store';

const WS = '99999999-9999-4999-8999-999999999999';

function build(target: any) {
  const userRepo = { findById: jest.fn().mockResolvedValue(target) };
  const sessions = {
    findActiveByUser: jest.fn().mockResolvedValue([{ id: 's1' }, { id: 's2' }]),
    revokeByUserId: jest.fn(),
  };
  const ws = { disconnectUser: jest.fn() };
  const collab = { recheckAccess: jest.fn() };
  const audit = { log: jest.fn() };
  const svc = new SessionAdminService(userRepo as any, sessions as any, ws as any, collab as any, audit as any);
  return { svc, sessions, ws, collab, audit };
}

const workspace: any = { id: WS };
const owner: any = { id: 'o', workspaceId: WS, role: 'owner' };
const admin: any = { id: 'a', workspaceId: WS, role: 'admin' };
const member: any = { id: 'm', workspaceId: WS, role: 'member' };

describe('SessionAdminService.revokeAllOf', () => {
  beforeEach(() => setWorkspaceRoles(WS, []));

  it('beendet Sitzungen, trennt Verbindungen und schreibt Audit', async () => {
    const { svc, sessions, ws, collab, audit } = build({ id: 't', workspaceId: WS, role: 'member' });
    const res = await svc.revokeAllOf(admin, workspace, 't');
    expect(res).toEqual({ revoked: 2 });
    expect(sessions.revokeByUserId).toHaveBeenCalledWith('t', WS);
    expect(ws.disconnectUser).toHaveBeenCalledWith('t');
    expect(collab.recheckAccess).toHaveBeenCalledWith({ userIds: ['t'] });
    expect(audit.log).toHaveBeenCalledWith(
      expect.objectContaining({ event: 'user.sessions_revoked', resourceId: 't', metadata: expect.objectContaining({ revokedBy: 'a', sessions: 2 }) }),
    );
  });

  it('ohne Recht "members" nicht', async () => {
    const { svc, sessions } = build({ id: 't', workspaceId: WS, role: 'member' });
    await expect(svc.revokeAllOf(member, workspace, 't')).rejects.toThrow(ForbiddenException);
    expect(sessions.revokeByUserId).not.toHaveBeenCalled();
  });

  it('nicht fuer Personen mit gleichem oder hoeherem Rang', async () => {
    for (const role of ['owner', 'admin']) {
      const { svc, sessions } = build({ id: 't', workspaceId: WS, role });
      await expect(svc.revokeAllOf(admin, workspace, 't')).rejects.toThrow(/equal to or above/);
      expect(sessions.revokeByUserId).not.toHaveBeenCalled();
    }
  });

  it('Besitzer darf alle', async () => {
    const { svc } = build({ id: 't', workspaceId: WS, role: 'admin' });
    await expect(svc.revokeAllOf(owner, workspace, 't')).resolves.toEqual({ revoked: 2 });
  });

  it('nicht fuer sich selbst, nicht fuer Unbekannte oder Geloeschte', async () => {
    const own = build({ id: 'a', workspaceId: WS, role: 'admin' });
    await expect(own.svc.revokeAllOf(admin, workspace, 'a')).rejects.toThrow(ForbiddenException);
    await expect(build(undefined).svc.revokeAllOf(admin, workspace, 'x')).rejects.toThrow(NotFoundException);
    await expect(build({ id: 't', deletedAt: new Date() }).svc.revokeAllOf(admin, workspace, 't')).rejects.toThrow(NotFoundException);
  });
});
