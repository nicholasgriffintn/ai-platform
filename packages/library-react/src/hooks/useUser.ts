import { apiService, useChatStore } from "@ngriffin_uk/polychat-library-client";
import { useMutation, useQuery, queryOptions } from "@tanstack/react-query";

import { MODELS_QUERY_KEY } from "../chat/useModels.js";
import { REALTIME_PROVIDERS_QUERY_KEY } from "./useRealtimeProviders.js";

export const USER_QUERY_KEYS = {
  providers: ["user", "providers"],
} as const;

const PROVIDER_CHANGE_KEYS = [
  USER_QUERY_KEYS.providers,
  [MODELS_QUERY_KEY],
  REALTIME_PROVIDERS_QUERY_KEY,
];

export const userProvidersQueryOptions = () =>
  queryOptions({ queryKey: USER_QUERY_KEYS.providers, queryFn: () => apiService.getProviders() });

export function useUser(options?: { enabled?: boolean }) {
  const isAuthenticated = useChatStore((state) => state.isAuthenticated);
  const enabled = (options?.enabled ?? true) && isAuthenticated;

  const { data: providers, isLoading: isLoadingProviders } = useQuery({
    ...userProvidersQueryOptions(),
    enabled,
  });

  const storeProviderApiKeyMutation = useMutation({
    mutationFn: async ({
      providerId,
      apiKey,
      secretKey,
      configuration,
    }: {
      providerId: string;
      apiKey: string;
      secretKey?: string;
      configuration?: Record<string, unknown>;
    }) => {
      await apiService.storeProviderApiKey(providerId, apiKey, secretKey, configuration);
    },
    meta: { invalidates: PROVIDER_CHANGE_KEYS },
  });

  const syncProvidersMutation = useMutation({
    mutationFn: async () => {
      await apiService.syncProviders();
    },
    meta: { invalidates: PROVIDER_CHANGE_KEYS },
  });

  const deleteProviderApiKeyMutation = useMutation({
    mutationFn: async ({ providerId }: { providerId: string }) => {
      await apiService.deleteProviderApiKey(providerId);
    },
    meta: { invalidates: PROVIDER_CHANGE_KEYS },
  });

  return {
    providerSettings: providers?.settings ?? [],
    isLoadingProviderSettings: isLoadingProviders,
    providerSyncRequired: providers?.syncStatus.required ?? false,
    isLoadingProviderSyncStatus: isLoadingProviders,
    storeProviderApiKey: storeProviderApiKeyMutation.mutateAsync,
    isStoringProviderApiKey: storeProviderApiKeyMutation.isPending,
    syncProviders: syncProvidersMutation.mutate,
    isSyncingProviders: syncProvidersMutation.isPending,
    deleteProviderApiKey: deleteProviderApiKeyMutation.mutateAsync,
    isDeletingProviderApiKey: deleteProviderApiKeyMutation.isPending,
  };
}
