import { apiService } from "@ngriffin_uk/polychat-library-client";
import { useMutation, useQuery, queryOptions } from "@tanstack/react-query";

interface ApiKey {
  id: string;
  name: string;
  created_at: string;
}

interface NewApiKeyResponse extends ApiKey {
  apiKey: string;
}

export const API_KEY_QUERY_KEYS = {
  all: ["api-keys"],
} as const;

export const apiKeysQueryOptions = () =>
  queryOptions<ApiKey[]>({
    queryKey: API_KEY_QUERY_KEYS.all,
    queryFn: () => apiService.getUserApiKeys(),
    staleTime: 1000 * 60 * 5,
  });

export function useApiKeys() {
  const {
    data: apiKeys,
    isLoading: isLoadingApiKeys,
    error: errorLoadingApiKeys,
  } = useQuery(apiKeysQueryOptions());

  const describeFailure = (action: string) => (error: Error) => ({
    message: `Failed to ${action} API key: ${error.message || "Unknown error"}`,
  });

  const createApiKeyMutation = useMutation<NewApiKeyResponse, Error, { name?: string }>({
    mutationFn: ({ name }) => apiService.createApiKey(name),
    meta: { errorToast: describeFailure("create"), invalidates: [API_KEY_QUERY_KEYS.all] },
  });

  const deleteApiKeyMutation = useMutation<void, Error, { keyId: string }>({
    mutationFn: ({ keyId }) => apiService.deleteApiKey(keyId),
    meta: { errorToast: describeFailure("delete"), invalidates: [API_KEY_QUERY_KEYS.all] },
  });

  return {
    apiKeys: apiKeys || [],
    isLoadingApiKeys,
    errorLoadingApiKeys,
    createApiKey: createApiKeyMutation.mutateAsync,
    isCreatingApiKey: createApiKeyMutation.isPending,
    errorCreatingApiKey: createApiKeyMutation.error,
    deleteApiKey: deleteApiKeyMutation.mutate,
    isDeletingApiKey: deleteApiKeyMutation.isPending,
    errorDeletingApiKey: deleteApiKeyMutation.error,
  };
}
