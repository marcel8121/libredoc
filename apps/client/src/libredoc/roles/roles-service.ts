// LibreDoc (AGPL-3.0). Derived from LT4-Docs (https://github.com/Lolotron4/LT4-Docs_a_Docmost-Fork, AGPL-3.0).
import api from "@/lib/api-client";
import { Permission } from "./role-permissions";

export interface IRole {
  key: string;
  name: string;
  description: string | null;
  permissions: Permission[];
  isSystem: boolean;
  rank: number;
  userCount: number;
  editable: boolean;
  assignable: boolean;
  manageable: boolean;
  groups?: { id: string; name: string }[];
}

export interface IRolesResponse {
  permissions: Permission[];
  myRole: string;
  myRoles?: string[];
  groupRoles?: { groupId: string; groupName: string; roleKey: string }[];
  myPermissions: Permission[];
  roles: IRole[];
}

export async function getRoles(): Promise<IRolesResponse> {
  return (await api.post<IRolesResponse>("/roles")).data;
}

export async function createRole(data: {
  name: string;
  description?: string;
  permissions: string[];
}): Promise<IRolesResponse> {
  return (await api.post<IRolesResponse>("/roles/create", data)).data;
}

export async function updateRole(data: {
  key: string;
  name?: string;
  description?: string;
  permissions?: string[];
}): Promise<IRolesResponse> {
  return (await api.post<IRolesResponse>("/roles/update", data)).data;
}

export async function moveRole(data: {
  key: string;
  direction: "up" | "down";
}): Promise<IRolesResponse> {
  return (await api.post<IRolesResponse>("/roles/move", data)).data;
}

export async function setGroupRole(data: {
  groupId: string;
  roleKey: string | null;
}): Promise<IRolesResponse> {
  return (await api.post<IRolesResponse>("/roles/group-role", data)).data;
}

export async function deleteRole(data: {
  key: string;
  replacementKey?: string;
}): Promise<IRolesResponse> {
  return (await api.post<IRolesResponse>("/roles/delete", data)).data;
}
