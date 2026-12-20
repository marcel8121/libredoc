// LibreDoc (AGPL-3.0).
import { sql } from 'kysely';
import { KyselyTransaction } from '@docmost/db/types/kysely.types';

export interface BaseCopyResult {
  bases: number;
  properties: number;
  views: number;
  rows: number;
}

export async function copyBasesForPages(
  trx: KyselyTransaction,
  pageIdMap: Map<string, string>,
  userId: string,
): Promise<BaseCopyResult> {
  const result: BaseCopyResult = { bases: 0, properties: 0, views: 0, rows: 0 };
  const oldIds = [...pageIdMap.keys()];
  if (oldIds.length === 0) return result;

  const bases = await (trx as any)
    .selectFrom('pages')
    .select(['id', 'workspaceId', 'baseSchemaVersion'])
    .where('id', 'in', oldIds)
    .where('isBase', '=', true)
    .execute();

  for (const base of bases as { id: string; workspaceId: string; baseSchemaVersion: number }[]) {
    const newId = pageIdMap.get(base.id);
    if (!newId) continue;
    await sql`UPDATE pages SET is_base = true, base_schema_version = ${base.baseSchemaVersion}
              WHERE id = ${newId}::uuid AND workspace_id = ${base.workspaceId}::uuid`.execute(trx);

    const props = await sql`
      INSERT INTO base_properties (id, page_id, name, type, position, type_options, is_primary, schema_version, workspace_id)
      SELECT id, ${newId}::uuid, name, type, position, type_options, is_primary, schema_version, workspace_id
      FROM base_properties
      WHERE page_id = ${base.id}::uuid AND workspace_id = ${base.workspaceId}::uuid AND deleted_at IS NULL
        AND type <> 'relation'`.execute(trx);

    const views = await sql`
      INSERT INTO base_views (page_id, name, type, position, config, workspace_id, creator_id)
      SELECT ${newId}::uuid, name, type, position, config, workspace_id, ${userId}::uuid
      FROM base_views
      WHERE page_id = ${base.id}::uuid AND workspace_id = ${base.workspaceId}::uuid`.execute(trx);

    const rows = await sql`
      INSERT INTO base_rows (page_id, cells, position, creator_id, last_updated_by_id, workspace_id)
      SELECT ${newId}::uuid, cells, position, ${userId}::uuid, ${userId}::uuid, workspace_id
      FROM base_rows
      WHERE page_id = ${base.id}::uuid AND workspace_id = ${base.workspaceId}::uuid AND deleted_at IS NULL`.execute(trx);

    result.bases += 1;
    result.properties += Number(props.numAffectedRows ?? 0);
    result.views += Number(views.numAffectedRows ?? 0);
    result.rows += Number(rows.numAffectedRows ?? 0);
  }
  return result;
}
