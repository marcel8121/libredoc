// LibreDoc (AGPL-3.0).
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { EnvironmentService } from '../../integrations/environment/environment.service';

const INDEX_FILE = join(__dirname, '../../../../client/dist/index.html');

export function inlineScriptHashes(html: string): string[] {
  return [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(
    ([, code]) =>
      `'sha256-${createHash('sha256').update(code).digest('base64')}'`,
  );
}

const originOf = (url: string | undefined): string[] => {
  try {
    return url ? [new URL(url).origin] : [];
  } catch {
    return [];
  }
};

export function buildContentSecurityPolicy(options: {
  html: string;
  isHttps: boolean;
  collabUrl?: string;
  drawioUrl?: string;
}): string {
  const media = options.isHttps ? 'https:' : 'https: http:';
  const collab = originOf(options.collabUrl).flatMap((o) => [
    o,
    o.replace(/^http/, 'ws'),
  ]);
  const directives: Record<string, string[]> = {
    'default-src': ["'self'"],
    'script-src': [
      "'self'",
      "'wasm-unsafe-eval'",
      ...inlineScriptHashes(options.html),
    ],
    'style-src': ["'self'", "'unsafe-inline'"],
    'img-src': ["'self'", 'data:', 'blob:', media],
    'media-src': ["'self'", 'data:', 'blob:', media],
    'font-src': ["'self'", 'data:'],
    'connect-src': ["'self'", 'data:', 'blob:', ...collab],
    'worker-src': ["'self'", 'blob:'],
    'frame-src': ["'self'", 'blob:', 'https:', ...originOf(options.drawioUrl)],
    'object-src': ["'none'"],
    'base-uri': ["'self'"],
    'form-action': ["'self'"],
  };
  return Object.entries(directives)
    .map(([name, values]) => `${name} ${values.join(' ')}`)
    .join('; ');
}

/** Returns a function that joins the policy with an existing header value. */
export function createContentSecurityPolicy(env: EnvironmentService) {
  let policy: string;
  return (existing: unknown): string => {
    policy ??= buildContentSecurityPolicy({
      html: existsSync(INDEX_FILE) ? readFileSync(INDEX_FILE, 'utf8') : '',
      isHttps: env.isHttps(),
      collabUrl: env.getCollabUrl(),
      drawioUrl: env.getDrawioUrl(),
    });
    return existing ? `${policy}; ${existing}` : policy;
  };
}
