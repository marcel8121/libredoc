/** Nur http(s)-Herkuenfte (Schema + Host + Port), alles andere wird verworfen. */
export function parseOrigins(raw: string | undefined | null): string[] {
  const out: string[] = [];
  for (const part of String(raw ?? '').split(',')) {
    const v = part.trim();
    if (!v) continue;
    try {
      const u = new URL(v);
      if (u.protocol === 'http:' || u.protocol === 'https:') out.push(u.origin);
    } catch {
      /* ungueltig: verwerfen */
    }
  }
  return out;
}

/** Erlaubte zusaetzliche Herkuenfte aus der Betriebsumgebung (APP_URL und CORS_ALLOWED_ORIGINS). */
export function configuredOrigins(env: NodeJS.ProcessEnv = process.env): string[] {
  return [...parseOrigins(env.APP_URL), ...parseOrigins(env.CORS_ALLOWED_ORIGINS)];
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
    return false; // auch "null"
  }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return false;
  if (host && u.host.toLowerCase() === String(host).toLowerCase()) return true;
  return allowed.includes(u.origin);
}

/** Zusaetzliche Antwort-Header fuer alle Antworten (nur setzen, was nicht schon gesetzt ist). */
export function baseSecurityHeaders(isHttps: boolean): Record<string, string> {
  return {
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'same-origin',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()',
    ...(isHttps ? { 'Strict-Transport-Security': 'max-age=31536000; includeSubDomains' } : {}),
  };
}
