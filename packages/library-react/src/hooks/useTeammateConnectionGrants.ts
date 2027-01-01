import { apiService } from "@ngriffin_uk/polychat-library-client";
import type { UpsertTeammateConnectionGrant } from "@ngriffin_uk/polychat-schemas";
import { useMutation, useQuery, queryOptions } from "@tanstack/react-query";

export const teammateConnectionGrantQueryKey = (contextId: string) =>
  ["teammate-connection-grants", contextId] as const;

export const teammateConnectionGrantsQueryOptions = (contextId: string | undefined) =>
  queryOptions({
    queryKey: teammateConnectionGrantQueryKey(contextId ?? ""),
    queryFn: () => apiService.listTeammateConnectionGrants(contextId ?? ""),
  });

export function useTeammateConnectionGrants(contextId: string | undefined) {
  const query = useQuery({
    ...teammateConnectionGrantsQueryOptions(contextId),
    enabled: Boolean(contextId),
  });
  const update = useMutation({
    mutationFn: (input: UpsertTeammateConnectionGrant) =>
      apiService.upsertTeammateConnectionGrant(contextId ?? "", input),
    meta: {
      invalidates: [teammateConnectionGrantQueryKey(contextId ?? "")],
      awaitInvalidation: true,
    },
  });

  return {
    ...query,
    grants: query.data?.grants ?? [],
    connections: query.data?.connections ?? [],
    update,
  };
}
