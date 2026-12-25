// LibreDoc (AGPL-3.0). Derived from LT4-Docs (https://github.com/Lolotron4/LT4-Docs_a_Docmost-Fork, AGPL-3.0).
import { ForbiddenException } from '@nestjs/common';

export const PERMISSIONS = [
  'settings',
  'members',
  'spaces',
  'groups',
  'roles',
  'api',
  'audit',
  'ai',
] as const;

export type Permission = (typeof PERMISSIONS)[number];

export const SYSTEM_ROLE_KEYS = ['owner', 'admin', 'member'] as const;

export interface Role {
  key: string;
  name: string;
  description: string | null;
  position: number;
  permissions: Permission[];
  isSystem: boolean;
}

const ALL: Permission[] = [...PERMISSIONS];
const OWNER_DEFAULT_ONLY: Permission[] = ['audit'];
const ADMIN_DEFAULT: Permission[] = ALL.filter(
  (p) => !OWNER_DEFAULT_ONLY.includes(p),
);

export function defaultRoles(): Role[] {
  return [
    {
      key: 'owner',
      name: 'Owner',
      description: null,
      position: 0,
      permissions: [...ALL],
      isSystem: true,
    },
    {
      key: 'admin',
      name: 'Admin',
      description: null,
      position: 100,
      permissions: [...ADMIN_DEFAULT],
      isSystem: true,
    },
    {
      key: 'member',
      name: 'Member',
      description: null,
      position: 1000,
      permissions: [],
      isSystem: true,
    },
  ];
}

export function sanitizePermissions(value: unknown): Permission[] {
  if (!Array.isArray(value)) return [];
  return PERMISSIONS.filter((p) => value.includes(p));
}

const cache = new Map<string, Role[]>();

export function mergeStoredRoles(stored: Role[]): Role[] {
  const byKey = new Map(stored.map((r) => [r.key, r]));
  const roles: Role[] = [];
  for (const def of defaultRoles()) {
    const s = byKey.get(def.key);
    roles.push(
      s
        ? {
            ...def,
            name: s.name || def.name,
            description: s.description ?? null,
            position: def.key === 'owner' ? 0 : s.position,
            permissions: def.key === 'owner' ? [...ALL] : s.permissions,
          }
        : def,
    );
    byKey.delete(def.key);
  }
  for (const r of byKey.values()) roles.push({ ...r, isSystem: false });
  roles.sort((a, b) => a.position - b.position || a.name.localeCompare(b.name));
  const owner = roles.findIndex((r) => r.key === 'owner');
  if (owner > 0) roles.unshift(...roles.splice(owner, 1));
  return roles;
}

export function setWorkspaceRoles(workspaceId: string, stored: Role[]) {
  cache.set(workspaceId, mergeStoredRoles(stored));
}

export function clearRoleCache() {
  cache.clear();
  setGroupRoleData(new Map(), new Map());
}

export function getWorkspaceRoles(workspaceId: string): Role[] {
  return cache.get(workspaceId) ?? defaultRoles();
}

export function findRole(workspaceId: string, key: string): Role | undefined {
  return getWorkspaceRoles(workspaceId).find((r) => r.key === key);
}

export function rankOf(workspaceId: string, key: string): number {
  const roles = getWorkspaceRoles(workspaceId);
  const i = roles.findIndex((r) => r.key === key);
  return i < 0 ? roles.length : i;
}

type RoleHolder = {
  id?: string | null;
  role?: string | null;
  workspaceId?: string | null;
};

let userGroupRoles = new Map<string, string[]>();
let groupRoles = new Map<string, string>();
let reloadHook: (() => void) | null = null;
let reloadTimer: NodeJS.Timeout | null = null;

export function setGroupRoleData(
  byGroup: Map<string, string>,
  byUser: Map<string, string[]>,
) {
  groupRoles = byGroup;
  userGroupRoles = byUser;
}

export function setGroupRoleReloadHook(fn: () => void) {
  reloadHook = fn;
}

export function scheduleGroupRoleReload() {
  if (!reloadHook) return;
  if (reloadTimer) clearTimeout(reloadTimer);
  reloadTimer = setTimeout(() => {
    reloadTimer = null;
    reloadHook?.();
  }, 300);
  reloadTimer.unref?.();
}

export function groupRoleOf(groupId: string): string | undefined {
  return groupRoles.get(groupId);
}

export function roleKeysOf(user: RoleHolder): string[] {
  const keys = user?.role ? [user.role] : [];
  const fromGroups = user?.id ? (userGroupRoles.get(user.id) ?? []) : [];
  for (const k of fromGroups) {
    if (k !== 'owner' && !keys.includes(k)) keys.push(k);
  }
  return keys;
}

function topRankOf(user: RoleHolder): number {
  if (!user?.workspaceId) return Number.MAX_SAFE_INTEGER;
  const keys = roleKeysOf(user);
  if (!keys.length) return Number.MAX_SAFE_INTEGER;
  return Math.min(...keys.map((k) => rankOf(user.workspaceId, k)));
}

export function isOwner(user: RoleHolder): boolean {
  return user?.role === 'owner';
}

function permissionsOfKey(
  workspaceId: string | null | undefined,
  key: string,
): Permission[] {
  const role = workspaceId ? findRole(workspaceId, key) : undefined;
  if (role) return role.permissions;
  return defaultRoles().find((r) => r.key === key)?.permissions ?? [];
}

export function permissionsOf(user: RoleHolder): Permission[] {
  if (!user?.role) return [];
  if (isOwner(user)) return [...ALL];
  const set = new Set<Permission>();
  for (const key of roleKeysOf(user)) {
    for (const p of permissionsOfKey(user.workspaceId, key)) set.add(p);
  }
  return PERMISSIONS.filter((p) => set.has(p));
}

export function hasPermission(user: RoleHolder, permission: Permission) {
  return permissionsOf(user).includes(permission);
}

export function isBelow(actor: RoleHolder, key: string): boolean {
  if (isOwner(actor)) return true;
  if (!actor?.workspaceId || !actor.role) return false;
  if (key === 'owner') return false;
  return rankOf(actor.workspaceId, key) > topRankOf(actor);
}

export function canAssignRole(actor: RoleHolder, key: string): boolean {
  if (isOwner(actor)) return true;
  if (!isBelow(actor, key)) return false;
  const mine = new Set(permissionsOf(actor));
  return permissionsOfKey(actor.workspaceId, key).every((p) => mine.has(p));
}

export function canActOnUser(actor: RoleHolder, target: RoleHolder): boolean {
  if (isOwner(actor)) return true;
  if (!target?.role) return false;
  return roleKeysOf(target).every((k) => isBelow(actor, k));
}

export function assertGroupRolesAssignable(
  actor: RoleHolder,
  groupIds: string[] | null | undefined,
) {
  for (const id of groupIds ?? []) {
    const role = groupRoles.get(id);
    if (role && !canAssignRole(actor, role)) {
      throw new ForbiddenException(
        'This group has a role above or equal to your own',
      );
    }
  }
}
