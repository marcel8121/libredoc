// LibreDoc (AGPL-3.0).
export const REPORT_SECTION_LIMIT = 1000;

export const REPORT_RATE_LIMIT = 10;
export const REPORT_RATE_WINDOW_MS = 60_000;

export type Section<T> = { count: number; truncated: boolean; items: T[] };

export function toSection<T>(rows: T[], limit = REPORT_SECTION_LIMIT): Section<T> {
  const truncated = rows.length > limit;
  const items = truncated ? rows.slice(0, limit) : rows;
  return { count: items.length, truncated, items };
}

const iso = (v: unknown): string | null => {
  if (v === null || v === undefined) return null;
  const d = v instanceof Date ? v : new Date(v as any);
  return isNaN(+d) ? null : d.toISOString();
};

export function shapeAccount(
  row: Record<string, any>,
  extra: { roles: string[]; mfaEnabled: boolean },
) {
  return {
    id: row.id,
    name: row.name ?? null,
    email: row.email ?? null,
    role: row.role ?? null,
    effectiveRoles: extra.roles,
    locale: row.locale ?? null,
    timezone: row.timezone ?? null,
    settings: row.settings ?? null,
    hasAvatar: !!row.avatarUrl,
    createdAt: iso(row.createdAt),
    lastLoginAt: iso(row.lastLoginAt),
    lastActiveAt: iso(row.lastActiveAt),
    emailVerifiedAt: iso(row.emailVerifiedAt),
    deactivatedAt: iso(row.deactivatedAt),
    status: row.deactivatedAt ? 'deactivated' : 'active',
    twoFactorEnabled: extra.mfaEnabled,
  };
}

export function shapeSession(row: Record<string, any>) {
  return {
    id: row.id,
    deviceName: row.deviceName ?? null,
    userAgent: row.userAgent ?? null,
    ipAddress: row.ipAddress ?? null,
    geoLocation: row.geoLocation ?? null,
    createdAt: iso(row.createdAt),
    lastActiveAt: iso(row.lastActiveAt),
    expiresAt: iso(row.expiresAt),
    revokedAt: iso(row.revokedAt),
  };
}

export function shapeApiKey(row: Record<string, any>) {
  return {
    id: row.id,
    name: row.name ?? null,
    scopes: row.scopes ?? null,
    createdAt: iso(row.createdAt),
    lastUsedAt: iso(row.lastUsedAt),
    expiresAt: iso(row.expiresAt),
    revokedAt: iso(row.deletedAt),
  };
}

export function shapeIdentity(row: Record<string, any>) {
  return {
    provider: row.providerName ?? null,
    type: row.providerType ?? null,
    externalId: row.providerUserId ?? null,
    linkedAt: iso(row.createdAt),
  };
}

export function shapeAuditEntry(row: Record<string, any>, subjectId: string) {
  return {
    id: row.id,
    event: row.event,
    at: iso(row.createdAt),
    role: row.actorId === subjectId ? 'actor' : 'subject',
    resourceType: row.resourceType ?? null,
    resourceId: row.resourceId ?? null,
    spaceId: row.spaceId ?? null,
    ipAddress: row.actorId === subjectId ? (row.ipAddress ?? null) : null,
    userAgent: row.actorId === subjectId ? (row.userAgent ?? null) : null,
  };
}

export function shapeContentRef(row: Record<string, any>) {
  return {
    id: row.id,
    ...(row.slugId ? { slugId: row.slugId } : {}),
    ...(row.pageId ? { pageId: row.pageId } : {}),
    spaceId: row.spaceId ?? null,
    ...(row.fileExt ? { fileExt: row.fileExt } : {}),
    ...(row.fileSize !== undefined && row.fileSize !== null ? { fileSize: Number(row.fileSize) } : {}),
    createdAt: iso(row.createdAt),
    updatedAt: iso(row.updatedAt),
    deletedAt: iso(row.deletedAt),
  };
}

export const REPORT_NOTES = [
  'Page, comment and attachment lists contain references only (ID, space, dates), no titles and no text.',
  'Audit entries contain event, time and resource, but no change details (they may contain data of other people). IP address and browser appear only where the person acted.',
  'Names in page text, @mentions and comments of other people are content and are not searched. The same applies to assignments in database cells (property type Person); the cell holds only the account ID.',
  'Backups, external services (SSO provider, directory, e-mail, AI provider) and server log files are outside this report.',
  'Never included: password hash, 2FA secret, backup codes, tokens, API keys, session secrets.',
];

export { WindowLimiter } from '../common/window-limiter';
