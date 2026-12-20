// LibreDoc (AGPL-3.0).
import * as path from 'path';
import { promises as fs } from 'fs';
import { Kysely, Migrator, FileMigrationProvider } from 'kysely';
import { Logger } from '@nestjs/common';

export const LIBREDOC_MIGRATION_TABLE = 'libredoc_migrations';
export const LIBREDOC_MIGRATION_LOCK_TABLE = 'libredoc_migrations_lock';
export const LIBREDOC_MIGRATION_FOLDER = path.join(__dirname, 'migrations');

export function createLibredocMigrator(
  db: Kysely<any>,
  migrationFolder: string = LIBREDOC_MIGRATION_FOLDER,
): Migrator {
  return new Migrator({
    db,
    provider: new FileMigrationProvider({ fs, path, migrationFolder }),
    migrationTableName: LIBREDOC_MIGRATION_TABLE,
    migrationLockTableName: LIBREDOC_MIGRATION_LOCK_TABLE,
  });
}

export async function migrateLibredocToLatest(
  db: Kysely<any>,
  logger: Logger,
  migrationFolder: string = LIBREDOC_MIGRATION_FOLDER,
): Promise<void> {
  try {
    await fs.access(migrationFolder);
  } catch {
    logger.log('No LibreDoc migration folder, skipping');
    return;
  }

  const { error, results } = await createLibredocMigrator(
    db,
    migrationFolder,
  ).migrateToLatest();

  if (results && results.length === 0) {
    logger.log('No pending LibreDoc database migrations');
  }

  results?.forEach((it) => {
    if (it.status === 'Success') {
      logger.log(
        `LibreDoc migration "${it.migrationName}" executed successfully`,
      );
    } else if (it.status === 'Error') {
      logger.error(
        `Failed to execute LibreDoc migration "${it.migrationName}"`,
      );
    }
  });

  if (error) {
    logger.error('Failed to run LibreDoc database migration. Exiting program.');
    logger.error(error);
    process.exit(1);
  }
}
