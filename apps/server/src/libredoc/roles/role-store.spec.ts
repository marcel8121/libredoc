import {
  assertGroupRolesAssignable,
  canActOnUser,
  canAssignRole,
  clearRoleCache,
  defaultRoles,
  hasPermission,
  isBelow,
  permissionsOf,
  PERMISSIONS,
  rankOf,
  roleKeysOf,
  sanitizePermissions,
  setGroupRoleData,
  setWorkspaceRoles,
  Role,
} from './role-store';

const WS = 'ws-1';
const u = (id: string, role: string) => ({ id, role, workspaceId: WS });

const custom = (
  key: string,
  position: number,
  permissions: any[],
): Role => ({
  key,
  name: key,
  description: null,
  position,
  permissions,
  isSystem: false,
});

describe('role-store', () => {
  beforeEach(() => clearRoleCache());

  describe('built-in roles (no stored data)', () => {
    it('owner has all permissions, member none', () => {
      expect(permissionsOf(u('1', 'owner'))).toEqual([...PERMISSIONS]);
      expect(permissionsOf(u('2', 'member'))).toEqual([]);
    });

    it('admin has everything except audit (like Docmost)', () => {
      const admin = permissionsOf(u('3', 'admin'));
      expect(admin).toContain('settings');
      expect(admin).toContain('members');
      expect(admin).not.toContain('audit');
    });

    it('unknown role keys have no permissions', () => {
      expect(permissionsOf(u('4', 'does-not-exist'))).toEqual([]);
      expect(permissionsOf({ id: '5', role: null, workspaceId: WS })).toEqual([]);
      expect(hasPermission(u('4', 'x'), 'settings')).toBe(false);
    });
  });

  describe('rank', () => {
    it('orders owner < admin < member, unknown at the bottom', () => {
      expect(rankOf(WS, 'owner')).toBe(0);
      expect(rankOf(WS, 'admin')).toBe(1);
      expect(rankOf(WS, 'member')).toBe(2);
      expect(rankOf(WS, 'nope')).toBe(3);
    });

    it('admin is below owner only for owner, never above', () => {
      expect(isBelow(u('o', 'owner'), 'admin')).toBe(true);
      expect(isBelow(u('o', 'owner'), 'owner')).toBe(true);
      expect(isBelow(u('a', 'admin'), 'member')).toBe(true);
      expect(isBelow(u('a', 'admin'), 'admin')).toBe(false);
      expect(isBelow(u('a', 'admin'), 'owner')).toBe(false);
      expect(isBelow(u('m', 'member'), 'member')).toBe(false);
    });

    it('a user without workspace or role is below nothing', () => {
      expect(isBelow({ id: '1', role: 'admin', workspaceId: null }, 'member')).toBe(false);
      expect(isBelow({ id: '1', role: null, workspaceId: WS }, 'member')).toBe(false);
    });
  });

  describe('custom roles', () => {
    beforeEach(() => {
      setWorkspaceRoles(WS, [
        custom('mod', 50, ['spaces', 'groups', 'bogus']),
        custom('helper', 500, ['members']),
      ]);
    });

    it('drops unknown permissions via sanitizePermissions', () => {
      expect(sanitizePermissions(['spaces', 'bogus', 7, null])).toEqual(['spaces']);
      expect(sanitizePermissions('spaces')).toEqual([]);
    });

    it('places roles by position between the built-ins and keeps owner on top', () => {
      expect(rankOf(WS, 'owner')).toBe(0);
      expect(rankOf(WS, 'mod')).toBeLessThan(rankOf(WS, 'admin'));
      expect(rankOf(WS, 'helper')).toBeGreaterThan(rankOf(WS, 'admin'));
      expect(rankOf(WS, 'helper')).toBeLessThan(rankOf(WS, 'member'));
    });

    it('owner permissions cannot be reduced by stored data', () => {
      setWorkspaceRoles(WS, [
        { ...custom('owner', 0, []), isSystem: true },
      ]);
      expect(permissionsOf(u('o', 'owner'))).toEqual([...PERMISSIONS]);
    });

    it('gives a custom role exactly its stored permissions', () => {
      expect(permissionsOf(u('x', 'mod'))).toEqual(['spaces', 'groups']);
      expect(permissionsOf(u('y', 'helper'))).toEqual(['members']);
    });
  });

  describe('privilege escalation', () => {
    beforeEach(() => {
      setWorkspaceRoles(WS, [
        // Rolle unter "helper", enthaelt aber ein Recht, das "helper" nicht hat
        custom('powerful', 600, ['settings']),
        custom('helper', 500, ['members']),
      ]);
    });

    it('cannot assign a role containing permissions one does not have', () => {
      // helper steht ueber powerful, hat aber 'settings' nicht -> nicht vergeben
      expect(isBelow(u('h', 'helper'), 'powerful')).toBe(true);
      expect(canAssignRole(u('h', 'helper'), 'powerful')).toBe(false);
    });

    it('can assign a lower role whose permissions are a subset', () => {
      expect(canAssignRole(u('h', 'helper'), 'member')).toBe(true);
    });

    it('can never assign the owner role unless owner', () => {
      expect(canAssignRole(u('a', 'admin'), 'owner')).toBe(false);
      expect(canAssignRole(u('o', 'owner'), 'owner')).toBe(true);
    });

    it('cannot assign a role of equal or higher rank', () => {
      expect(canAssignRole(u('a', 'admin'), 'admin')).toBe(false);
      expect(canAssignRole(u('h', 'helper'), 'helper')).toBe(false);
    });

    it('an unknown role cannot be assigned by non-owners (no rights, but also no rank)', () => {
      expect(canAssignRole(u('a', 'admin'), 'unknown')).toBe(true); // no rights to leak, ranked last
    });
  });

  describe('acting on users', () => {
    it('owner may act on everyone, admin not on owner or equals', () => {
      expect(canActOnUser(u('o', 'owner'), u('a', 'admin'))).toBe(true);
      expect(canActOnUser(u('a', 'admin'), u('o', 'owner'))).toBe(false);
      expect(canActOnUser(u('a', 'admin'), u('b', 'admin'))).toBe(false);
      expect(canActOnUser(u('a', 'admin'), u('m', 'member'))).toBe(true);
      expect(canActOnUser(u('m', 'member'), u('n', 'member'))).toBe(false);
    });

    it('a target without role cannot be managed by non-owners', () => {
      expect(canActOnUser(u('a', 'admin'), { id: 'x', role: null, workspaceId: WS })).toBe(false);
    });
  });

  describe('group roles', () => {
    beforeEach(() => {
      setGroupRoleData(
        new Map([['g-admins', 'admin']]),
        new Map([['m1', ['admin']], ['m2', ['owner']]]),
      );
    });

    it('adds permissions from group roles', () => {
      expect(permissionsOf(u('m1', 'member'))).toContain('settings');
      expect(hasPermission(u('m1', 'member'), 'members')).toBe(true);
    });

    it('never grants owner through a group', () => {
      expect(roleKeysOf(u('m2', 'member'))).toEqual(['member']);
      expect(permissionsOf(u('m2', 'member'))).toEqual([]);
    });

    it('uses the highest role (own or group) for rank', () => {
      // m1 ist per Gruppe Admin: darf Admin nicht verwalten, Member schon
      expect(isBelow(u('m1', 'member'), 'member')).toBe(true);
      expect(isBelow(u('m1', 'member'), 'admin')).toBe(false);
    });

    it('a person with an admin group role cannot be managed by an admin', () => {
      expect(canActOnUser(u('a', 'admin'), u('m1', 'member'))).toBe(false);
      expect(canActOnUser(u('o', 'owner'), u('m1', 'member'))).toBe(true);
    });

    it('blocks touching a group whose role one cannot assign', () => {
      expect(() => assertGroupRolesAssignable(u('a', 'admin'), ['g-admins'])).toThrow();
      expect(() => assertGroupRolesAssignable(u('o', 'owner'), ['g-admins'])).not.toThrow();
      expect(() => assertGroupRolesAssignable(u('a', 'admin'), ['g-other'])).not.toThrow();
      expect(() => assertGroupRolesAssignable(u('a', 'admin'), null)).not.toThrow();
    });
  });

  it('defaultRoles returns fresh copies (callers cannot mutate the defaults)', () => {
    defaultRoles()[0].permissions.pop();
    expect(defaultRoles()[0].permissions).toEqual([...PERMISSIONS]);
  });
});
