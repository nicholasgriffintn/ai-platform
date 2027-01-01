import {
  createRecipeComposioTrigger,
  deleteInstallationTrigger,
  listRecipeComposioTriggers,
  listRecipeComposioTriggerTypes,
  updateInstallationTrigger,
} from "@ngriffin_uk/polychat-library-client";
import type {
  RecipeComposioTriggerCreateRequest,
  RecipeConnectorProvider,
} from "@ngriffin_uk/polychat-schemas";
import { useMutation, useQuery, queryOptions } from "@tanstack/react-query";

export const recipeComposioTriggersQueryKey = (installationId: string) =>
  ["recipe-composio-triggers", installationId] as const;

const recipeComposioTriggerTypesQueryKey = (
  installationId: string,
  providerId: RecipeConnectorProvider,
) => [...recipeComposioTriggersQueryKey(installationId), providerId, "types"] as const;

const triggersQueryOptions = (installationId: string) =>
  queryOptions({
    queryKey: recipeComposioTriggersQueryKey(installationId),
    queryFn: () => listRecipeComposioTriggers(installationId),
  });

const triggerTypesQueryOptions = (installationId: string, providerId: RecipeConnectorProvider) =>
  queryOptions({
    queryKey: recipeComposioTriggerTypesQueryKey(installationId, providerId),
    queryFn: () => listRecipeComposioTriggerTypes(installationId, providerId),
  });

export function useRecipeComposioTriggers(
  installationId: string,
  providerId: RecipeConnectorProvider,
  enabled = true,
) {
  const triggers = useQuery({ ...triggersQueryOptions(installationId), enabled });
  const triggerTypes = useQuery({
    ...triggerTypesQueryOptions(installationId, providerId),
    enabled,
  });
  const refreshTriggersKeys = [recipeComposioTriggersQueryKey(installationId)];
  const createTrigger = useMutation({
    mutationFn: (input: RecipeComposioTriggerCreateRequest) =>
      createRecipeComposioTrigger(installationId, input),
    meta: { invalidates: refreshTriggersKeys, awaitInvalidation: true },
  });
  const updateTrigger = useMutation({
    mutationFn: ({ triggerId, status }: { triggerId: string; status: "active" | "paused" }) =>
      updateInstallationTrigger(installationId, triggerId, status),
    meta: { invalidates: refreshTriggersKeys, awaitInvalidation: true },
  });
  const deleteTrigger = useMutation({
    mutationFn: (triggerId: string) => deleteInstallationTrigger(installationId, triggerId),
    meta: { invalidates: refreshTriggersKeys, awaitInvalidation: true },
  });

  return { triggers, triggerTypes, createTrigger, updateTrigger, deleteTrigger };
}
