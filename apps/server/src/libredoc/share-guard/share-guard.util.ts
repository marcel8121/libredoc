// LibreDoc (AGPL-3.0). Derived from LT4-Docs (https://github.com/Lolotron4/LT4-Docs_a_Docmost-Fork, AGPL-3.0).
import { createHmac, timingSafeEqual } from 'node:crypto';

export const SHARE_EXPIRED = 'SHARE_EXPIRED';
export const SHARE_PASSWORD_REQUIRED = 'SHARE_PASSWORD_REQUIRED';
export const SHARE_PASSWORD_INVALID = 'SHARE_PASSWORD_INVALID';

export const UNLOCK_HOURS = 12;
export const PASSWORD_MIN_LENGTH = 8;
// bcrypt ignores everything after 72 bytes.
export const PASSWORD_MAX_BYTES = 72;

export const unlockCookieName = (shareId: string) => `libredoc_share_${shareId}`;

export function maxExpiryDays(): number {
  const raw = Number.parseInt(String(process.env.SHARE_MAX_EXPIRY_DAYS ?? '').trim(), 10);
  if (!Number.isFinite(raw) || raw <= 0) return 0;
  return Math.min(raw, 36_500);
}

export function parseExpiry(value: string, now = new Date(), maxDays = maxExpiryDays()): Date {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) throw new Error('The expiry date is invalid.');
  if (date.getTime() <= now.getTime() + 60_000) {
    throw new Error('The expiry date must be in the future.');
  }
  const latest = now.getTime() + maxDays * 86_400_000;
  if (maxDays > 0 && date.getTime() > latest) {
    // The dialogue sends the end of the chosen day, which may lie a few hours beyond the limit
    if (date.getTime() <= latest + 86_400_000) return new Date(latest);
    throw new Error('The expiry date is too far in the future.');
  }
  return date;
}

export function checkPasswordStrength(password: string): string | null {
  if (password.length < PASSWORD_MIN_LENGTH) {
    return `The password must have at least ${PASSWORD_MIN_LENGTH} characters.`;
  }
  if (Buffer.byteLength(password, 'utf8') > PASSWORD_MAX_BYTES) {
    return `The password is too long (at most ${PASSWORD_MAX_BYTES} bytes).`;
  }
  return null;
}

function mac(secret: string, shareId: string, passwordHash: string, exp: number) {
  return createHmac('sha256', secret)
    .update(`libredoc:share-unlock:${shareId}:${passwordHash}:${exp}`)
    .digest('base64url');
}

export function signUnlock(
  secret: string,
  shareId: string,
  passwordHash: string,
  exp: number,
): string {
  return `${exp}.${mac(secret, shareId, passwordHash, exp)}`;
}

export function verifyUnlock(
  secret: string,
  shareId: string,
  passwordHash: string,
  cookie: unknown,
  now = Date.now(),
): boolean {
  if (typeof cookie !== 'string' || cookie.length > 200) return false;
  const dot = cookie.indexOf('.');
  if (dot < 1) return false;
  const exp = Number(cookie.slice(0, dot));
  if (!Number.isFinite(exp) || exp <= now) return false;
  const given = Buffer.from(cookie.slice(dot + 1));
  const expected = Buffer.from(mac(secret, shareId, passwordHash, exp));
  return given.length === expected.length && timingSafeEqual(given, expected);
}

export function unlockExpiry(now: number, expiresAt?: Date | null): number {
  const end = now + UNLOCK_HOURS * 3_600_000;
  return expiresAt ? Math.min(end, expiresAt.getTime()) : end;
}

export type GuardTarget =
  | { kind: 'page'; pageId?: string; shareId?: string }
  | { kind: 'share'; shareId: string; filterReferences?: boolean }
  | { kind: 'file'; fileId: string };

// New public share routes of the core must be added here; share-guard.routes.spec.ts checks this.
export const GUARDED_SHARE_ROUTES = [
  'POST /shares/page-info',
  'POST /shares/info',
  'POST /shares/tree',
  'POST /shares/transclusion/lookup',
  'POST /search/share-search',
  'GET /files/public/:fileId/:fileName',
] as const;

const str = (v: unknown) => (typeof v === 'string' && v ? v : undefined);

/** Expects the route pattern of the router: the raw URL can be spelled in many ways. */
export function matchGuardTarget(
  method: string,
  route: string,
  body: any,
  params?: any,
): GuardTarget | null {
  const path = route.replace(/\/+$/, '');
  const m = method.toUpperCase();
  if (m === 'POST') {
    switch (path) {
      case '/api/shares/page-info':
        return { kind: 'page', pageId: str(body?.pageId), shareId: str(body?.shareId) };
      case '/api/shares/info':
      case '/api/shares/tree':
      case '/api/search/share-search': {
        const shareId = str(body?.shareId);
        return shareId ? { kind: 'share', shareId } : null;
      }
      case '/api/shares/transclusion/lookup': {
        const shareId = str(body?.shareId);
        return shareId ? { kind: 'share', shareId, filterReferences: true } : null;
      }
    }
    return null;
  }
  if ((m === 'GET' || m === 'HEAD') && path === '/api/files/public/:fileId/:fileName') {
    const fileId = str(params?.fileId);
    return fileId ? { kind: 'file', fileId } : null;
  }
  return null;
}
