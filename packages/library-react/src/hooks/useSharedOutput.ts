import { getSharedOutput } from "@ngriffin_uk/polychat-library-client";
import { queryOptions, useQuery } from "@tanstack/react-query";

const sharedOutputQueryOptions = (token: string | undefined) =>
  queryOptions({
    queryKey: ["shared-output", token],
    queryFn: () => getSharedOutput(token ?? ""),
    enabled: Boolean(token),
    retry: false,
    staleTime: Number.POSITIVE_INFINITY,
  });

export function useSharedOutput(token: string | undefined) {
  return useQuery(sharedOutputQueryOptions(token));
}
