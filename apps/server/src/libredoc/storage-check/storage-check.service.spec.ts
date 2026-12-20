import { mkdtemp, readdir, rm, chmod } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { StorageCheckService } from './storage-check.service';

describe('StorageCheckService', () => {
  const service = new StorageCheckService({
    getStorageDriver: () => 'local',
  } as any);
  let dir: string;

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'libredoc-storage-'));
  });

  afterEach(async () => {
    await chmod(dir, 0o700).catch(() => undefined);
    await rm(dir, { recursive: true, force: true });
  });

  it('returns true for a writable directory and leaves no file behind', async () => {
    expect(await service.check(dir)).toBe(true);
    expect(await readdir(dir)).toEqual([]);
  });

  it('creates a missing directory', async () => {
    expect(await service.check(join(dir, 'a', 'b'))).toBe(true);
  });

  const asRoot = typeof process.getuid === 'function' && process.getuid() === 0;
  (asRoot ? it.skip : it)('returns false (does not throw) for a read-only directory', async () => {
    await chmod(dir, 0o500);
    expect(await service.check(dir)).toBe(false);
  });
});
