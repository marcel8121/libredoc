// LibreDoc (AGPL-3.0). Derived from LT4-Docs (https://github.com/Lolotron4/LT4-Docs_a_Docmost-Fork, AGPL-3.0).
import { decryptSecret, encryptSecret } from '../common/secret-crypto';

export type SsoProfile = {
  subject: string;
  email: string | null;
  emailVerified: boolean;
  name: string | null;
};

export function profileFromClaims(claims: Record<string, any>): SsoProfile {
  const email =
    typeof claims.email === 'string' && claims.email.trim()
      ? claims.email.trim().toLowerCase()
      : null;
  return {
    subject: String(claims.sub),
    email,
    emailVerified: claims.email_verified === true && !!email,
    name:
      claims.name ||
      [claims.given_name, claims.family_name].filter(Boolean).join(' ') ||
      claims.preferred_username ||
      null,
  };
}

export function groupsFromClaims(
  claims: Record<string, any>,
  claimName: string,
): string[] {
  const name = (claimName || '').trim();
  if (!name) return [];
  let value: unknown = Object.prototype.hasOwnProperty.call(claims, name)
    ? claims[name]
    : name.split('.').reduce<any>((o, k) => (o == null ? o : o[k]), claims);
  if (typeof value === 'string') value = [value];
  if (Array.isArray(value)) {
    return [
      ...new Set(
        value
          .filter((v): v is string => typeof v === 'string')
          .map((v) => v.trim())
          .filter(Boolean),
      ),
    ].slice(0, 500);
  }
  if (value && typeof value === 'object') {
    return Object.keys(value as object).slice(0, 500);
  }
  return [];
}

export function safeRedirect(path?: string | null): string {
  if (!path || typeof path !== 'string') return '/home';
  if (!path.startsWith('/') || path.startsWith('//') || path.includes('\\')) {
    return '/home';
  }
  // URL parsers drop tabs and line breaks, so "/<tab>/host" would lead to another site
  if (/[\u0000-\u001f\u007f]/.test(path)) return '/home';
  return path.slice(0, 1000);
}

export function isAllowedIssuer(url: string, allowHttp: boolean): boolean {
  try {
    const u = new URL(url.trim());
    if (u.protocol === 'https:') return !u.username && !u.password && !u.hash;
    return allowHttp && u.protocol === 'http:' && !u.username && !u.password;
  } catch {
    return false;
  }
}

export const allowInsecureHttp = () =>
  String(process.env.OIDC_ALLOW_INSECURE_HTTP ?? '').toLowerCase() === 'true';

export function normalizeScopes(raw: unknown): string {
  const extra =
    typeof raw === 'string'
      ? raw.split(/\s+/).filter((s) => /^[\x21\x23-\x5b\x5d-\x7e]+$/.test(s))
      : [];
  return [...new Set(['openid', 'email', 'profile', ...extra])]
    .slice(0, 20)
    .join(' ');
}

export const SSO_STATE_COOKIE = 'libredocSsoState';
const STATE_TTL_MS = 10 * 60 * 1000;
const PURPOSE_STATE = 'sso-state';
const PURPOSE_CLIENT = 'sso-client';

export type SsoState = {
  providerId: string;
  state: string;
  nonce: string;
  codeVerifier: string;
  mode: 'login' | 'link';
  redirect: string;
  exp: number;
};

export function sealState(data: Omit<SsoState, 'exp'>, appSecret: string) {
  return encryptSecret(
    JSON.stringify({ ...data, exp: Date.now() + STATE_TTL_MS }),
    appSecret,
    PURPOSE_STATE,
  );
}

export function openState(sealed: string, appSecret: string): SsoState | null {
  try {
    const data = JSON.parse(
      decryptSecret(sealed, appSecret, PURPOSE_STATE),
    ) as SsoState;
    if (!data?.exp || data.exp < Date.now()) return null;
    return data;
  } catch {
    return null;
  }
}

export const encryptClientSecret = (secret: string, appSecret: string) =>
  encryptSecret(secret, appSecret, PURPOSE_CLIENT);

export const decryptClientSecret = (stored: string, appSecret: string) =>
  decryptSecret(stored, appSecret, PURPOSE_CLIENT);

export function pickClientAuth(supported: unknown): 'basic' | 'post' {
  if (!Array.isArray(supported) || supported.length === 0) return 'basic';
  if (supported.includes('client_secret_basic')) return 'basic';
  return supported.includes('client_secret_post') ? 'post' : 'basic';
}
