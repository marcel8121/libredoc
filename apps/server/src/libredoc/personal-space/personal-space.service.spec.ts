import {
  PersonalSpaceService,
  personalSpaceName,
  personalSpacesAllowed,
} from './personal-space.service';

const allowed = { settings: { spaces: { allowPersonal: true } } } as any;
const user = { id: 'u1', name: 'Ada', email: 'ada@example.org' } as any;

function build(existing?: any, slugTaken = false, createErr?: any) {
  const spaceRepo = {
    findPersonalSpace: jest.fn().mockResolvedValue(existing),
    slugExists: jest.fn().mockResolvedValue(slugTaken),
  };
  const spaceService = {
    createSpace: jest.fn().mockImplementation(async () => {
      if (createErr) throw createErr;
      return { id: 's1' };
    }),
  };
  return {
    svc: new PersonalSpaceService(spaceRepo as any, spaceService as any),
    spaceRepo,
    spaceService,
  };
}

describe('personal spaces', () => {
  it('reads the workspace switch strictly', () => {
    expect(personalSpacesAllowed(allowed)).toBe(true);
    expect(personalSpacesAllowed({ settings: { spaces: { allowPersonal: 'true' } } } as any)).toBe(false);
    expect(personalSpacesAllowed({ settings: {} } as any)).toBe(false);
    expect(personalSpacesAllowed(undefined as any)).toBe(false);
  });

  it('builds a name from the custom name, the user name or the e-mail', () => {
    expect(personalSpaceName(user, '  Mein Platz ')).toBe('Mein Platz');
    expect(personalSpaceName(user)).toBe('Personal: Ada');
    expect(personalSpaceName({ name: '', email: 'x@y.z' } as any)).toBe('Personal: x');
    expect(personalSpaceName({ name: '', email: '' } as any)).toBe('Personal space');
    expect(personalSpaceName(user, 'x'.repeat(300))).toHaveLength(100);
  });

  it('refuses to create when the workspace does not allow it', async () => {
    const { svc, spaceService } = build();
    await expect(svc.create(user, { id: 'w', settings: {} } as any)).rejects.toThrow(/disabled/);
    expect(spaceService.createSpace).not.toHaveBeenCalled();
  });

  it('allows only one personal space per user', async () => {
    const { svc, spaceService } = build({ id: 'existing' });
    await expect(svc.create(user, { id: 'w', ...allowed })).rejects.toThrow(/already have/);
    expect(spaceService.createSpace).not.toHaveBeenCalled();
  });

  it('creates a personal space with a valid alphanumeric slug', async () => {
    const { svc, spaceService } = build();
    await svc.create(user, { id: 'w', ...allowed });
    const [, , dto, , opts] = spaceService.createSpace.mock.calls[0];
    expect(dto.slug).toMatch(/^[a-z0-9]{1,12}$/);
    expect(opts).toEqual({ isPersonal: true });
  });

  it('fails cleanly when no free slug is found', async () => {
    const { svc } = build(undefined, true);
    await expect(svc.create(user, { id: 'w', ...allowed })).rejects.toThrow(/Could not create/);
  });

  it('maps the unique index violation of a concurrent request to a conflict', async () => {
    const { svc } = build(undefined, false, Object.assign(new Error('dup'), { code: '23505' }));
    await expect(svc.create(user, { id: 'w', ...allowed })).rejects.toThrow(/already have/);
  });
});
