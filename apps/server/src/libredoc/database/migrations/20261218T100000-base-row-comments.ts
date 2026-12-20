// LibreDoc (AGPL-3.0).
import { Kysely, sql } from 'kysely';

export async function up(db: Kysely<any>): Promise<void> {
  await db.schema
    .createTable('libredoc_base_row_comments')
    .addColumn('id', 'uuid', (col) => col.primaryKey().defaultTo(sql`gen_uuid_v7()`))
    .addColumn('workspace_id', 'uuid', (col) => col.references('workspaces.id').onDelete('cascade').notNull())
    .addColumn('page_id', 'uuid', (col) => col.references('pages.id').onDelete('cascade').notNull())
    .addColumn('row_id', 'uuid', (col) => col.references('base_rows.id').onDelete('cascade').notNull())
    .addColumn('creator_id', 'uuid', (col) => col.references('users.id').onDelete('set null'))
    .addColumn('content', 'text', (col) => col.notNull())
    .addColumn('created_at', 'timestamptz', (col) => col.notNull().defaultTo(sql`now()`))
    .addColumn('updated_at', 'timestamptz', (col) => col.notNull().defaultTo(sql`now()`))
    .execute();

  await db.schema
    .createIndex('libredoc_base_row_comments_row_idx')
    .on('libredoc_base_row_comments')
    .columns(['row_id', 'id'])
    .execute();
  await db.schema
    .createIndex('libredoc_base_row_comments_page_idx')
    .on('libredoc_base_row_comments')
    .column('page_id')
    .execute();
}

export async function down(db: Kysely<any>): Promise<void> {
  await db.schema.dropTable('libredoc_base_row_comments').execute();
}
