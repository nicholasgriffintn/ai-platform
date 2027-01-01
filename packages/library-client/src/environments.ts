import {
  environmentSchema,
  type Environment,
  type EnvironmentAction,
  type EnvironmentActionResult,
  type EnvironmentRemoval,
  type EnvironmentKind,
  type EnvironmentOf,
} from "@ngriffin_uk/polychat-schemas";

import { requestApi } from "./openapi-client.js";

function isEnvironmentOf<TKind extends EnvironmentKind>(
  kind: TKind,
  environment: Environment,
): environment is EnvironmentOf<TKind> {
  return environment.kind === kind;
}

export async function readEnvironmentOfKind<TKind extends EnvironmentKind>(
  kind: TKind,
  environmentId: string,
): Promise<EnvironmentOf<TKind>> {
  const environment = environmentSchema.parse(
    await requestApi("get", "/environments/{environment_id}", {
      path: { environment_id: environmentId },
      query: { kind },
    }),
  );

  if (!isEnvironmentOf(kind, environment)) {
    throw new Error(`Environment ${environmentId} is not a ${kind} environment`);
  }

  return environment;
}

export function actOnEnvironment(
  environmentId: string,
  action: EnvironmentAction,
  kind?: EnvironmentKind,
): Promise<EnvironmentActionResult> {
  return requestApi("post", "/environments/{environment_id}/actions", {
    path: { environment_id: environmentId },
    query: { kind },
    body: action,
  });
}

export function removeEnvironment(
  environmentId: string,
  kind?: EnvironmentKind,
): Promise<EnvironmentRemoval> {
  return requestApi("delete", "/environments/{environment_id}", {
    path: { environment_id: environmentId },
    query: { kind },
  });
}
