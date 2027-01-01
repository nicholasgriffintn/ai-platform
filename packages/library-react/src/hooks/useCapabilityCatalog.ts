import {
  fetchCapabilityCatalog,
  fetchPublicCapabilityCatalogue,
  useChatStore,
} from "@ngriffin_uk/polychat-library-client";
import { useQuery, queryOptions } from "@tanstack/react-query";

export const CAPABILITY_CATALOG_QUERY_KEY = ["capabilityCatalog"] as const;

export const PUBLIC_CAPABILITY_CATALOGUE_QUERY_KEY = ["publicCapabilityCatalogue"] as const;

export const capabilityCatalogQueryKey = (projectId?: string) =>
  [...CAPABILITY_CATALOG_QUERY_KEY, projectId ?? "personal"] as const;

const CATALOG_STALE_TIME = 30 * 60 * 1000;
const CATALOG_GC_TIME = 60 * 60 * 1000;
const PERSONAL_CATALOG_STALE_TIME = 10 * 1000;

export const capabilityCatalogQueryOptions = (projectId?: string) =>
  queryOptions({
    queryKey: capabilityCatalogQueryKey(projectId),
    queryFn: () => fetchCapabilityCatalog(projectId),
    staleTime: PERSONAL_CATALOG_STALE_TIME,
    gcTime: CATALOG_GC_TIME,
  });

export function useCapabilityCatalog(projectId?: string, options: { enabled?: boolean } = {}) {
  const isAuthenticated = useChatStore((state) => state.isAuthenticated);
  const isAuthenticationLoading = useChatStore((state) => state.isAuthenticationLoading);

  return useQuery({
    ...capabilityCatalogQueryOptions(projectId),
    enabled: (options.enabled ?? true) && isAuthenticated && !isAuthenticationLoading,
  });
}

export const publicCapabilityCatalogueQueryOptions = () =>
  queryOptions({
    queryKey: PUBLIC_CAPABILITY_CATALOGUE_QUERY_KEY,
    queryFn: fetchPublicCapabilityCatalogue,
    staleTime: CATALOG_STALE_TIME,
    gcTime: CATALOG_GC_TIME,
  });

export function usePublicCapabilityCatalogue() {
  return useQuery(publicCapabilityCatalogueQueryOptions());
}
