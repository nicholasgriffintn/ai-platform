import type {
  AssistantRecipeInstallResponse,
  AssistantRecipesResponse,
  RecipeConfiguration,
  RecipeInvocationResponse,
  RecipeInstallation,
  RecipeInstallationTrigger,
  RecipeInstallationUpdateRequest,
  RecipeInstallationsResponse,
  RoutineSuccessListResponse,
  SpendLedger,
} from "@ngriffin_uk/polychat-schemas";

import { listApiItems, requestApi } from "./openapi-client.js";

export async function listAssistantRecipes(): Promise<AssistantRecipesResponse> {
  const page = await requestApi("get", "/recipes");

  return { recipes: page.data, categories: page.categories, filters: page.filters };
}

export async function installAssistantRecipe(
  recipeId: string,
  triggers?: RecipeInstallationTrigger[],
  configuration?: RecipeConfiguration,
  projectId?: string,
): Promise<AssistantRecipeInstallResponse> {
  return requestApi("post", "/recipes/{recipe_id}/install", {
    path: { recipe_id: recipeId },
    body: { channel: "web", triggers, configuration, projectId },
  });
}

export async function invokeAssistantRecipe(
  recipeId: string,
  input?: string,
  projectId?: string,
  options: { dryRun?: boolean } = {},
): Promise<RecipeInvocationResponse> {
  return requestApi("post", "/recipes/{recipe_id}/invoke", {
    path: { recipe_id: recipeId },
    body: {
      channel: "web",
      input,
      projectId,
      ...(options.dryRun ? { dryRun: true, queue: true } : {}),
    },
  });
}

export async function listRecipeInstallations(
  projectId?: string,
): Promise<RecipeInstallationsResponse> {
  return {
    installations: await listApiItems("/recipes/installations", {
      query: {
        project_id: projectId,
      },
    }),
  };
}

export function getRecipeInstallationSpend(installationId: string): Promise<SpendLedger> {
  return requestApi("get", "/recipes/installations/{installation_id}/spend", {
    path: { installation_id: installationId },
  });
}

export function listRoutineSuccess(): Promise<RoutineSuccessListResponse> {
  return requestApi("get", "/model_platform/routines/success");
}

export async function updateRecipeInstallation(
  installationId: string,
  update: RecipeInstallationUpdateRequest,
): Promise<RecipeInstallation> {
  return requestApi("patch", "/recipes/installations/{installation_id}", {
    path: { installation_id: installationId },
    body: update,
  });
}

export async function deleteRecipeInstallation(installationId: string): Promise<void> {
  await requestApi("delete", "/recipes/installations/{installation_id}", {
    path: { installation_id: installationId },
  });
}
