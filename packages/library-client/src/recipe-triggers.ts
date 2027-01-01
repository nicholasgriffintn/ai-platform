import {
  recipeComposioTriggerSchema,
  recipeWebhookTriggerSchema,
  recipeWebhookTriggerSecretSchema,
} from "@ngriffin_uk/polychat-schemas";
import type {
  ComposioTriggerType,
  InstallationTrigger,
  RecipeComposioTrigger,
  RecipeComposioTriggerCreateRequest,
  RecipeComposioTriggersResponse,
  RecipeConnectorProvider,
  RecipeWebhookTrigger,
  RecipeWebhookTriggerCreateRequest,
  RecipeWebhookTriggerSecret,
  RecipeWebhookTriggersResponse,
} from "@ngriffin_uk/polychat-schemas";

import { listApiItems, requestApi } from "./openapi-client.js";

function listInstallationTriggers(installationId: string): Promise<InstallationTrigger[]> {
  return listApiItems("/recipes/installations/{installation_id}/triggers", {
    path: { installation_id: installationId },
  });
}

export function updateInstallationTrigger(
  installationId: string,
  triggerId: string,
  status: "active" | "paused",
): Promise<InstallationTrigger> {
  return requestApi("patch", "/recipes/installations/{installation_id}/triggers/{trigger_id}", {
    path: { installation_id: installationId, trigger_id: triggerId },
    body: { status },
  });
}

export async function deleteInstallationTrigger(
  installationId: string,
  triggerId: string,
): Promise<void> {
  await requestApi("delete", "/recipes/installations/{installation_id}/triggers/{trigger_id}", {
    path: { installation_id: installationId, trigger_id: triggerId },
  });
}

export async function listRecipeComposioTriggerTypes(
  installationId: string,
  providerId: RecipeConnectorProvider,
): Promise<{ triggerTypes: ComposioTriggerType[] }> {
  return {
    triggerTypes: await listApiItems("/recipes/installations/{installation_id}/trigger_types", {
      path: { installation_id: installationId },
      query: { provider_id: providerId },
    }),
  };
}

export async function listRecipeComposioTriggers(
  installationId: string,
): Promise<RecipeComposioTriggersResponse> {
  return {
    triggers: (await listInstallationTriggers(installationId)).flatMap((trigger) =>
      trigger.broker === "composio" ? [trigger] : [],
    ),
  };
}

export async function createRecipeComposioTrigger(
  installationId: string,
  input: RecipeComposioTriggerCreateRequest,
): Promise<RecipeComposioTrigger> {
  return recipeComposioTriggerSchema.parse(
    await requestApi("post", "/recipes/installations/{installation_id}/triggers", {
      path: { installation_id: installationId },
      body: { ...input, broker: "composio" },
    }),
  );
}

export async function listRecipeWebhookTriggers(
  installationId: string,
): Promise<RecipeWebhookTriggersResponse> {
  return {
    triggers: (await listInstallationTriggers(installationId)).flatMap((trigger) =>
      trigger.broker === "webhook" ? [trigger] : [],
    ),
  };
}

export async function createRecipeWebhookTrigger(
  installationId: string,
  input: RecipeWebhookTriggerCreateRequest,
): Promise<RecipeWebhookTriggerSecret> {
  return recipeWebhookTriggerSecretSchema.parse(
    await requestApi("post", "/recipes/installations/{installation_id}/triggers", {
      path: { installation_id: installationId },
      body: { ...input, broker: "webhook" },
    }),
  );
}

export async function updateRecipeWebhookTriggerStatus(
  installationId: string,
  triggerId: string,
  status: "active" | "paused",
): Promise<RecipeWebhookTrigger> {
  return recipeWebhookTriggerSchema.parse(
    await updateInstallationTrigger(installationId, triggerId, status),
  );
}

export function rotateRecipeWebhookTrigger(
  installationId: string,
  triggerId: string,
): Promise<RecipeWebhookTriggerSecret> {
  return requestApi(
    "post",
    "/recipes/installations/{installation_id}/triggers/{trigger_id}/rotate",
    { path: { installation_id: installationId, trigger_id: triggerId } },
  );
}
