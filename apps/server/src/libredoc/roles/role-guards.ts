// LibreDoc (AGPL-3.0).
import {
  canActOnUser,
  canAssignRole,
  findRole,
} from './role-store';

type Holder = {
  id?: string | null;
  role?: string | null;
  workspaceId?: string | null;
};

export function cannotAssignRole(authUser: Holder, targetRole: string): boolean {
  return !canAssignRole(authUser, targetRole);
}

export function cannotActOnUser(authUser: Holder, target: Holder): boolean {
  return !canActOnUser(authUser, target);
}

export function isKnownRole(workspaceId: string, role: string): boolean {
  return !!findRole(workspaceId, role);
}
