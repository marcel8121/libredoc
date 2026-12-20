// LibreDoc (AGPL-3.0). Derived from LT4-Docs (https://github.com/Lolotron4/LT4-Docs_a_Docmost-Fork, AGPL-3.0).
import { createHmac } from 'node:crypto';

function envInt(name: string, fallback: number, min: number, max: number) {
  const raw = Number.parseInt(String(process.env[name] ?? '').trim(), 10);
  if (!Number.isFinite(raw)) return fallback;
  return Math.min(max, Math.max(min, raw));
}

export const LOGIN_WINDOW_MS = 60_000;

export const loginIpLimit = () => envInt('LOGIN_IP_LIMIT', 60, 1, 100_000);

export const loginLockAttempts = () =>
  envInt('LOGIN_LOCK_ATTEMPTS', 10, 0, 10_000);

export const loginLockMinutes = () => envInt('LOGIN_LOCK_MINUTES', 15, 1, 24 * 60);

export function normalizeLoginIdentifier(value: unknown): string {
  if (typeof value !== 'string') return '';
  return value.trim().toLowerCase().slice(0, 320);
}

export function lockIdFor(
  user: { id: string } | undefined | null,
  identifier: string,
  appSecret: string,
): string {
  if (user?.id) return user.id;
  const mac = createHmac('sha256', appSecret)
    .update(`login-unknown:${normalizeLoginIdentifier(identifier)}`)
    .digest('hex')
    .slice(0, 32);
  return `h:${mac}`;
}

export const LOGIN_FAIL_PREFIX = 'libredoc:login:fail:';
export const loginFailKey = (workspaceId: string, lockId: string) =>
  `${LOGIN_FAIL_PREFIX}${workspaceId}:${lockId}`;
