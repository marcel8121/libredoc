// LibreDoc (AGPL-3.0). Derived from LT4-Docs (https://github.com/Lolotron4/LT4-Docs_a_Docmost-Fork, AGPL-3.0).
export const PERMISSIONS = [
  "settings",
  "members",
  "spaces",
  "groups",
  "roles",
  "api",
  "audit",
  "ai",
] as const;

export type Permission = (typeof PERMISSIONS)[number];

export const PERMISSION_GROUPS: { label: string; items: Permission[] }[] = [
  { label: "Workspace", items: ["settings", "audit"] },
  { label: "People", items: ["members", "groups", "roles"] },
  { label: "Content and tools", items: ["spaces", "api", "ai"] },
];

export const PERMISSION_LABELS: Record<
  Permission,
  { label: string; description: string }
> = {
  settings: {
    label: "Manage workspace settings",
    description: "General settings and security",
  },
  members: {
    label: "Manage members",
    description:
      "Invite people, assign roles, deactivate and remove members",
  },
  spaces: {
    label: "Manage spaces",
    description: "Create spaces and manage all spaces of the workspace",
  },
  groups: {
    label: "Manage groups",
    description: "Create groups and change their members",
  },
  roles: {
    label: "Manage roles",
    description: "Create, rename and edit roles below your own role",
  },
  api: {
    label: "Manage all API keys",
    description: "See and revoke API keys of all members",
  },
  audit: {
    label: "View audit log",
    description: "See who changed what in the workspace",
  },
  ai: {
    label: "Use the AI writing assistant",
    description: "Rewrite, shorten or translate text with the AI (if the workspace has turned it on)",
  },
};

export function fallbackPermissions(role?: string | null): string[] {
  if (role === "owner") return [...PERMISSIONS];
  if (role === "admin") return PERMISSIONS.filter((p) => p !== "audit");
  return [];
}
