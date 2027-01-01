import z from "zod/v4";

import { listSchema } from "./platform/list.js";
import { teachingRecordingIdSchema } from "./teammate-computers.js";

export const SKILL_LOAD_TOOL_NAME = "load_skill";
export const SKILL_SAVE_TOOL_NAME = "save_skill";

export const skillCategorySchema = z.enum([
  "Output",
  "Automation",
  "Research",
  "Reasoning",
  "Development",
  "Communication",
  "Data",
  "Guide",
  "Other",
]);

export const skillRequirementSchema = z.object({
  modelCapabilities: z.array(z.string()).default([]),
  tools: z.array(z.string()).default([]),
  suggestedTools: z.array(z.string()).default([]),
});

export const skillSourceSchema = z.enum(["built-in", "user-authored"]);

export const authoredSkillProvenanceSchema = z
  .object({
    source: z.literal("user-authored"),
    scope: z.enum(["personal", "project"]),
    skill: z.string().min(1),
    revisionId: z.string().min(1),
    revision: z.number().int().positive(),
  })
  .strict();

export const skillIdSchema = z
  .string()
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "Skill ids are kebab-case")
  .max(64);

export const skillResourceSummarySchema = z.object({
  path: z.string().min(1).max(512),
  kind: z.enum(["reference", "script", "asset", "file"]),
  size: z.number().int().nonnegative().optional(),
  encoding: z.enum(["text", "base64"]).optional(),
  mimeType: z.string().min(1).optional(),
});

export const skillActivationSchema = z.enum(["on-demand", "per-message"]);

export const skillSummarySchema = z.object({
  id: skillIdSchema,
  name: z.string().min(1).max(80),
  description: z.string().min(1).max(1024),
  category: skillCategorySchema,
  tags: z.array(z.string()).default([]),
  alwaysOn: z.boolean().default(false),
  activation: skillActivationSchema.optional(),
  userInvocable: z.boolean().default(true),
  disableModelInvocation: z.boolean().default(false),
  requirement: skillRequirementSchema,
  source: skillSourceSchema.optional(),
});

export const skillAvailabilityStateSchema = z.enum(["ready", "disabled", "unavailable"]);

export const skillAvailabilitySchema = skillSummarySchema.extend({
  state: skillAvailabilityStateSchema,
  reason: z.string().min(1),
});

export const skillAvailabilityResponseSchema = z.object({
  skills: z.array(skillAvailabilitySchema),
});

export const setSkillEnabledSchema = z.object({
  enabled: z.boolean(),
});

export function isNormalisedSkillResourcePath(path: string): boolean {
  return (
    path.length <= 512 &&
    !/\p{Cc}/u.test(path) &&
    !path.startsWith("/") &&
    !path.includes("\\") &&
    !path.includes("\0") &&
    !path.split("/").some((part) => part === "" || part === "." || part === "..")
  );
}

export const authoredSkillResourceSchema = z.object({
  path: z
    .string()
    .min(1)
    .max(512)
    .regex(
      /^(references|scripts|assets)\/[^/]+(?:\/[^/]+)*$/,
      "Resource paths live under references/, scripts/, or assets/",
    )
    .refine(isNormalisedSkillResourcePath, "Resource paths must be normalised and relative"),
  content: z
    .string()
    .min(1)
    .max(128 * 1024),
});

export const MAX_AUTHORED_SKILL_BUNDLE_BYTES = 4 * 1024 * 1024;

export const authoredSkillInputSchema = z.object({
  content: z
    .string()
    .min(1)
    .max(128 * 1024),
  resources: z.array(authoredSkillResourceSchema).max(32).optional(),
});

export const saveSkillInputSchema = z.object({
  name: skillIdSchema.describe("Kebab-case name for the skill, which is how it is loaded later."),
  description: z
    .string()
    .trim()
    .min(1)
    .max(1024)
    .describe("One line saying when this skill should be used, read before the instructions are."),
  instructions: z
    .string()
    .trim()
    .min(1)
    .max(64 * 1024)
    .describe("The playbook itself, in Markdown, written for whoever runs it next."),
  applyAutomatically: z
    .boolean()
    .optional()
    .describe(
      "Apply these instructions to every message they clearly help with, without loading them first. Only for short instructions of at most 2 KB, such as a writing style or a standing preference.",
    ),
  userInvocable: z
    .boolean()
    .optional()
    .describe("Offer the skill as a /command in the composer. Defaults to true."),
  disableModelInvocation: z
    .boolean()
    .optional()
    .describe("True if only the user may start it, e.g. a workflow with side effects."),
});

