import { modelConfigItemSchema } from "@ngriffin_uk/polychat-schemas";
import z from "zod/v4";

const modelValuesSchema = modelConfigItemSchema
  .omit({ id: true, provider: true, catalogueModel: true })
  .strict();

export const providerDefinitionSchema = z
  .object({
    upstream: z.string().optional(),
    include: z.string().optional(),
    exclude: z.array(z.string()).optional(),
    defaults: modelValuesSchema.partial().optional(),
    rules: z
      .array(z.object({ match: z.string(), values: modelValuesSchema.partial() }).strict())
      .optional(),
    overrides: z.record(z.string(), modelValuesSchema.partial()).optional(),
    models: z.record(z.string(), modelValuesSchema).optional(),
  })
  .strict();

export type ProviderDefinition = z.infer<typeof providerDefinitionSchema>;
export type ProviderDefinitions = Record<string, ProviderDefinition>;
