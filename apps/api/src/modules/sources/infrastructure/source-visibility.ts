import { type SQL, sql, type SQLWrapper } from "drizzle-orm";

import {
  project,
  providerConnection,
  resourceGrant,
  scopedConfiguration,
  sourceKnowledgeSync,
} from "~/infrastructure/database/schema";

export interface SourceVisibilityColumns {
  connection_id: SQLWrapper;
  created_by_user_id: SQLWrapper;
  metadata: SQLWrapper;
  project_id: SQLWrapper;
}

export function sourceIsVisible(source: SourceVisibilityColumns): SQL {
  return sql`(${source.connection_id} IS NULL OR EXISTS (
    SELECT 1 FROM ${providerConnection} WHERE ${providerConnection.id} = ${source.connection_id}
      AND ${providerConnection.status} = 'connected' AND ${providerConnection.user_id} = ${source.created_by_user_id}
  )) AND (json_type(${source.metadata}, '$.syncId') IS NOT 'text' OR EXISTS (
    SELECT 1 FROM ${sourceKnowledgeSync}
    WHERE ${sourceKnowledgeSync.id} = json_extract(${source.metadata}, '$.syncId')
      AND ${sourceKnowledgeSync.status} = 'active'
      AND ${sourceKnowledgeSync.user_id} = ${source.created_by_user_id}
        AND ${sourceKnowledgeSync.connection_id} = ${source.connection_id}
      AND ((${sourceKnowledgeSync.project_id} IS NOT NULL AND ${sourceKnowledgeSync.project_id} = ${source.project_id}
          AND EXISTS (SELECT 1 FROM ${project} JOIN ${resourceGrant} ON ${resourceGrant.kind} = 'membership'
            AND ${resourceGrant.workspace_id} = ${project.workspace_id}
              AND ${resourceGrant.user_id} = ${sourceKnowledgeSync.user_id}
            AND ${resourceGrant.role} IN ('owner', 'admin') WHERE ${project.id} = ${sourceKnowledgeSync.project_id})
          AND EXISTS (SELECT 1 FROM ${scopedConfiguration}
            WHERE ${scopedConfiguration.kind} = 'capability' AND ${scopedConfiguration.attached} = 1
            AND ${scopedConfiguration.project_id} = ${sourceKnowledgeSync.project_id}
              AND ${scopedConfiguration.target_kind} = 'recipe'
            AND ${scopedConfiguration.target_id} = ${sourceKnowledgeSync.recipe_id}
              AND ${scopedConfiguration.excluded} = 0))
        OR (${sourceKnowledgeSync.project_id} IS NULL AND ${source.project_id} IS NULL
          AND ${sourceKnowledgeSync.collection_id} IS NOT NULL))
  ))`;
}
