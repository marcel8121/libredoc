/** Keeps only valid http(s) origins. */
export function parseOrigins(raw: string | undefined | null): string[] {
  const out: string[] = [];
  for (const part of String(raw ?? '').split(',')) {
    const v = part.trim();
    if (!v) continue;
    try {
      const u = new URL(v);
      if (u.protocol === 'http:' || u.protocol === 'https:') out.push(u.origin);
    } catch {
      continue;
    }
  }
  return out;
}

export function configuredOrigins(env: NodeJS.ProcessEnv = process.env): string[] {
  return parseOrigins(env.APP_URL);
}

export function isOriginAllowed(
  origin: string | undefined | null,
  host: string | undefined | null,
  allowed: string[] = configuredOrigins(),
): boolean {
  if (origin === undefined || origin === null || origin === '') return true;
  let u: URL;
  try {
    u = new URL(origin);
  } catch {
    return false;
  }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return false;
  if (host && u.host.toLowerCase() === String(host).toLowerCase()) return true;
  return allowed.includes(u.origin);
}

export function baseSecurityHeaders(isHttps: boolean): Record<string, string> {
  return {
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'same-origin',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()',
    ...(isHttps ? { 'Strict-Transport-Security': 'max-age=31536000; includeSubDomains' } : {}),
  };
}
