import z from "zod/v4";

export const queryBooleanSchema = z.enum(["true", "false"]).transform((value) => value === "true");

export const queryListSchema = <TSchema extends z.ZodType>(schema: TSchema) =>
  z.preprocess(
    (value) => (typeof value === "string" ? value.split(",").filter(Boolean) : value),
    z.array(schema),
  );
