import {
  disconnectRecipeConnector,
  searchConnectorPlaces,
  getRecipeConnector,
  listRecipeConnectorAccounts,
  listRecipeConnectors,
  startRecipeConnector,
  storeRecipeConnectorApiKey,
  updateRecipeConnectorAccount,
  useChatStore,
} from "@ngriffin_uk/polychat-library-client";
import type {
  RecipeConnectorAccount,
  RecipeConnectorProvider,
  RecipeConnectorStatus,
} from "@ngriffin_uk/polychat-schemas";
import { useDebouncedValue } from "@ngriffin_uk/polychat-utility-react";
import { useMutation, useQuery, useQueryClient, queryOptions } from "@tanstack/react-query";

import { useCanAccessProFeatures } from "./useCanAccessProFeatures.js";

export const RECIPE_CONNECTORS_QUERY_KEY = ["recipe-connectors"] as const;
export const recipeConnectorAccountsQueryKey = (provider: RecipeConnectorProvider) =>
  [...RECIPE_CONNECTORS_QUERY_KEY, provider, "accounts"] as const;

export const recipeConnectorsQueryOptions = (status?: RecipeConnectorStatus) =>
  queryOptions({
    queryKey: [...RECIPE_CONNECTORS_QUERY_KEY, { status: status ?? "all" }],
    queryFn: () => listRecipeConnectors({ status }),
    staleTime: 60 * 1000,
  });

export function useRecipeConnectors({
  enabled = true,
  status,
}: { enabled?: boolean; status?: RecipeConnectorStatus } = {}) {
  const canAccessProFeatures = useCanAccessProFeatures();
  const isEnabled = canAccessProFeatures && enabled;
  const query = useQuery({ ...recipeConnectorsQueryOptions(status), enabled: isEnabled });

  return {
    ...query,
    data: isEnabled ? query.data : undefined,
    error: isEnabled ? query.error : null,
    isFetching: isEnabled ? query.isFetching : false,
    isLoading: isEnabled ? query.isLoading : false,
  };
}

export const recipeConnectorQueryOptions = (provider: RecipeConnectorProvider) =>
  queryOptions({
    queryKey: [...RECIPE_CONNECTORS_QUERY_KEY, provider],
    queryFn: () => getRecipeConnector(provider),
    staleTime: 60 * 1000,
  });

export function useRecipeConnector(provider: RecipeConnectorProvider) {
  const canAccessProFeatures = useCanAccessProFeatures();

  return useQuery({ ...recipeConnectorQueryOptions(provider), enabled: canAccessProFeatures });
}

export function useStartRecipeConnector() {
  return useMutation({
    mutationFn: ({
      provider,
      returnTo,
      authConfigId,
    }: {
      provider: Parameters<typeof startRecipeConnector>[0];
      returnTo?: string;
      authConfigId?: string;
    }) => startRecipeConnector(provider, returnTo, authConfigId),
  });
}

export function useDisconnectRecipeConnector() {
  return useMutation({
    mutationFn: disconnectRecipeConnector,
    meta: { invalidates: [RECIPE_CONNECTORS_QUERY_KEY], awaitInvalidation: true },
  });
}

export function useStoreRecipeConnectorApiKey() {
  return useMutation({
    mutationFn: ({
      provider,
      credentials,
    }: {
      provider: Parameters<typeof storeRecipeConnectorApiKey>[0];
      credentials: string[];
    }) => storeRecipeConnectorApiKey(provider, { credentials }),
  });
}

export const recipeConnectorAccountsQueryOptions = (provider: RecipeConnectorProvider) =>
  queryOptions({
    queryKey: recipeConnectorAccountsQueryKey(provider),
    queryFn: () => listRecipeConnectorAccounts(provider),
    staleTime: 30 * 1000,
  });

export function useRecipeConnectorAccounts(provider: RecipeConnectorProvider) {
  const isAuthenticated = useChatStore((state) => state.isAuthenticated);

  return useQuery({ ...recipeConnectorAccountsQueryOptions(provider), enabled: isAuthenticated });
}

export function useUpdateRecipeConnectorAccount(provider: RecipeConnectorProvider) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (request: Parameters<typeof updateRecipeConnectorAccount>[1]) =>
      updateRecipeConnectorAccount(provider, request),
    onSuccess: (updatedAccount) => {
      queryClient.setQueryData<{ accounts: RecipeConnectorAccount[] }>(
        recipeConnectorAccountsQueryKey(provider),
        (current) => ({
          accounts: (current?.accounts ?? []).map((account) => ({
            ...account,
            isSelected: updatedAccount.isSelected
              ? account.id === updatedAccount.id
              : account.isSelected,
            ...(account.id === updatedAccount.id ? updatedAccount : {}),
          })),
        }),
      );
    },
  });
}

export const connectorPlacesQueryOptions = (provider: RecipeConnectorProvider, query: string) =>
  queryOptions({
    queryKey: [...RECIPE_CONNECTORS_QUERY_KEY, provider, "places", query],
    queryFn: () => searchConnectorPlaces(provider, query),
    staleTime: 5 * 60 * 1000,
    retry: false,
  });

export function useConnectorPlaces(
  provider: RecipeConnectorProvider,
  input: string,
  enabled: boolean,
) {
  const query = useDebouncedValue(input.trim(), 350);

  return useQuery({
    ...connectorPlacesQueryOptions(provider, query),
    enabled: enabled && query.length >= 2,
  });
}
