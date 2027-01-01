import {
  deleteRecipeInstallation,
  getRecipeInstallationSpend,
  installAssistantRecipe,
  invokeAssistantRecipe,
  listAssistantRecipes,
  listRecipeInstallations,
  listRoutineSuccess,
  updateRecipeInstallation,
  useChatStore,
} from "@ngriffin_uk/polychat-library-client";
import type {
  AssistantRecipe,
  RecipeConfiguration,
  RecipeInstallation,
  RecipeInstallationsResponse,
  RecipeInstallationTrigger,
  RecipeInstallationUpdateRequest,
} from "@ngriffin_uk/polychat-schemas";
import { useMutation, useQuery, useQueryClient, queryOptions } from "@tanstack/react-query";

import { typedMutationOptions } from "../lib/mutations/mutation-meta.js";
import { useCanAccessProFeatures } from "./useCanAccessProFeatures.js";

export const ASSISTANT_RECIPES_QUERY_KEY = ["assistant-recipes"] as const;
export const RECIPE_INSTALLATIONS_QUERY_KEY = ["recipe-installations"] as const;

const RECIPE_CATALOG_STALE_TIME = 30 * 60 * 1000;
const RECIPE_CATALOG_GC_TIME = 60 * 60 * 1000;

function recipeInstallationsQueryKey(projectId?: string | null) {
  return projectId
    ? [...RECIPE_INSTALLATIONS_QUERY_KEY, projectId]
    : RECIPE_INSTALLATIONS_QUERY_KEY;
}

function upsertRecipeInstallation(
  queryClient: ReturnType<typeof useQueryClient>,
  installation: RecipeInstallation,
  recipe?: AssistantRecipe,
) {
  queryClient.setQueryData<RecipeInstallationsResponse>(
    recipeInstallationsQueryKey(installation.projectId),
    (current) => {
      const others = (current?.installations ?? []).filter((item) => item.id !== installation.id);
      const installedRecipe =
        recipe ?? current?.installations.find((item) => item.id === installation.id)?.recipe;

      return {
        installations: installedRecipe
          ? [{ ...installation, recipe: installedRecipe }, ...others]
          : others,
      };
    },
  );
}

export const assistantRecipesQueryOptions = () =>
  queryOptions({
    queryKey: ASSISTANT_RECIPES_QUERY_KEY,
    queryFn: listAssistantRecipes,
    staleTime: RECIPE_CATALOG_STALE_TIME,
    gcTime: RECIPE_CATALOG_GC_TIME,
  });

export function useAssistantRecipes({ enabled = true }: { enabled?: boolean } = {}) {
  const isAuthenticated = useChatStore((state) => state.isAuthenticated);
  const isAuthenticationLoading = useChatStore((state) => state.isAuthenticationLoading);

  return useQuery({
    ...assistantRecipesQueryOptions(),
    enabled: enabled && isAuthenticated && !isAuthenticationLoading,
  });
}

export function useInstallAssistantRecipe() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({
      recipeId,
      projectId,
      triggers,
      configuration,
    }: {
      recipeId: string;
      projectId?: string;
      triggers?: RecipeInstallationTrigger[];
      configuration?: RecipeConfiguration;
    }) => installAssistantRecipe(recipeId, triggers, configuration, projectId),
    onSuccess: (response) => {
      if (response.installation) {
        upsertRecipeInstallation(queryClient, response.installation, response.recipe);
      }
    },
    meta: { invalidates: [RECIPE_INSTALLATIONS_QUERY_KEY, ASSISTANT_RECIPES_QUERY_KEY] },
  });
}

export function useDryRunAssistantRecipe() {
  return useMutation({
    mutationFn: ({ recipeId, projectId }: { recipeId: string; projectId?: string }) =>
      invokeAssistantRecipe(recipeId, undefined, projectId, { dryRun: true }),
    meta: { errorToast: "The dry run could not start" },
  });
}

export function useInvokeAssistantRecipe() {
  return useMutation({
    mutationFn: ({
      recipeId,
      input,
      projectId,
    }: {
      recipeId: string;
      input?: string;
      projectId?: string;
    }) => invokeAssistantRecipe(recipeId, input, projectId),
  });
}

export const recipeInstallationsQueryOptions = (projectId?: string) =>
  queryOptions({
    queryKey: recipeInstallationsQueryKey(projectId),
    queryFn: () => listRecipeInstallations(projectId),
    staleTime: 60 * 1000,
  });

export function useRecipeInstallations(
  projectId?: string,
  { enabled = true }: { enabled?: boolean } = {},
) {
  const canAccessProFeatures = useCanAccessProFeatures();
  const isEnabled = canAccessProFeatures && enabled;
  const query = useQuery({ ...recipeInstallationsQueryOptions(projectId), enabled: isEnabled });

  return {
    ...query,
    data: isEnabled ? query.data : undefined,
    error: isEnabled ? query.error : null,
    isFetching: isEnabled ? query.isFetching : false,
    isLoading: isEnabled ? query.isLoading : false,
  };
}

export const recipeInstallationSpendQueryKey = (installationId: string) =>
  ["recipe-installation-spend", installationId] as const;

export const recipeInstallationSpendQueryOptions = (installationId: string | undefined) =>
  queryOptions({
    queryKey: recipeInstallationSpendQueryKey(installationId ?? ""),
    queryFn: () => getRecipeInstallationSpend(installationId ?? ""),
    staleTime: 60 * 1000,
  });

export function useRecipeInstallationSpend(installationId: string | undefined) {
  return useQuery({
    ...recipeInstallationSpendQueryOptions(installationId),
    enabled: Boolean(installationId),
  });
}

export const routineSuccessQueryKey = ["routine-success"] as const;

export const routineSuccessQueryOptions = () =>
  queryOptions({
    queryKey: routineSuccessQueryKey,
    queryFn: listRoutineSuccess,
    staleTime: 60 * 1000,
  });

export function useRoutineSuccess(routineId: string | undefined) {
  return useQuery({
    ...routineSuccessQueryOptions(),
    enabled: Boolean(routineId),
    select: (page) => page.data.find((routine) => routine.routineId === routineId) ?? null,
  });
}

export function useUpdateRecipeInstallation() {
  const queryClient = useQueryClient();

  return useMutation(
    typedMutationOptions({
      mutationFn: ({
        installationId,
        update,
      }: {
        installationId: string;
        update: RecipeInstallationUpdateRequest;
      }) => updateRecipeInstallation(installationId, update),
      onSuccess: (installation) => {
        upsertRecipeInstallation(queryClient, installation);
      },
      meta: {
        invalidates: (_variables, installation) => [
          recipeInstallationSpendQueryKey(installation.id),
          RECIPE_INSTALLATIONS_QUERY_KEY,
          ASSISTANT_RECIPES_QUERY_KEY,
        ],
      },
    }),
  );
}

export function useDeleteRecipeInstallation() {
  return useMutation({
    mutationFn: ({ installationId }: { installationId: string }) =>
      deleteRecipeInstallation(installationId),
    meta: { invalidates: [RECIPE_INSTALLATIONS_QUERY_KEY, ASSISTANT_RECIPES_QUERY_KEY] },
  });
}
