import { resolveAnalyticsDistinctId } from "@ngriffin_uk/polychat-ai-telemetry";
import type { EvaluationContext } from "@ngriffin_uk/polychat-library-flags";

import type { ServiceContext } from "~/infrastructure/context/serviceContext";
import { resolveTelemetryIdentity } from "~/infrastructure/telemetry";

export { clientExperimentDefinitions } from "./definitions";
export { evaluateFlag } from "./flags";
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
