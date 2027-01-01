import {
  resolveSandboxDeliveryPolicy,
  resolveSandboxTaskProfile,
  sandboxDeliveryPolicyCreatesCommit,
} from "@ngriffin_uk/polychat-schemas";

import type { Env, TaskEventEmitter, TaskParams, TaskResult, TaskSecrets } from "../../../types";
import { runCodingTask } from "./run-coding-task";

export async function executeSandboxTask(
  params: TaskParams,
  secrets: TaskSecrets,
  env: Env,
  emitEvent?: TaskEventEmitter,
  abortSignal?: AbortSignal,
  emitTerminalEvent?: (result: TaskResult) => Promise<void>,
): Promise<TaskResult> {
  const profile = resolveSandboxTaskProfile(params);
  const deliveryPolicy = resolveSandboxDeliveryPolicy(profile.deliveryPolicy, profile.shouldCommit);
  const taskParams: TaskParams = {
    ...params,
    taskType: profile.taskType,
    task: profile.task,
    deliveryPolicy,
    shouldCommit: sandboxDeliveryPolicyCreatesCommit(deliveryPolicy),
  };

  return runCodingTask(taskParams, secrets, env, emitEvent, abortSignal, emitTerminalEvent);
}
