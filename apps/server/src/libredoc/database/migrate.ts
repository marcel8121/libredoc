// LibreDoc (AGPL-3.0).
import { Kysely } from 'kysely';
import { run } from 'kysely-migration-cli';
import * as dotenv from 'dotenv';
import { PostgresJSDialect } from 'kysely-postgres-js';
import postgres = require('postgres');
import { envPath, normalizePostgresUrl } from '../../common/helpers';
import {
  createLibredocMigrator,
  LIBREDOC_MIGRATION_FOLDER,
} from './libredoc-migrator';

dotenv.config({ path: envPath });

const db = new Kysely<any>({
  dialect: new PostgresJSDialect({
    postgres: postgres(normalizePostgresUrl(process.env.DATABASE_URL)),
  }),
});

run(db, createLibredocMigrator(db), LIBREDOC_MIGRATION_FOLDER);
