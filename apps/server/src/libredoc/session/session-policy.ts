// LibreDoc (AGPL-3.0).
// The core stores the last activity at most every 15 minutes.
export const ACTIVITY_GRANULARITY_MINUTES = 15;
export const MIN_IDLE_MINUTES = 30;
export const DEFAULT_IDLE_MINUTES = 480;

export function idleTimeoutMinutes(env: NodeJS.ProcessEnv = process.env): number {
  const raw = String(env.SESSION_IDLE_TIMEOUT_MINUTES ?? '').trim();
  if (raw === '') return DEFAULT_IDLE_MINUTES;
  const n = Number.parseInt(raw, 10);
  if (!Number.isFinite(n) || n < 0) return DEFAULT_IDLE_MINUTES;
  if (n === 0) return 0;
  return Math.min(Math.max(n, MIN_IDLE_MINUTES), 60 * 24 * 365);
}

export type SessionTimes = {
  lastActiveAt?: Date | string | null;
  createdAt?: Date | string | null;
};

export function isIdleExpired(
  session: SessionTimes,
  now = Date.now(),
  minutes = idleTimeoutMinutes(),
): boolean {
  if (minutes <= 0) return false;
  const ref = session.lastActiveAt ?? session.createdAt;
  if (!ref) return false;
  const t = new Date(ref).getTime();
  if (!Number.isFinite(t)) return false;
  return now - t > minutes * 60_000;
}

// Polling must not keep a forgotten browser window signed in.
export const BACKGROUND_ROUTES: readonly string[] = ['/api/announcements/current'];

export function isBackgroundRequest(rawUrl: string | undefined | null): boolean {
  const path = String(rawUrl ?? '').split('?')[0].replace(/\/+$/, '');
  return BACKGROUND_ROUTES.includes(path);
}
