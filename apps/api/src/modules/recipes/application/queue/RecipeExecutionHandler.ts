import { extractChatCompletionNotification } from "@ngriffin_uk/polychat-ai-providers";
import { getLogger } from "@ngriffin_uk/polychat-ai-telemetry";
import {
  recipeExecutionTaskDataSchema,
  type TeammateInvocation,
} from "@ngriffin_uk/polychat-schemas";
import { getRootErrorMessage } from "@ngriffin_uk/polychat-utility-server/errors";

import { createServiceContext } from "~/infrastructure/context/serviceContext";
import { ConversationRunRepository } from "~/modules/conversations/infrastructure/ConversationRunRepository";
import { isRunWaitingForDelegations } from "~/modules/delegations/application/wait-policy";
import { executeDiscoverRoutineOccurrence } from "~/modules/discover/application/routine-execution";
import { recordRecipeRoutineOutcome } from "~/modules/model-evaluation/application/routine-success";
import { isPolyContextPaused } from "~/modules/poly/domain/pause";
import type {
  TaskExecutionContext,
  TaskHandler,
  TaskMessage,
  TaskResult,
} from "~/modules/queue/application/types";
import {
  invokeAssistantRecipe,
  parseRecipeInstallationRecord,
} from "~/modules/recipes/application";
import {
  executeRecipeInvocationChat,
  recordRecipeInvocationFailure,
} from "~/modules/recipes/application/execution";
import {
  deliverRecipeOccurrenceToTeammateHome,
  ensureRecipeOccurrenceConversation,
} from "~/modules/recipes/application/occurrences";
import { hasRecipeModel } from "~/modules/recipes/application/recipe-model";
import { deliverRecipeSmsNotification } from "~/modules/recipes/application/sms-notification";
import { recordRecipeRunOutcome } from "~/modules/recipes/application/task-reconciliation";
import { prepareTeammateRun } from "~/modules/teammates/application/execution";
import { reconcileTeammateRun } from "~/modules/teammates/application/run-reconciliation";
import { TemplateRepository } from "~/modules/templates/infrastructure/TemplateRepository";
import { UserRepository } from "~/modules/user/infrastructure/UserRepository";
import type { IEnv } from "~/types";

import {
  chooseRecipeOccurrenceCommandId,
  readRecipeOccurrenceRetryDelay,
} from "./occurrence-recovery";

const logger = getLogger({ prefix: "services/tasks/handlers/RecipeExecutionHandler" });

function getRecipeExecutionConversationId(taskId: string): string {
  return `recipe_${taskId}`;
}

