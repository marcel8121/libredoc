// LibreDoc (AGPL-3.0). Derived from LT4-Docs (https://github.com/Lolotron4/LT4-Docs_a_Docmost-Fork, AGPL-3.0).
import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { mkdir, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { EnvironmentService } from '../../integrations/environment/environment.service';
import { LOCAL_STORAGE_PATH } from '../../common/helpers';

@Injectable()
export class StorageCheckService implements OnApplicationBootstrap {
  private readonly logger = new Logger('StorageCheck');

  constructor(private readonly environmentService: EnvironmentService) {}

  async onApplicationBootstrap(): Promise<void> {
    if (this.environmentService.getStorageDriver().toLowerCase() !== 'local') {
      return;
    }
    await this.check(LOCAL_STORAGE_PATH);
  }

  async check(dir: string): Promise<boolean> {
    const probe = join(dir, `.libredoc-write-test-${randomUUID()}`);
    try {
      await mkdir(dir, { recursive: true });
      await writeFile(probe, 'ok');
      await unlink(probe);
      return true;
    } catch (err: any) {
      const uid = typeof process.getuid === 'function' ? process.getuid() : '?';
      const gid = typeof process.getgid === 'function' ? process.getgid() : '?';
      this.logger.error(
        `Storage directory ${dir} is NOT writable (${err?.code ?? ''} ${err?.message ?? err}). ` +
          `Uploads and backups will fail. The app runs as UID ${uid}:${gid}. ` +
          `Fix on the host: chown -R ${uid}:${gid} <directory mounted at /app/data/storage>.`,
      );
      return false;
    }
  }
}
