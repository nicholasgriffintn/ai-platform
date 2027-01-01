import { getTableColumns } from "drizzle-orm";

import { teammates, template, userResourceState } from "~/infrastructure/database/schema";
import { requiredColumn, typedColumn } from "~/infrastructure/database/sql";

export const teammateColumns = {
  ...getTableColumns(teammates),
  servers: typedColumn<string | null>(teammates.servers),
  few_shot_examples: typedColumn<string | null>(teammates.few_shot_examples),
  enabled_tools: typedColumn<string | null>(teammates.enabled_tools),
  skill_ids: typedColumn<string | null>(teammates.skill_ids),
};

export const sharedTeammateColumns = {
  id: requiredColumn(template.publication_id),
  teammate_id: requiredColumn(template.source_teammate_id),
  user_id: template.created_by_user_id,
  name: template.name,
  description: requiredColumn(template.description),
  avatar_url: template.avatar_url,
  category: template.category,
  tags: typedColumn<string | null>(template.tags),
  is_featured: template.is_featured,
  is_public: template.is_public,
  usage_count: template.usage_count,
  rating_count: template.rating_count,
  rating_average: template.rating_average,
  template_data: typedColumn<string>(template.configuration),
  created_at: template.created_at,
  updated_at: template.updated_at,
};

export const teammateInstallColumns = {
  id: userResourceState.id,
  shared_teammate_id: requiredColumn(userResourceState.publication_id),
  user_id: userResourceState.user_id,
  teammate_id: requiredColumn(userResourceState.teammate_id),
  created_at: requiredColumn(userResourceState.created_at),
};

export const teammateRatingColumns = {
  id: userResourceState.id,
  shared_teammate_id: requiredColumn(userResourceState.publication_id),
  user_id: userResourceState.user_id,
  rating: requiredColumn(userResourceState.rating),
  review: userResourceState.note,
  created_at: requiredColumn(userResourceState.created_at),
  updated_at: userResourceState.updated_at,
};