export class RecipeExecutionHandler implements TaskHandler {
  public async handle(
    message: TaskMessage,
    env: IEnv,
    taskExecution?: TaskExecutionContext,
  ): Promise<TaskResult> {
    const parsedData = recipeExecutionTaskDataSchema.safeParse(message.task_data);

    if (!message.user_id || !parsedData.success) {
      return {
        status: "error",
        message: "Recipe execution task data is invalid",
      };
    }

    const data = parsedData.data;

    const baseContext = createServiceContext({ env });
    const user = await baseContext.repositories.get(UserRepository).getUserById(message.user_id);

    if (!user) {
      return {
        status: "error",
        message: `User ${message.user_id} not found for recipe execution`,
      };
    }

    const context = createServiceContext({ env, user: user });
    const invocation = await invokeAssistantRecipe(data.recipeId, {
      context,
      userId: message.user_id,
      channel: data.channel ?? "scheduled",
      input: data.input,
      configuration: data.configuration,
      projectId: data.projectId ?? undefined,
      installationId: data.installationId,
      dryRun: data.dryRun,
      requireInstalled: true,
    });

    if (!invocation) {
      return {
        status: "error",
        message: `Recipe ${data.recipeId} not found`,
      };
    }

    if (invocation.status === "blocked") {
      return {
        status: "skipped",
        message: "Recipe execution blocked by missing connectors",
        data: invocation,
      };
    }

    if (invocation.status === "not_installed") {
      return {
        status: "skipped",
        message: "Recipe execution skipped because the recipe is not installed",
        data: invocation,
      };
    }

    if (invocation.status === "paused") {
      return {
        status: "skipped",
        message: "Recipe execution skipped because the routine is paused",
        data: invocation,
      };
    }

    const conversationId = getRecipeExecutionConversationId(message.taskId);
    let execution: Awaited<ReturnType<typeof executeRecipeInvocationChat>>;
    let teammate:
      | {
          id: string;
          invocation: {
            source: "routine";
            installationId: string;
            occurrenceId: string;
          };
        }
      | undefined;
    let teammateContext: Awaited<ReturnType<typeof prepareTeammateRun>>["resolution"]["context"] =
      null;

    if (data.installationId && data.occurrenceId) {
      const installationRecord = await context.repositories
        .get(TemplateRepository)
        .getTemplateById(data.installationId);
      const installation = installationRecord
        ? parseRecipeInstallationRecord(installationRecord)
        : null;

      if (installation?.teammateContextId) {
        const routineInvocation: Extract<TeammateInvocation, { source: "routine" }> = {
          source: "routine",
          installationId: data.installationId,
          occurrenceId: data.occurrenceId,
        };
        const prepared = await prepareTeammateRun({ context, invocation: routineInvocation });

        teammate = { id: prepared.teammate.id, invocation: routineInvocation };
        teammateContext = prepared.resolution.context;
      }
    }

    if (teammateContext && isPolyContextPaused(teammateContext, Date.now())) {
      return {
        status: "skipped",
        message: "Recipe execution skipped because Poly is paused",
        data: invocation,
      };
    }

    if (data.discoverOperation) {
      return executeDiscoverRoutineOccurrence(context, data);
    }

    if (!(await hasRecipeModel(context, user, invocation, data.projectId ?? undefined))) {
      return {
        status: "skipped",
        message: "Recipe execution skipped because this account has no model that can run it",
        data: invocation,
      };
    }

    if (teammateContext) {
      await ensureRecipeOccurrenceConversation({
        context,
        user,
        conversationId,
        title: `Recipe: ${invocation.recipeTitle || invocation.recipeId}`,
        projectId: data.projectId ?? undefined,
      });
    }

    const baseCommandId = data.occurrenceId ? `recipe_occurrence_${data.occurrenceId}` : undefined;
    const previousReceipt = baseCommandId
      ? await context.repositories
          .get(ConversationRunRepository)
          .getCommandReceipt(message.user_id, baseCommandId)
      : null;
    const occurrenceCommandId = baseCommandId
      ? chooseRecipeOccurrenceCommandId(baseCommandId, previousReceipt?.run.status)
      : undefined;

    try {
      execution = await executeRecipeInvocationChat({
        env,
        context,
        user: user,
        invocation,
        conversationId,
        projectId: data.projectId ?? undefined,
        titleConversation: true,
        commandId: occurrenceCommandId,
        teammate,
      });
    } catch (error) {
      const response = await recordRecipeInvocationFailure({
        env,
        context,
        user: user,
        invocation,
        conversationId,
        projectId: data.projectId ?? undefined,
        error,
      });

      const acceptedRun = occurrenceCommandId
        ? await context.repositories
            .get(ConversationRunRepository)
            .getCommandReceipt(message.user_id, occurrenceCommandId)
        : null;

      if (data.installationId && !acceptedRun) {
        await recordRecipeRoutineOutcome(context, {
          taskId: message.taskId,
          userId: message.user_id,
          projectId: data.projectId ?? null,
          installationId: data.installationId,
          runId: null,
          status: "failed",
          occurredAt: new Date().toISOString(),
        });
      }

      if (teammateContext && data.installationId && data.occurrenceId && !acceptedRun) {
        await deliverRecipeOccurrenceToTeammateHome({
          context,
          user,
          teammateContext,
          installationId: data.installationId,
          occurrenceId: data.occurrenceId,
          conversationId,
          recipeTitle: invocation.recipeTitle || invocation.recipeId,
          failure: response,
        });
      }

      return {
        status: "error",
        message: "Recipe execution failed and was recorded",
        data: {
          ...invocation,
          conversationId,
          response,
          error: getRootErrorMessage(error),
        },
      };
    }

    const executionRunReceipt = execution.response.run?.run;
    const executionRun = executionRunReceipt
      ? await context.repositories.get(ConversationRunRepository).getById(executionRunReceipt.id)
      : null;

    if (teammate && executionRun) {
      await reconcileTeammateRun(context, executionRun);
    }

    const runStatus = executionRun?.status ?? executionRunReceipt?.status;
    const retryAfterSeconds = readRecipeOccurrenceRetryDelay({
      commandId: occurrenceCommandId,
      runStatus,
      replayed: Boolean(taskExecution?.isRetry || taskExecution?.pollAttempt),
    });

    if (retryAfterSeconds !== null) {
      return {
        status: "pending",
        message: "Waiting to confirm whether the recipe occurrence survived",
        retryAfterSeconds,
      };
    }

    const waitingForUser =
      runStatus === "awaiting_input" ||
      runStatus === "awaiting_approval" ||
      runStatus === "awaiting_takeover";
    const completedRunId = executionRun?.id ?? executionRunReceipt?.id;
    let waitingForDelegations = false;

    if (teammateContext && runStatus === "succeeded" && completedRunId) {
      waitingForDelegations = await isRunWaitingForDelegations(context, completedRunId);
    }

    const waitingForRun =
      waitingForUser ||
      waitingForDelegations ||
      runStatus === "accepted" ||
      runStatus === "running" ||
      runStatus === "cancelling";

    if (runStatus === "failed" || runStatus === "cancelled" || runStatus === "interrupted") {
      if (executionRun && data.installationId) {
        await recordRecipeRunOutcome(context, executionRun, data.installationId);
      }

      return {
        status: "error",
        message: `Recipe occurrence ended with ${runStatus}`,
        data: {
          ...invocation,
          conversationId: execution.conversationId,
          response: execution.response,
          occurrenceStatus: runStatus,
        },
      };
    }

    let notificationDelivery:
      | { channel: "sms"; status: "sent" }
      | { channel: "sms"; status: "failed"; error: string }
      | undefined;

    if (
      !teammate &&
      !waitingForRun &&
      data.notificationChannel === "sms" &&
      data.notificationTarget?.trim()
    ) {
      const notification = extractChatCompletionNotification(execution.response, {
        fallback: "Recipe execution completed.",
      });

      try {
        await deliverRecipeSmsNotification({
          env,
          context,
          user,
          userId: message.user_id,
          taskId: message.taskId,
          taskData: data,
          notification,
        });
        notificationDelivery = { channel: "sms", status: "sent" };
      } catch (error) {
        const messageText =
          error instanceof Error ? error.message : "Scheduled recipe SMS notification failed";

        logger.warn("Scheduled recipe SMS notification failed", {
          recipeId: data.recipeId,
          userId: message.user_id,
          error: messageText,
        });
        notificationDelivery = {
          channel: "sms",
          status: "failed",
          error: messageText,
        };
      }
    }

    return {
      status: waitingForRun ? "suspended" : "success",
      message: waitingForUser
        ? "Recipe occurrence is waiting for user action"
        : waitingForDelegations
          ? "Recipe occurrence is waiting for delegated work"
          : waitingForRun
            ? "Recipe occurrence is still running"
            : "Recipe execution completed",
      data: {
        ...invocation,
        conversationId: execution.conversationId,
        response: execution.response,
        ...(runStatus ? { occurrenceStatus: runStatus } : {}),
        ...(notificationDelivery ? { notificationDelivery } : {}),
      },
    };
  }
}
