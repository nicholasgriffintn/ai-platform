import z from "zod/v4";

export const MODELS_DEV_API_URL = "https://models.dev/api.json";

const priceSchema = z.object({
  input: z.number().nonnegative().optional(),
  output: z.number().nonnegative().optional(),
  reasoning: z.number().nonnegative().optional(),
  cache_read: z.number().nonnegative().optional(),
  cache_write: z.number().nonnegative().optional(),
});

const costSchema = priceSchema.extend({
  tiers: z
    .array(
      priceSchema.extend({
        tier: z.object({ type: z.string(), size: z.number().int().positive() }),
      }),
    )
    .optional(),
});

const upstreamModelSchema = z.object({
  id: z.string().min(1),
  canonical_model_id: z.string().optional(),
  type: z
    .enum([
      "chat",
      "embedding",
      "image",
      "realtime",
      "reranking",
      "speech",
      "transcription",
      "video",
    ])
    .optional(),
  name: z.string().optional(),
  description: z.string().optional(),
  family: z.string().optional(),
  status: z.enum(["alpha", "beta", "deprecated"]).optional(),
  attachment: z.boolean().optional(),
  temperature: z.boolean().optional(),
  tool_call: z.boolean().optional(),
  structured_output: z.boolean().optional(),
  reasoning: z.boolean().optional(),
  reasoning_options: z
    .array(z.object({ type: z.string(), values: z.array(z.unknown()).optional() }))
    .optional(),
  open_weights: z.boolean().optional(),
  knowledge: z.string().optional(),
  release_date: z.string().optional(),
  last_updated: z.string().optional(),
  modalities: z.object({ input: z.array(z.string()), output: z.array(z.string()) }).optional(),
  limit: z
    .object({
      context: z.number().nonnegative().optional(),
      output: z.number().nonnegative().optional(),
    })
    .optional(),
  cost: costSchema.optional(),
  provider: z
    .object({
      npm: z.string().optional(),
      api: z.string().optional(),
      shape: z.string().optional(),
      recommended_api: z.string().optional(),
    })
    .optional(),
});

const upstreamPayloadSchema = z.record(
  z.string(),
  z.object({
    status: z.string().optional(),
    models: z.record(z.string(), z.unknown()),
  }),
);

export type UpstreamModel = z.infer<typeof upstreamModelSchema>;
export type UpstreamCatalogue = Record<string, UpstreamModel[]>;

export function parseUpstreamCatalogue(
  payload: unknown,
  sources: Iterable<string>,
): UpstreamCatalogue {
  const providers = upstreamPayloadSchema.parse(payload);
  const catalogue: UpstreamCatalogue = {};

  for (const source of new Set(sources)) {
    const provider = providers[source];

    if (!provider || provider.status === "deprecated") {
      continue;
    }

    catalogue[source] = Object.values(provider.models).flatMap((value) => {
      const model = upstreamModelSchema.safeParse(value);

      return model.success ? [model.data] : [];
    });
  }

  return catalogue;
}

export function countUpstreamModels(catalogue: UpstreamCatalogue): number {
  return Object.values(catalogue).reduce((total, models) => total + models.length, 0);
}
