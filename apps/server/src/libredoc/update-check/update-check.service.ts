// LibreDoc (AGPL-3.0).
import {
  BadGatewayException,
  ForbiddenException,
  Inject,
  Injectable,
} from '@nestjs/common';
import { CACHE_MANAGER } from '@nestjs/cache-manager';
import { Cache } from 'cache-manager';
import { User } from '@docmost/db/types/entity.types';
import { proxyFetch } from '../../common/proxy-fetch';
import { hasPermission } from '../roles/role-store';

// Tags, because a version does not need a release page
const TAGS_API =
  'https://api.github.com/repos/marcel8121/libredoc/tags?per_page=100';
const RELEASE_PAGE = 'https://github.com/marcel8121/libredoc/releases/tag/';
const CACHE_KEY = 'libredoc:update-check';
const CACHE_TTL_MS = 10 * 60_000;
const TIMEOUT_MS = 8_000;
const MAX_BYTES = 512 * 1024;
const TAG = /^v?(\d+\.\d+\.\d+)$/;

export const UNUSABLE_ANSWER = 'UPDATE_CHECK_UNUSABLE_ANSWER';

export interface LatestRelease {
  latestVersion: string;
  releaseUrl: string;
}

class UnusableAnswer extends Error {}

const compare = (a: string, b: string) => {
  const [x, y] = [a, b].map((v) => v.split('.').map(Number));
  return x[0] - y[0] || x[1] - y[1] || x[2] - y[2];
};

async function readLimited(response: Response): Promise<string> {
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of response.body as any as AsyncIterable<Uint8Array>) {
    size += chunk.byteLength;
    if (size > MAX_BYTES) throw new UnusableAnswer();
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
}

@Injectable()
export class UpdateCheckService {
  constructor(@Inject(CACHE_MANAGER) private readonly cache: Cache) {}

  async check(user: User): Promise<LatestRelease> {
    if (!hasPermission(user, 'settings')) throw new ForbiddenException();

    const cached = await this.cache.get<LatestRelease>(CACHE_KEY);
    if (cached) return cached;

    const release = await this.fetchLatest().catch((err) => {
      throw err instanceof UnusableAnswer
        ? new BadGatewayException({
            statusCode: 502,
            code: UNUSABLE_ANSWER,
            message: 'GitHub gave no usable answer',
          })
        : new BadGatewayException('GitHub could not be reached');
    });
    await this.cache.set(CACHE_KEY, release, CACHE_TTL_MS);
    return release;
  }

  private async fetchLatest(): Promise<LatestRelease> {
    const response = await proxyFetch(TAGS_API, {
      headers: {
        'User-Agent': 'LibreDoc',
        Accept: 'application/vnd.github+json',
      },
      redirect: 'error',
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!response.ok) {
      await response.body?.cancel();
      throw new UnusableAnswer();
    }
    const text = await readLimited(response);
    let tags: unknown;
    try {
      tags = JSON.parse(text);
    } catch {
      throw new UnusableAnswer();
    }
    const [newest] = (Array.isArray(tags) ? tags : [])
      .map((t) => (typeof t?.name === 'string' ? TAG.exec(t.name) : null))
      .filter(Boolean)
      .sort((a, b) => compare(b[1], a[1]));
    if (!newest) throw new UnusableAnswer();
    return { latestVersion: newest[1], releaseUrl: RELEASE_PAGE + newest[0] };
  }
}
