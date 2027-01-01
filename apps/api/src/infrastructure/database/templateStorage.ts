import type { TemplateKind } from "@ngriffin_uk/polychat-schemas";

import { template } from "~/infrastructure/database/schema";
import { requiredColumn, typedColumn } from "~/infrastructure/database/sql";

export const templateColumns = {
  id: template.id,
  created_by_user_id: template.created_by_user_id,
  workspace_id: template.workspace_id,
  project_id: template.project_id,
  kind: typedColumn<TemplateKind>(template.kind),
  capability_id: template.capability_id,
  name: template.name,
  description: template.description,
  configuration: typedColumn<string>(template.configuration),
  status: template.status,
  created_at: template.created_at,
  updated_at: requiredColumn(template.updated_at),
};
