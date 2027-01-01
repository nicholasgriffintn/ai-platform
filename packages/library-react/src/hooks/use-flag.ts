import { getFlagBootstrap, useChatStore } from "@ngriffin_uk/polychat-library-client";
import { createBootstrapProvider, type FlagValue } from "@ngriffin_uk/polychat-library-flags";
import { useQuery, queryOptions } from "@tanstack/react-query";

export const FLAG_BOOTSTRAP_QUERY_KEY = "flag-bootstrap";

const FLAG_BOOTSTRAP_STALE_MS = 1000 * 60 * 5;

export const flagBootstrapQueryOptions = (identity: number | string) =>
  queryOptions({
    queryKey: [FLAG_BOOTSTRAP_QUERY_KEY, identity],
    queryFn: getFlagBootstrap,
    staleTime: FLAG_BOOTSTRAP_STALE_MS,
  });

export const flagQueryOptions = <T extends FlagValue>(
  identity: number | string,
  flagKey: string,
  defaultValue: T,
) =>
  queryOptions({
    queryKey: [FLAG_BOOTSTRAP_QUERY_KEY, identity, flagKey],
    queryFn: async ({ client }) => {
      const bootstrap = await client.fetchQuery(flagBootstrapQueryOptions(identity));

      return createBootstrapProvider(bootstrap.evaluations).resolve(flagKey, defaultValue, {});
    },
    staleTime: FLAG_BOOTSTRAP_STALE_MS,
  });

export function useFlag<T extends FlagValue>(flagKey: string, defaultValue: T): T {
  const identity = useChatStore((state) => state.user?.id ?? "anonymous");
  const { data } = useQuery(flagQueryOptions(identity, flagKey, defaultValue));

  return data?.value ?? defaultValue;
}
