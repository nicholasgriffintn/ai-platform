import { sql } from "drizzle-orm";

import { resourceGrant, scopedConfiguration } from "~/infrastructure/database/schema";
import { requiredColumn, typedColumn } from "~/infrastructure/database/sql";
import type { WorkspaceInvitationRow } from "~/modules/workspaces/infrastructure/WorkspaceRepository";

export const workspaceInvitationColumns = {
  id: resourceGrant.id,
  workspace_id: requiredColumn(resourceGrant.workspace_id),
  email: requiredColumn(resourceGrant.email),
  role: typedColumn<WorkspaceInvitationRow["role"]>(resourceGrant.role),
  token_hash: requiredColumn(resourceGrant.token_hash),
  status: requiredColumn(resourceGrant.status),
  invited_by: requiredColumn(resourceGrant.created_by_user_id),
  accepted_by: resourceGrant.accepted_by,
  expires_at: requiredColumn(resourceGrant.expires_at),
  accepted_at: resourceGrant.accepted_at,
  created_at: resourceGrant.created_at,
  updated_at: resourceGrant.updated_at,
};

export const reviewPolicyColumns = {
  id: scopedConfiguration.id,
  workspace_id: requiredColumn(scopedConfiguration.workspace_id),
  project_id: requiredColumn(scopedConfiguration.project_id),
  owner_user_id: requiredColumn(scopedConfiguration.owner_user_id),
  provider: scopedConfiguration.target_kind,
  connection_id: requiredColumn(scopedConfiguration.connection_id),
  account_id: requiredColumn(scopedConfiguration.account_id),
  repository: requiredColumn(scopedConfiguration.target_id),
  enabled: typedColumn<number>(scopedConfiguration.enabled),
  token_budget: sql<number>`json_extract(${scopedConfiguration.payload}, '$.token_budget')`,
  revision: requiredColumn(scopedConfiguration.revision),
};