export type SaveSkillInput = z.infer<typeof saveSkillInputSchema>;

export const authoredSkillChangeNoteSchema = z.string().trim().min(1).max(1024);

export const authoredSkillDraftInputSchema = authoredSkillInputSchema.extend({
  expectedStateVersion: z.number().int().positive(),
  changeNote: authoredSkillChangeNoteSchema.optional(),
});

export const teachingSkillDraftInputSchema = z.object({
  teammateContextId: z.string().min(1),
  recordingId: teachingRecordingIdSchema,
  computerFence: z.number().int().positive(),
  name: skillIdSchema,
  description: z.string().trim().min(1).max(1024),
  steps: z.array(z.string().trim().min(1).max(2000)).max(50).default([]),
});

export const authoredSkillScopeSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("personal") }),
  z.object({ type: z.literal("project"), projectId: z.string().min(1) }),
]);

export const authoredSkillSchema = z.object({
  id: z.string().min(1),
  name: skillIdSchema,
  description: z.string().min(1).max(1024),
  scope: authoredSkillScopeSchema,
  createdByUserId: z.number().int().positive(),
  createdAt: z.string(),
  updatedAt: z.string().nullable(),
});

export const authoredSkillRevisionSchema = z.object({
  id: z.string().min(1),
  skillId: z.string().min(1),
  revision: z.number().int().positive(),
  digest: z.string().regex(/^[a-f0-9]{64}$/),
  size: z.number().int().nonnegative().max(MAX_AUTHORED_SKILL_BUNDLE_BYTES),
  description: z.string().min(1).max(1024),
  changeNote: z.string().min(1).max(1024).nullable(),
  sourceSkillId: z.string().min(1).nullable(),
  sourceRevisionId: z.string().min(1).nullable(),
  createdByUserId: z.number().int().positive(),
  createdAt: z.string(),
});

export const authoredSkillStateSchema = z.object({
  draftRevisionId: z.string().min(1),
  stableRevisionId: z.string().min(1),
  stateVersion: z.number().int().positive(),
});

export const authoredSkillDocumentSchema = authoredSkillSchema.extend({
  content: z.string().min(1),
  resources: z.array(authoredSkillResourceSchema).default([]),
});

export const authoredSkillVersionedDocumentSchema = authoredSkillDocumentSchema.extend({
  revision: authoredSkillRevisionSchema,
  state: authoredSkillStateSchema,
});

export const authoredSkillHistoryResponseSchema = z.object({
  skill: authoredSkillSchema,
  state: authoredSkillStateSchema,
  revisions: z.array(authoredSkillRevisionSchema),
});

export const authoredSkillPromotionInputSchema = z.object({
  revisionId: z.string().min(1),
  expectedStateVersion: z.number().int().positive(),
});

export const authoredSkillRollbackInputSchema = authoredSkillPromotionInputSchema.extend({
  changeNote: authoredSkillChangeNoteSchema.optional(),
});

export const authoredSkillImportInputSchema = z.object({
  source: z.object({
    scope: authoredSkillScopeSchema,
    skillId: skillIdSchema,
    revisionId: z.string().min(1),
  }),
});

export const authoredSkillListSchema = listSchema(authoredSkillSchema);
export const authoredSkillRevisionListSchema = listSchema(authoredSkillRevisionSchema).extend({
  skill: authoredSkillSchema,
  state: authoredSkillStateSchema,
});

export const loadSkillInputSchema = z.object({
  skill: skillIdSchema.describe("The name of the skill to load, exactly as listed."),
  resource: z
    .string()
    .min(1)
    .max(512)
    .optional()
    .describe("Optional relative resource path from the skill to load instead of SKILL.md."),
});

export const SKILL_USER_INVOCABLE_KEY = "user-invocable";
export const SKILL_DISABLE_MODEL_INVOCATION_KEY = "disable-model-invocation";

export interface SkillInvocationFlags {
  userInvocable: boolean;
  disableModelInvocation: boolean;
}

const SKILL_FRONTMATTER_PATTERN = /^(---\r?\n)([\s\S]*?)(\r?\n---(?:\r?\n|$))/;

