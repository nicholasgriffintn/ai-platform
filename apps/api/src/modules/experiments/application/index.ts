import type { FlagDefinition } from "@ngriffin_uk/polychat-ai-experiments";
import { resolveAnalyticsDistinctId } from "@ngriffin_uk/polychat-ai-telemetry";
import type { EvaluationContext } from "@ngriffin_uk/polychat-library-flags";

import type { ServiceContext } from "~/infrastructure/context/serviceContext";
import { resolveTelemetryIdentity } from "~/infrastructure/telemetry";
import type { IEnv } from "~/types";

import { createFlagProvider } from "./provider";

export { experimentDefinitions, isTaskFlagType, taskFlags } from "./definitions";
export { createFlagProvider } from "./provider";

export function evaluationContextFor(
  context: Pick<ServiceContext, "user" | "anonymousUser">,
): EvaluationContext {
  const identity = resolveTelemetryIdentity(context);

  return {
    targetingKey: resolveAnalyticsDistinctId(identity),
    plan: context.user?.plan_id ?? null,
    authenticated: Boolean(context.user),
  };
}

export async function evaluateServerFlag<T extends boolean | string | number>(
  env: IEnv,
  flag: FlagDefinition<T>,
): Promise<T> {
  const details = await createFlagProvider(env).resolve(flag.key, flag.defaultValue, {
    targetingKey: "server",
  });

  return details.value;
}
