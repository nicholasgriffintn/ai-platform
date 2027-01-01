import z from "zod/v4";

export const createApiKeySchema = z.object({
  name: z.string().min(1, "Name cannot be empty").max(100).optional(),
});

export const apiKeyParamsSchema = z.object({
  api_key_id: z.string().min(1),
});

export const providerParamsSchema = z.object({
  provider_id: z.string().min(1),
});

export const updateProviderCredentialsSchema = z.object({
  apiKey: z.string(),
  secretKey: z.string().nullable().optional(),
  configuration: z.record(z.string(), z.unknown()).optional(),
});

export const apiKeySummarySchema = z.object({
  id: z.string(),
  name: z.string(),
  created_at: z.string(),
});

export const createdApiKeySchema = apiKeySummarySchema.extend({ apiKey: z.string() });

export type ApiKeySummary = z.infer<typeof apiKeySummarySchema>;
export type CreatedApiKey = z.infer<typeof createdApiKeySchema>;
