// LibreDoc (AGPL-3.0).
import { Kysely, sql } from 'kysely';

export async function up(db: Kysely<any>): Promise<void> {
  await db.schema
    .createTable('libredoc_base_row_attachments')
    .addColumn('id', 'uuid', (col) => col.primaryKey().defaultTo(sql`gen_uuid_v7()`))
    .addColumn('workspace_id', 'uuid', (col) => col.references('workspaces.id').onDelete('cascade').notNull())
    .addColumn('page_id', 'uuid', (col) => col.references('pages.id').onDelete('cascade').notNull())
    .addColumn('row_id', 'uuid', (col) => col.references('base_rows.id').onDelete('cascade').notNull())
    .addColumn('attachment_id', 'uuid', (col) => col.references('attachments.id').onDelete('cascade').notNull().unique())
    .addColumn('creator_id', 'uuid', (col) => col.references('users.id').onDelete('set null'))
    .addColumn('created_at', 'timestamptz', (col) => col.notNull().defaultTo(sql`now()`))
    .execute();

  await db.schema
    .createIndex('libredoc_base_row_attachments_row_idx')
    .on('libredoc_base_row_attachments')
    .columns(['row_id', 'id'])
    .execute();
  await db.schema
    .createIndex('libredoc_base_row_attachments_page_idx')
    .on('libredoc_base_row_attachments')
    .column('page_id')
    .execute();
}

export async function down(db: Kysely<any>): Promise<void> {
  await db.schema.dropTable('libredoc_base_row_attachments').execute();
}
