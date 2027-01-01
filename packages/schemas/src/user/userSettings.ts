import * as z from "zod/v4";

import { speechExpressivenessSchema, transcriptionVocabularySchema } from "../audio.js";
import { bedrockManagedAgentTargetSchema } from "../bedrock-managed-agents.js";
import { computeSiteSchema } from "../compute-sites.js";
import { modelTierSchema } from "../model-lineup.js";
import { petModelOverridesSchema } from "../pets.js";
import { listSchema } from "../platform/list.js";
import { responseStyleSchema } from "../response-style.js";
import { searchProviderSchema } from "../search.js";
import { toolRulesSchema } from "../tool-rules.js";

export const MEMORY_PROVIDERS = ["documents", "hindsight", "honcho"] as const;
export const memoryProviderSchema = z.enum(MEMORY_PROVIDERS);

export const guardrailsProviderIds = ["model", "bedrock", "shieldstral"] as const;

export const guardrailsProviderSchema = z.enum(guardrailsProviderIds);
export type GuardrailsProviderId = z.infer<typeof guardrailsProviderSchema>;
export const DEFAULT_GUARDRAILS_PROVIDER: GuardrailsProviderId = "model";
export const DEFAULT_GUARDRAILS_ENABLED = true;

export const updateUserSettingsResponseSchema = z.object({
  success: z.boolean(),
  message: z.string(),
});

export const embeddingProviderSchema = z.enum(["vectorize", "s3vectors", "dynamodb-vectors"]);
export const s3VectorsBucketNameSchema = z
  .string()
  .trim()
  .regex(/^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/);
export const s3VectorsIndexNameSchema = z
  .string()
  .trim()
  .regex(/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/);
export const awsRegionSchema = z
  .string()
  .trim()
  .max(64)
  .regex(/^[a-z]{2}(?:-[a-z0-9]+)+-\d$/);

export const dynamoDbVectorResourceNameSchema = z
  .string()
  .trim()
  .min(3)
  .max(255)
  .regex(/^[a-zA-Z0-9_.-]+$/);
export const dynamoDbVectorConfigurationSchema = z
  .object({
    tableName: dynamoDbVectorResourceNameSchema,
    indexName: dynamoDbVectorResourceNameSchema,
    region: awsRegionSchema,
  })
  .strict();

export const onboardingSeenSchema = z.array(z.string());

export const lastModelSelectionSchema = z
  .object({
    modelId: z.string().trim().min(1).max(512),
    name: z.string().trim().min(1).max(512),
    provider: z.string().max(128).optional(),
    computeSite: computeSiteSchema,
    machineId: z.string().trim().min(1).max(256).optional(),
    locationLabel: z.string().trim().min(1).max(512),
    originInstallationId: z.string().max(128).optional(),
  })
  .refine((selection) => selection.computeSite !== "machine" || Boolean(selection.machineId), {
    message: "A machine selection requires a machine ID",
    path: ["machineId"],
  });
export type LastModelSelection = z.infer<typeof lastModelSelectionSchema>;

