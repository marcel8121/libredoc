import { WsService } from './ws.service';

function makeService(accessBySpace: Record<string, string[]>) {
  const spaceMemberRepo = {
    getUserIdsWithSpaceAccess: jest.fn(
      async (_userIds: string[], spaceId: string) =>
        new Set(accessBySpace[spaceId] ?? []),
    ),
  };
  const baseRealtime = {
    removeUsersFromSpaceBases: jest.fn(async () => undefined),
  };
  const socketsLeave = jest.fn();
  const room = { socketsLeave, disconnectSockets: jest.fn(), except: () => room };
  const server = { in: jest.fn(() => room) };
  const collabAccess = { recheckAccess: jest.fn(async () => undefined) };

  const service = new WsService(
    {} as any,
    {} as any,
    spaceMemberRepo as any,
    baseRealtime as any,
    {} as any,
    {} as any,
    collabAccess as any,
  );
  service.setServer(server as any);

  return { service, server, socketsLeave, baseRealtime, collabAccess };
}

describe('WsService.removeUsersWithoutSpaceAccess', () => {
  it('removes users who lost access from the space room and its bases', async () => {
    const { service, server, socketsLeave, baseRealtime } = makeService({
      space_1: ['user_2'],
    });

    await service.removeUsersWithoutSpaceAccess(
      ['user_1', 'user_2'],
      ['space_1'],
    );

    expect(server.in).toHaveBeenCalledTimes(1);
    expect(server.in).toHaveBeenCalledWith(['user-user_1']);
    expect(socketsLeave).toHaveBeenCalledWith('space-space_1');
    expect(baseRealtime.removeUsersFromSpaceBases).toHaveBeenCalledWith(
      ['user_1'],
      'space_1',
    );
  });

  it('keeps users in spaces they can still access', async () => {
    const { service, server, socketsLeave, baseRealtime } = makeService({
      space_1: ['user_1'],
    });

    await service.removeUsersWithoutSpaceAccess(
      ['user_1'],
      ['space_1', 'space_2'],
    );

    expect(server.in).toHaveBeenCalledTimes(1);
    expect(socketsLeave).toHaveBeenCalledWith('space-space_2');
    expect(baseRealtime.removeUsersFromSpaceBases).toHaveBeenCalledTimes(1);
    expect(baseRealtime.removeUsersFromSpaceBases).toHaveBeenCalledWith(
      ['user_1'],
      'space_2',
    );
  });
});

describe('WsService disconnects', () => {
  it('has open editors checked again when sessions end', () => {
    const { service, collabAccess } = makeService({});
    service.disconnectSession('s1');
    service.disconnectUser('u1');
    service.disconnectOtherSessions('u2', 's2');
    expect(collabAccess.recheckAccess.mock.calls).toEqual([
      [{ sessionIds: ['s1'] }],
      [{ userIds: ['u1'] }],
      [{ userIds: ['u2'] }],
    ]);
  });
});
