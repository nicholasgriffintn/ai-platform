import { pendingTakeover } from "@ngriffin_uk/polychat-library-interactions";
import { hasProEntitlement } from "@ngriffin_uk/polychat-library-policy";
import type { ComputerControlInput } from "@ngriffin_uk/polychat-schemas";
import { AssistantError, ErrorType } from "@ngriffin_uk/polychat-utility-server/errors";

import { judgeComputerObservation } from "~/modules/teammates/application/computer-observation-judgement";
import {
  operateTeammateComputerAsAgent,
  releaseTeammateComputerAgentLease,
} from "~/modules/teammates/application/computers";
import { requireTeammateContext } from "~/modules/teammates/application/contexts";
import {
  computerInputRequiresTakeover,
  describeComputerTakeoverInput,
} from "~/modules/teammates/domain/computer-policy";
import { resolveRequestProjectId } from "~/modules/tools/application/request-context";
import { requireProjectCapabilityAccess } from "~/modules/workspaces/application/access";
import type { IFunctionResponse } from "~/types";
import type { ApiToolExecutionContext } from "~/types/functions";

import { actOnComputer, type ActResult } from "./act";

const ACT_CONCLUSION_SUMMARY: Record<ActResult["conclusion"], string> = {
  reached: "Goal reached",
  blocked: "No available control reaches the goal; the page needs a sign-in or a different route",
  needs_input: "Reaching the goal needs typing, which requires supervised takeover",
  exhausted: "Not reached within the step budget",
  unavailable: "No decision model is available for this account, so nothing was done",
  undecided: "No next step was clearly worth taking, so nothing further was done",
};

function formatActResponse(goal: string, contextId: string, act: ActResult): IFunctionResponse {
  const title =
    typeof act.observation.title === "string" ? act.observation.title : "Hosted computer";
  const text = typeof act.observation.text === "string" ? act.observation.text : null;
  const trail = act.steps
    .map((step) => (step.target ? `${step.action} ${step.target}` : step.action))
    .join(" -> ");

  return {
    status: "success",
    name: "use_computer",
    content: [
      {
        type: "text",
        text: `Pursued: ${goal}. ${ACT_CONCLUSION_SUMMARY[act.conclusion]} after ${act.steps.length} step(s)${trail ? ` (${trail})` : ""}. Active window: ${title}.`,
      },
      ...(text ? [{ type: "text" as const, text }] : []),
    ],
    data: {
      renderer: "computer_observation",
      contextId,
      goal,
      conclusion: act.conclusion,
      steps: act.steps,
      title,
      text,
    },
  };
}

export async function executeComputerControl(
  args: ComputerControlInput,
  toolContext: ApiToolExecutionContext,
): Promise<IFunctionResponse> {
  const context = toolContext.request.context;
  const contextId = toolContext.request.request?.teammate_context_id;
  const runId = context?.executionRunId;
  const runAttempt = context?.executionRunAttempt;

  if (!context || !contextId || !runId || !runAttempt) {
    return {
      status: "error",
      name: "use_computer",
      content: "A hosted computer is only available inside a durable teammate context.",
    };
  }

  if (!hasProEntitlement(context.requireUser())) {
    throw new AssistantError(
      "The built-in computer requires a premium subscription",
      ErrorType.FORBIDDEN,
      403,
    );
  }

  const requiresTakeover =
    args.operation === "request_takeover" ||
    (args.operation === "input" && computerInputRequiresTakeover(args.input));

  const teammateContext = await requireTeammateContext(context, contextId);

  const capabilityProjectId =
    teammateContext.scope.type === "project"
      ? teammateContext.scope.id
      : teammateContext.scope.type === "workspace"
        ? resolveRequestProjectId(toolContext.request)
        : null;

  if (teammateContext.scope.type === "workspace" && !capabilityProjectId) {
    return {
      status: "error",
      name: "use_computer",
      content:
        "A workspace teammate can only use a computer inside one of the workspace's projects.",
    };
  }

  if (capabilityProjectId) {
    await requireProjectCapabilityAccess(context, capabilityProjectId, "tool", "use_computer");
  }

  if (requiresTakeover) {
    if (!toolContext.toolCallId) {
      throw new AssistantError(
        "Computer takeover needs a tool call to resume",
        ErrorType.PARAMS_ERROR,
        400,
      );
    }

    await releaseTeammateComputerAgentLease({ context, contextId, runId, runAttempt });
    const reason =
      args.operation === "request_takeover"
        ? args.reason
        : args.operation === "input"
          ? `${describeComputerTakeoverInput(args.input)} may change an external system, so it needs supervised control.`
          : "Supervised computer control is required.";

    return {
      status: "pending",
      name: "use_computer",
      content: reason,
      data: {
        renderer: "computer_takeover",
        contextId,
        reason,
        humanInTheLoop: pendingTakeover({
          interactionId: toolContext.toolCallId,
          toolName: "use_computer",
        }),
      },
    };
  }

  if (args.operation === "act") {
    const act = await actOnComputer({
      env: toolContext.request.env,
      user: toolContext.request.user,
      context,
      contextId,
      runId,
      runAttempt,
      completionId: toolContext.completionId,
      conversationId: toolContext.request.request?.completion_id,
      goal: args.goal,
      maxSteps: args.maxSteps,
    });

    return formatActResponse(args.goal, contextId, act);
  }

  const result = await operateTeammateComputerAsAgent({
    context,
    contextId,
    runId,
    runAttempt,
    ...(args.operation === "input"
      ? { input: args.input }
      : args.operation === "wait"
        ? { input: { type: "wait" as const, durationMs: args.durationMs } }
        : args.operation === "read"
          ? { input: { type: "read" as const } }
          : args.operation === "check"
            ? { input: { type: "read" as const } }
            : {}),
  });
  const screenshot = result.observation.screenshot;
  const text =
    typeof result.observation.text === "string" && result.observation.text
      ? result.observation.text
      : null;
  const title =
    typeof result.observation.title === "string" ? result.observation.title : "Hosted computer";
  const width = typeof result.observation.width === "number" ? result.observation.width : 1440;
  const height = typeof result.observation.height === "number" ? result.observation.height : 900;
  const judgement =
    args.operation === "check"
      ? await judgeComputerObservation({
          env: toolContext.request.env,
          user: toolContext.request.user,
          completionId: toolContext.completionId,
          conversationId: toolContext.request.request?.completion_id,
          condition: args.condition,
          observation: result.observation,
        })
      : undefined;

  return {
    status: "success",
    name: "use_computer",
    content: [
      { type: "text", text: `Active window: ${title}. Viewport: ${width} × ${height}.` },
      ...(text ? [{ type: "text" as const, text }] : []),
      ...(judgement && args.operation === "check"
        ? [
            {
              type: "text" as const,
              text: judgement.conditionMet
                ? `Checked condition: met — ${args.condition}`
                : `Checked condition: not confidently met — ${args.condition}`,
            },
          ]
        : []),
      ...(typeof screenshot === "string"
        ? [
            {
              type: "image_url" as const,
              image_url: { url: screenshot, detail: "high" as const },
            },
          ]
        : []),
    ],
    data: {
      renderer: "computer_observation",
      computerId: result.computer.id,
      observation: { title, width, height },
      screenshot: typeof screenshot === "string" ? screenshot : null,
      text,
      title,
      width,
      height,
      contextId,
      ...(judgement && args.operation === "check"
        ? {
            condition: {
              text: args.condition,
              met: judgement.conditionMet,
              receipt: judgement.receipt,
            },
          }
        : {}),
    },
  };
}