function readFrontmatterBoolean(frontmatter: string, key: string): boolean | undefined {
  const match = frontmatter.match(new RegExp(`^${key}\\s*:\\s*(true|false)\\s*$`, "im"));

  return match?.[1] ? match[1].toLowerCase() === "true" : undefined;
}

export function readSkillDocumentInvocation(content: string): SkillInvocationFlags {
  const frontmatter = content.match(SKILL_FRONTMATTER_PATTERN)?.[2] ?? "";

  return {
    userInvocable: readFrontmatterBoolean(frontmatter, SKILL_USER_INVOCABLE_KEY) ?? true,
    disableModelInvocation:
      readFrontmatterBoolean(frontmatter, SKILL_DISABLE_MODEL_INVOCATION_KEY) ?? false,
  };
}

export function setSkillDocumentInvocation(content: string, flags: SkillInvocationFlags): string {
  const match = content.match(SKILL_FRONTMATTER_PATTERN);

  if (!match) {
    return content;
  }

  const [whole, open = "", frontmatter = "", close = ""] = match;
  const newline = open.endsWith("\r\n") ? "\r\n" : "\n";
  const keyPattern = new RegExp(
    `^(?:${SKILL_USER_INVOCABLE_KEY}|${SKILL_DISABLE_MODEL_INVOCATION_KEY})\\s*:`,
    "i",
  );
  const lines = frontmatter.split(/\r?\n/u).filter((line) => !keyPattern.test(line));

  if (!flags.userInvocable) {
    lines.push(`${SKILL_USER_INVOCABLE_KEY}: false`);
  }

  if (flags.disableModelInvocation) {
    lines.push(`${SKILL_DISABLE_MODEL_INVOCATION_KEY}: true`);
  }

  return `${open}${lines.join(newline)}${close}${content.slice(whole.length)}`;
}

export function canModelInvokeSkill(
  skill: Pick<SkillSummary, "id" | "disableModelInvocation">,
  invokedSkillId?: string,
): boolean {
  return !skill.disableModelInvocation || skill.id === invokedSkillId;
}

export type SkillCategory = z.infer<typeof skillCategorySchema>;
export type SkillRequirement = z.infer<typeof skillRequirementSchema>;
export type SkillSource = z.infer<typeof skillSourceSchema>;
export type AuthoredSkillProvenance = z.infer<typeof authoredSkillProvenanceSchema>;
export type SkillResourceSummary = z.infer<typeof skillResourceSummarySchema>;
export type SkillSummary = z.infer<typeof skillSummarySchema>;
export type SkillActivation = z.infer<typeof skillActivationSchema>;
export type SkillAvailabilityState = z.infer<typeof skillAvailabilityStateSchema>;
export type SkillAvailability = z.infer<typeof skillAvailabilitySchema>;
export type SkillAvailabilityResponse = z.infer<typeof skillAvailabilityResponseSchema>;
export type SetSkillEnabledInput = z.infer<typeof setSkillEnabledSchema>;
export type AuthoredSkillInput = z.infer<typeof authoredSkillInputSchema>;
export type AuthoredSkillDraftInput = z.infer<typeof authoredSkillDraftInputSchema>;
export type TeachingSkillDraftInput = z.infer<typeof teachingSkillDraftInputSchema>;
export type AuthoredSkillResource = z.infer<typeof authoredSkillResourceSchema>;
export type AuthoredSkillScope = z.infer<typeof authoredSkillScopeSchema>;
export type AuthoredSkill = z.infer<typeof authoredSkillSchema>;
export type AuthoredSkillRevision = z.infer<typeof authoredSkillRevisionSchema>;
export type AuthoredSkillState = z.infer<typeof authoredSkillStateSchema>;
export type AuthoredSkillDocument = z.infer<typeof authoredSkillDocumentSchema>;
export type AuthoredSkillVersionedDocument = z.infer<typeof authoredSkillVersionedDocumentSchema>;
export type AuthoredSkillHistoryResponse = z.infer<typeof authoredSkillHistoryResponseSchema>;
export type AuthoredSkillPromotionInput = z.infer<typeof authoredSkillPromotionInputSchema>;
export type AuthoredSkillRollbackInput = z.infer<typeof authoredSkillRollbackInputSchema>;
export type AuthoredSkillImportInput = z.infer<typeof authoredSkillImportInputSchema>;
export type LoadSkillInput = z.infer<typeof loadSkillInputSchema>;
