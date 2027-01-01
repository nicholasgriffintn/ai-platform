import z from "zod/v4";

import { agentRuntimeVendorSchema } from "./desktop-runtimes.js";
import { permissionModeSchema } from "./providers.js";
import { reasoningEffortSchema } from "./reasoning.js";

export const AGENT_APPROVAL_DECISIONS = [
  "accept",
  "accept_for_session",
  "decline",
  "cancel",
] as const;
export const agentApprovalDecisionSchema = z.enum(AGENT_APPROVAL_DECISIONS);
export type AgentApprovalDecision = z.infer<typeof agentApprovalDecisionSchema>;

export const AGENT_SESSION_APPROVAL_KINDS = [
  "command_execution",
  "file_change",
  "permissions",
  "tool_input",
  "unknown",
] as const;
export const agentSessionApprovalKindSchema = z.enum(AGENT_SESSION_APPROVAL_KINDS);
export type AgentSessionApprovalKind = z.infer<typeof agentSessionApprovalKindSchema>;

export const agentApprovalSchema = z
  .object({
    requestId: z.string().min(1),
    threadId: z.string().min(1),
    kind: agentSessionApprovalKindSchema,
    title: z.string().min(1).max(200),
    detail: z.string().max(8000).nullable(),
    command: z.string().max(4000).nullable(),
    cwd: z.string().max(1000).nullable(),
    decisions: z.array(agentApprovalDecisionSchema).min(1),
    requestedAt: z.string(),
  })
  .strict();

export type AgentApproval = z.infer<typeof agentApprovalSchema>;

export const agentItemStatusSchema = z.enum(["running", "completed", "failed"]);

const agentCommandItemSchema = z.object({
  kind: z.literal("command"),
  command: z.string(),
  output: z.string(),
});

const agentFileChangeItemSchema = z.object({
  kind: z.literal("file_change"),
  paths: z.array(z.string()).max(200),
});

const agentToolItemSchema = z.object({
  kind: z.literal("tool"),
  name: z.string(),
  detail: z.string().nullable(),
});

export const agentItemSchema = z
  .object({
    id: z.string().min(1),
    status: agentItemStatusSchema,
    body: z.discriminatedUnion("kind", [
      agentCommandItemSchema,
      agentFileChangeItemSchema,
      agentToolItemSchema,
    ]),
  })
  .strict();

export type AgentItem = z.infer<typeof agentItemSchema>;

export const agentTokenUsageSchema = z
  .object({
    inputTokens: z.number().int().nonnegative(),
    cachedInputTokens: z.number().int().nonnegative(),
    cacheWriteInputTokens: z.number().int().nonnegative(),
    outputTokens: z.number().int().nonnegative(),
    reasoningOutputTokens: z.number().int().nonnegative(),
  })
  .strict();

export type AgentTokenUsage = z.infer<typeof agentTokenUsageSchema>;

export type AgentSessionEvent =
  | { type: "message.delta"; delta: string }
  | { type: "reasoning.delta"; delta: string }
  | { type: "item.updated"; item: AgentItem }
  | { type: "approval.requested"; approval: AgentApproval }
  | { type: "approval.resolved"; requestId: string }
  | { type: "usage.updated"; usage: AgentTokenUsage };

export const agentThreadBindingSchema = z
  .object({
    conversationId: z.string().min(1),
    driver: agentRuntimeVendorSchema,
    directoryId: z.string().min(1),
    threadId: z.string().min(1).nullable(),
    model: z.string().min(1).nullable(),
    reasoningEffort: reasoningEffortSchema.nullable(),
    permissionMode: permissionModeSchema,
    updatedAt: z.string(),
  })
  .strict();

export type AgentThreadBinding = z.infer<typeof agentThreadBindingSchema>;
