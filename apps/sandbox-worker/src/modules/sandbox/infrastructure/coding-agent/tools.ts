import type { AgentTool } from "@earendil-works/pi-agent-core";
import {
  createWorkspaceTools,
  redactSandboxOutput,
  type WorkspaceTool,
  type WorkspaceToolTarget,
} from "@ngriffin_uk/polychat-library-sandbox";
import z from "zod/v4";

const planInputSchema = z.object({
  plan: z.string().trim().min(1).describe("The whole plan as a short Markdown checklist."),
});

function toAgentTool(
  tool: WorkspaceTool,
  target: WorkspaceToolTarget,
  beforeRun: () => Promise<void>,
  redactionSecrets: readonly string[],
): AgentTool {
  return {
    name: tool.name,
    label: tool.name,
    description: tool.description,
    parameters: z.toJSONSchema(tool.inputSchema),
    executionMode: tool.effect === "read" ? "parallel" : "sequential",
    async execute(_toolCallId, input) {
      await beforeRun();

      const text = redactSandboxOutput(await tool.prepare(input).run(target), redactionSecrets);

      return { content: [{ type: "text", text }], details: undefined };
    },
  };
}

export function createCodingAgentTools(params: {
  repoTargetDir: string;
  readOnly: boolean;
  target: WorkspaceToolTarget;
  commandTarget: WorkspaceToolTarget;
  beforeRun: () => Promise<void>;
  redactionSecrets: readonly string[];
  onPlan: (plan: string) => Promise<void>;
}): AgentTool[] {
  return [
    ...createWorkspaceTools(params.repoTargetDir)
      .filter((tool) => !params.readOnly || tool.effect !== "write")
      .map((tool) =>
        toAgentTool(
          tool,
          tool.effect === "execute" ? params.commandTarget : params.target,
          params.beforeRun,
          params.redactionSecrets,
        ),
      ),
    {
      name: "update_plan",
      label: "update_plan",
      description: "Share your plan for multi-step work and keep it current as steps finish.",
      parameters: z.toJSONSchema(planInputSchema),
      async execute(_toolCallId, input) {
        await params.onPlan(planInputSchema.parse(input).plan);

        return { content: [{ type: "text", text: "Plan updated" }], details: undefined };
      },
    },
  ];
}
