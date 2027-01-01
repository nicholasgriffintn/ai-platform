import * as wireSchemas from "@ngriffin_uk/polychat-schemas";
import * as z from "zod/v4";

function isZodSchema(value: unknown): value is z.core.$ZodType {
  return typeof value === "object" && value !== null && "_zod" in value;
}

function componentName(exportName: string): string {
  const base = exportName.replace(/Schema$/, "");

  return base.charAt(0).toUpperCase() + base.slice(1);
}

class ComponentRegistry extends z.core.$ZodRegistry<z.core.GlobalMeta> {
  private readonly names = new Map<z.core.$ZodType, string>();

  constructor(exports: Record<string, unknown>) {
    super();

    const taken = new Set<string>();

    for (const exportName of Object.keys(exports).toSorted()) {
      const schema = exports[exportName];
      const name = componentName(exportName);

      if (isZodSchema(schema) && !this.names.has(schema) && !taken.has(name)) {
        this.names.set(schema, name);
        taken.add(name);
      }
    }
  }

  override get<TSchema extends z.core.$ZodType>(schema: TSchema) {
    const metadata = z.globalRegistry.get(schema);
    const id = this.names.get(schema);

    return id ? { ...metadata, id } : metadata;
  }

  override has(schema: z.core.$ZodType): boolean {
    return this.names.has(schema) || z.globalRegistry.has(schema);
  }
}

export const openApiSchemaOptions = { options: { metadata: new ComponentRegistry(wireSchemas) } };