export const updateUserSettingsSchema = z
  .object({
    nickname: z.string().nullable().optional(),
    job_role: z.string().nullable().optional(),
    location: z.string().trim().max(120).nullable().optional(),
    traits: z.string().nullable().optional(),
    preferences: z.string().nullable().optional(),
    response_style: responseStyleSchema.optional(),
    tracking_enabled: z.boolean().optional(),
    advertise_machines: z.boolean().optional(),
    share_machines_with_work: z.boolean().optional(),
    guardrails_enabled: z.boolean().optional(),
    guardrails_provider: guardrailsProviderSchema.optional(),
    bedrock_guardrail_id: z.string().optional(),
    bedrock_guardrail_version: z.string().optional(),
    embedding_provider: embeddingProviderSchema.optional(),
    bedrock_knowledge_base_id: z.string().optional(),
    bedrock_knowledge_base_custom_data_source_id: z.string().optional(),
    bedrock_agent_runtime_arn: z.string().trim().optional(),
    bedrock_agent_role_arn: z.string().trim().optional(),
    s3vectors_bucket_name: s3VectorsBucketNameSchema.optional(),
    s3vectors_index_name: s3VectorsIndexNameSchema.optional(),
    s3vectors_region: awsRegionSchema.optional(),
    dynamodb_vectors_table_name: dynamoDbVectorResourceNameSchema.optional(),
    dynamodb_vectors_index_name: dynamoDbVectorResourceNameSchema.optional(),
    dynamodb_vectors_region: awsRegionSchema.optional(),
    memories_save_enabled: z.boolean().optional(),
    memories_chat_history_enabled: z.boolean().optional(),
    temporary_chats_default: z.boolean().optional(),
    web_search_enabled: z.boolean().optional(),
    source_search_enabled: z.boolean().optional(),
    memory_provider: memoryProviderSchema.optional(),
    transcription_vocabulary: transcriptionVocabularySchema.optional(),
    speech_voice: z.string().trim().min(1).max(128).nullable().optional(),
    speech_expressiveness: speechExpressivenessSchema.nullable().optional(),
    search_provider: z.union([searchProviderSchema, z.literal("")]).optional(),
    sandbox_model: z.string().nullable().optional(),
    default_model_tier: modelTierSchema.nullable().optional(),
    default_model_id: z.string().trim().min(1).nullable().optional(),
    default_compute_site: computeSiteSchema.nullable().optional(),
    last_model_selection: lastModelSelectionSchema.nullable().optional(),
    pet_source: z.enum(["preset", "custom"]).optional(),
    pet_id: z.string().trim().min(1).max(60).optional(),
    pet_travel_enabled: z.boolean().optional(),
    pet_animation_enabled: z.boolean().optional(),
    pet_model_overrides: petModelOverridesSchema.optional(),
    tool_rules: toolRulesSchema.optional(),
    onboarding_seen: onboardingSeenSchema.optional(),
  })
  .superRefine((settings, context) => {
    if (settings.bedrock_agent_runtime_arn || settings.bedrock_agent_role_arn) {
      const target = bedrockManagedAgentTargetSchema.safeParse({
        runtimeArn: settings.bedrock_agent_runtime_arn ?? "",
        roleArn: settings.bedrock_agent_role_arn ?? "",
      });

      for (const issue of target.success ? [] : target.error.issues) {
        context.addIssue({
          code: "custom",
          path: [
            issue.path[0] === "roleArn" ? "bedrock_agent_role_arn" : "bedrock_agent_runtime_arn",
          ],
          message: issue.message,
        });
      }
    }

    if (settings.embedding_provider === "dynamodb-vectors") {
      for (const field of [
        "dynamodb_vectors_table_name",
        "dynamodb_vectors_index_name",
        "dynamodb_vectors_region",
      ] as const) {
        if (!settings[field]) {
          context.addIssue({
            code: "custom",
            path: [field],
            message: "DynamoDB Vectors configuration is required when selecting this provider",
          });
        }
      }
    }

    if (settings.embedding_provider !== "s3vectors") {
      return;
    }

    for (const field of [
      "s3vectors_bucket_name",
      "s3vectors_index_name",
      "s3vectors_region",
    ] as const) {
      if (!settings[field]) {
        context.addIssue({
          code: "custom",
          path: [field],
          message: "S3 Vectors configuration is required when selecting this provider",
        });
      }
    }
  });

export const providerConfigurationFieldSchema = z.object({
  key: z.string(),
  label: z.string(),
  type: z.enum(["text", "password"]),
  required: z.boolean().optional(),
  placeholder: z.string().optional(),
  description: z.string().optional(),
  helpText: z.string().optional(),
  helpUrl: z.string().url().optional(),
  helpLinkLabel: z.string().optional(),
});

export const providerQuotaStateSchema = z.object({
  exhaustedAt: z.string(),
  remaining: z.number().nullable(),
  retryAt: z.string().nullable(),
});

export const providerSettingSchema = z.object({
  id: z.string(),
  provider_id: z.string(),
  type: z.enum(["chat", "messaging", "decision", "embedding"]),
  name: z.string(),
  description: z.string().optional(),
  enabled: z.boolean(),
  hasApiKey: z.boolean(),
  quota: providerQuotaStateSchema.nullable(),
  configurationFields: z.array(providerConfigurationFieldSchema).optional(),
  configurationValues: z.record(z.string(), z.string()).optional(),
  webhookUrl: z.string().optional(),
  helpUrl: z.string().url().optional(),
  helpLinkLabel: z.string().optional(),
});

export const providerSyncStatusSchema = z.object({
  required: z.boolean(),
  missingProviderIds: z.array(z.string()),
});

export const providerSettingListSchema = listSchema(providerSettingSchema).extend({
  sync_status: providerSyncStatusSchema,
});

export type ProviderQuotaState = z.infer<typeof providerQuotaStateSchema>;
export type ProviderSetting = z.infer<typeof providerSettingSchema>;
export type ProviderSyncStatus = z.infer<typeof providerSyncStatusSchema>;

export const providerSettingsSchema = z.object({
  id: z.string(),
  name: z.string(),
  type: z.string(),
  description: z.string().optional(),
  provider_id: z.string().optional(),
  enabled: z.boolean(),
  hasApiKey: z.boolean().optional(),
  apiKey: z.string().optional(),
  secretKey: z.string().optional(),
  baseUrl: z.string().optional(),
  customHeaders: z.record(z.string(), z.string()).optional(),
});

export const ACCOUNT_EXPORT_NEXT_HEADER = "X-Export-Next-After";

export const accountExportFilesQuerySchema = z
  .object({
    after: z.string().regex(/^[a-z]+:.{1,200}$/),
  })
  .strict();
