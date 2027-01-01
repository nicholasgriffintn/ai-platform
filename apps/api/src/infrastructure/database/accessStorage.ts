import { sql } from "drizzle-orm";

import { scopedConfiguration } from "~/infrastructure/database/schema";
import { requiredColumn, typedColumn } from "~/infrastructure/database/sql";

export const WORKSPACE_INVITATION_COLUMNS = `id, workspace_id, email, role, token_hash,
  status, created_by_user_id AS invited_by, accepted_by, expires_at, accepted_at, created_at, updated_at`;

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
