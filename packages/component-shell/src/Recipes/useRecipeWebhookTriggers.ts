import {
  createRecipeWebhookTrigger,
  deleteInstallationTrigger,
  listRecipeWebhookTriggers,
  rotateRecipeWebhookTrigger,
  updateRecipeWebhookTriggerStatus,
} from "@ngriffin_uk/polychat-library-client";
import type { RecipeWebhookTriggerCreateRequest } from "@ngriffin_uk/polychat-schemas";
import { useMutation, useQuery, queryOptions } from "@tanstack/react-query";

export const recipeWebhookTriggersQueryKey = (installationId: string) =>
  ["recipe-webhook-triggers", installationId] as const;

const recipeWebhookTriggersQueryOptions = (installationId: string) =>
  queryOptions({
    queryKey: recipeWebhookTriggersQueryKey(installationId),
    queryFn: () => listRecipeWebhookTriggers(installationId),
  });

export function useRecipeWebhookTriggers(installationId: string) {
  const triggers = useQuery(recipeWebhookTriggersQueryOptions(installationId));
  const refreshTriggersKeys = [recipeWebhookTriggersQueryKey(installationId)];
  const createTrigger = useMutation({
    mutationFn: (input: RecipeWebhookTriggerCreateRequest) =>
      createRecipeWebhookTrigger(installationId, input),
    meta: { invalidates: refreshTriggersKeys, awaitInvalidation: true },
  });
  const updateTrigger = useMutation({
    mutationFn: ({ triggerId, status }: { triggerId: string; status: "active" | "paused" }) =>
      updateRecipeWebhookTriggerStatus(installationId, triggerId, status),
    meta: { invalidates: refreshTriggersKeys, awaitInvalidation: true },
  });
  const rotateTrigger = useMutation({
    mutationFn: (triggerId: string) => rotateRecipeWebhookTrigger(installationId, triggerId),
    meta: { invalidates: refreshTriggersKeys, awaitInvalidation: true },
  });
  const deleteTrigger = useMutation({
    mutationFn: (triggerId: string) => deleteInstallationTrigger(installationId, triggerId),
    meta: { invalidates: refreshTriggersKeys, awaitInvalidation: true },
  });

  return { triggers, createTrigger, updateTrigger, rotateTrigger, deleteTrigger };
}
