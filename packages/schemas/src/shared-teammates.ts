import z from "zod/v4";

import { listSchema } from "./platform/list.js";
import { queryBooleanSchema, queryListSchema } from "./platform/query.js";

export const sharedTeammateSummarySchema = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string().nullish(),
  avatar_url: z.string().nullish(),
  category: z.string().nullish(),
  tags: z.union([z.string(), z.array(z.string())]).nullish(),
  rating_average: z.union([z.string(), z.number()]).nullish(),
  rating_count: z.number().nullish(),
  usage_count: z.number().nullish(),
  author_name: z.string().nullish(),
  author_avatar_url: z.string().nullish(),
});

export type SharedTeammateSummary = z.infer<typeof sharedTeammateSummarySchema>;

export const shareTeammateSchema = z.object({
  agent_id: z.string().meta({ description: "ID of the teammate to share" }),
  name: z.string().meta({ description: "Public name for the shared teammate" }),
  description: z
    .string()
    .optional()
    .meta({ description: "Public description for the shared teammate" }),
  avatar_url: z.url().optional().meta({ description: "Avatar URL for the shared teammate" }),
  category: z.string().optional().meta({ description: "Category for the shared teammate" }),
  tags: z.array(z.string()).optional().meta({ description: "Tags for the shared teammate" }),
});

export const updateSharedTeammateSchema = z.object({
  name: z.string().optional().meta({ description: "Updated name for the shared teammate" }),
  description: z
    .string()
    .optional()
    .meta({ description: "Updated description for the shared teammate" }),
  avatar_url: z
    .url()
    .optional()
    .meta({ description: "Updated avatar URL for the shared teammate" }),
  category: z.string().optional().meta({ description: "Updated category for the shared teammate" }),
  tags: z
    .array(z.string())
    .optional()
    .meta({ description: "Updated tags for the shared teammate" }),
});

export const rateTeammateSchema = z.object({
  rating: z.int().min(1).max(5).meta({ description: "Rating from 1 to 5 stars" }),
  review: z.string().optional().meta({ description: "Optional review text" }),
});

export const sharedTeammateFiltersSchema = z.object({
  category: z.string().optional().meta({ description: "Filter by category" }),
  tags: queryListSchema(z.string()).optional().meta({ description: "Filter by tags" }),
  search: z.string().optional().meta({ description: "Search query" }),
  featured: queryBooleanSchema.optional().meta({ description: "Show only featured teammates" }),
  limit: z.coerce
    .number()
    .int()
    .positive()
    .max(100)
    .prefault(20)
    .optional()
    .meta({ description: "Number of results to return" }),
  offset: z.coerce
    .number()
    .int()
    .min(0)
    .prefault(0)
    .optional()
    .meta({ description: "Number of results to skip" }),
  sort_by: z
    .enum(["recent", "popular", "rating"])
    .prefault("recent")
    .optional()
    .meta({ description: "Sort order" }),
});

export const featuredTeammatesSchema = z.object({
  limit: z.coerce
    .number()
    .min(1)
    .max(50)
    .prefault(10)
    .optional()
    .meta({ description: "Number of featured teammates to return" }),
});

export const teammateRatingsSchema = z.object({
  limit: z.coerce
    .number()
    .min(1)
    .max(50)
    .prefault(10)
    .optional()
    .meta({ description: "Number of ratings to return" }),
});

export const setTeammateFeaturedSchema = z.object({
  featured: z.boolean().meta({ description: "Whether to feature the teammate" }),
});

export const moderateTeammateSchema = z.object({
  is_public: z.boolean().meta({ description: "Whether the teammate should be public" }),
  reason: z.string().optional().meta({ description: "Reason for moderation action" }),
});

export const sharedTeammateSchema = z.object({
  id: z.string(),
  teammate_id: z.string(),
  user_id: z.number().int(),
  name: z.string(),
  description: z.string(),
  avatar_url: z.string().nullable(),
  category: z.string().nullable(),
  tags: z.union([z.string(), z.array(z.string())]).nullable(),
  is_featured: z.union([z.boolean(), z.number()]).nullable(),
  is_public: z.union([z.boolean(), z.number()]).nullable(),
  usage_count: z.number().nullable(),
  rating_count: z.number().nullable(),
  rating_average: z.union([z.string(), z.number()]).nullable(),
  template_data: z.unknown(),
  created_at: z.string(),
  updated_at: z.string().nullable(),
  author_name: z.string().optional(),
  author_avatar_url: z.string().nullable().optional(),
});

export const sharedTeammateListSchema = listSchema(sharedTeammateSchema).extend({
  categories: z.array(z.string()).optional(),
  tags: z.array(z.string()).optional(),
});

export const teammateInstallSchema = z.object({
  id: z.string(),
  shared_teammate_id: z.string(),
  user_id: z.number().int(),
  teammate_id: z.string(),
  created_at: z.string(),
});

export const teammateRatingSchema = z.object({
  id: z.string(),
  shared_teammate_id: z.string(),
  user_id: z.number().int(),
  rating: z.number(),
  review: z.string().nullable(),
  created_at: z.string(),
  updated_at: z.string().nullable(),
});

export const teammateRatingListSchema = listSchema(
  teammateRatingSchema.extend({ author_name: z.string() }),
);

export const installedSharedTeammateSchema = z.object({
  teammate: z.object({ id: z.string(), name: z.string() }).loose(),
  install: teammateInstallSchema,
});

export const teammateUninstalledResponseSchema = z.object({ uninstalled: z.boolean() });
export const teammateFeaturedResponseSchema = z.object({ featured: z.boolean() });
