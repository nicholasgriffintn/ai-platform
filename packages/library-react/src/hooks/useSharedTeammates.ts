import { apiService, type SharedTeammateFilters } from "@ngriffin_uk/polychat-library-client";
import type { SharedTeammateSummary } from "@ngriffin_uk/polychat-schemas";
import { useMutation, useQuery, queryOptions } from "@tanstack/react-query";
import { toast } from "sonner";

import { capabilityCatalogQueryKey } from "./useCapabilityCatalog.js";
import { TEAMMATES_QUERY_KEYS } from "./useTeammates.js";

export const SHARED_TEAMMATES_QUERY_KEYS = {
  all: ["sharedTeammates"],
  featured: ["sharedTeammates", "featured"],
  categories: ["sharedTeammates", "categories"],
  tags: ["sharedTeammates", "tags"],
  listing: (teammateId: string) => ["sharedTeammates", "listing", teammateId],
} as const;

const CATALOGUE_STALE_TIME = 1000 * 60 * 60;
const MARKETPLACE_STALE_TIME = 1000 * 60;

export const sharedTeammateCategoriesQueryOptions = () =>
  queryOptions<string[]>({
    queryKey: SHARED_TEAMMATES_QUERY_KEYS.categories,
    queryFn: () => apiService.getSharedCategories(),
    staleTime: CATALOGUE_STALE_TIME,
  });

export const sharedTeammateTagsQueryOptions = () =>
  queryOptions<string[]>({
    queryKey: SHARED_TEAMMATES_QUERY_KEYS.tags,
    queryFn: () => apiService.getSharedTags(),
    staleTime: CATALOGUE_STALE_TIME,
  });

export function useSharedTeammateCategories(enabled = true) {
  const categoriesQuery = useQuery({ ...sharedTeammateCategoriesQueryOptions(), enabled });
  const tagsQuery = useQuery({ ...sharedTeammateTagsQueryOptions(), enabled });

  return {
    categories: categoriesQuery.data ?? [],
    tags: tagsQuery.data ?? [],
  };
}

export const sharedTeammatesQueryOptions = (filters?: SharedTeammateFilters) =>
  queryOptions<SharedTeammateSummary[]>({
    queryKey: [...SHARED_TEAMMATES_QUERY_KEYS.all, filters],
    queryFn: () => apiService.listSharedTeammates(filters),
    staleTime: MARKETPLACE_STALE_TIME,
  });

export const featuredTeammatesQueryOptions = (limit?: number) =>
  queryOptions<SharedTeammateSummary[]>({
    queryKey: SHARED_TEAMMATES_QUERY_KEYS.featured,
    queryFn: () => apiService.listFeaturedSharedTeammates(limit),
    staleTime: MARKETPLACE_STALE_TIME,
  });

export function useSharedTeammates(filters?: SharedTeammateFilters, enabled = true) {
  const { categories, tags } = useSharedTeammateCategories(enabled);

  const { data: sharedTeammates = [], isLoading: isLoadingSharedTeammates } = useQuery({
    ...sharedTeammatesQueryOptions(filters),
    enabled,
  });

  const { data: featuredTeammates = [], isLoading: isLoadingFeaturedTeammates } = useQuery({
    ...featuredTeammatesQueryOptions(filters?.limit),
    enabled,
  });

  const installMutation = useMutation<unknown, Error, string>({
    mutationFn: (sharedTeammateId) => apiService.installSharedTeammate(sharedTeammateId),
    onSettled: (_result, error) => {
      if (!error) {
        toast.success("Teammate installed");
      }
    },
    meta: {
      errorToast: (error) => ({ message: `Failed to install teammate: ${error.message}` }),
      invalidates: [
        TEAMMATES_QUERY_KEYS.all,
        capabilityCatalogQueryKey(),
        SHARED_TEAMMATES_QUERY_KEYS.all,
      ],
      awaitInvalidation: true,
    },
  });

  return {
    sharedTeammates,
    isLoadingSharedTeammates,
    featuredTeammates,
    isLoadingFeaturedTeammates,
    installSharedTeammate: installMutation.mutateAsync,
    isInstalling: installMutation.isPending,
    categories,
    tags,
  };
}

export interface ShareTeammateInput {
  name: string;
  description?: string;
  category?: string;
  tags?: string[];
}

export const teammateSharingQueryOptions = (teammateId: string | null) =>
  queryOptions<SharedTeammateSummary | null>({
    queryKey: SHARED_TEAMMATES_QUERY_KEYS.listing(teammateId ?? ""),
    queryFn: () => apiService.getSharedTeammateListingForTeammate(teammateId ?? ""),
    staleTime: MARKETPLACE_STALE_TIME,
  });

export function useTeammateSharing(teammateId: string | null) {
  const { categories } = useSharedTeammateCategories(teammateId !== null);

  const listingQuery = useQuery({
    ...teammateSharingQueryOptions(teammateId),
    enabled: teammateId !== null,
  });

  const shareMutation = useMutation<unknown, Error, ShareTeammateInput>({
    mutationFn: ({ name, description, category, tags }) => {
      if (!teammateId) {
        throw new Error("No teammate selected to share");
      }

      return apiService.shareTeammate(teammateId, name, description, undefined, category, tags);
    },
    onSettled: (_result, error) => {
      if (!error) {
        toast.success("Teammate shared");
      }
    },
    meta: {
      errorToast: (error) => ({ message: `Failed to share teammate: ${error.message}` }),
      invalidates: [SHARED_TEAMMATES_QUERY_KEYS.all],
      awaitInvalidation: true,
    },
  });

  const unshareMutation = useMutation<void, Error, string>({
    mutationFn: (sharedTeammateId) => apiService.unshareTeammate(sharedTeammateId),
    onSettled: (_result, error) => {
      if (!error) {
        toast.success("Teammate removed from the marketplace");
      }
    },
    meta: {
      errorToast: (error) => ({ message: `Failed to stop sharing teammate: ${error.message}` }),
      invalidates: [SHARED_TEAMMATES_QUERY_KEYS.all],
      awaitInvalidation: true,
    },
  });

  return {
    categories,
    listing: listingQuery.data ?? null,
    isLoadingListing: teammateId !== null && listingQuery.isLoading,
    listingError: listingQuery.error,
    shareTeammate: shareMutation.mutateAsync,
    isSharing: shareMutation.isPending,
    unshareTeammate: unshareMutation.mutateAsync,
    isUnsharing: unshareMutation.isPending,
  };
}
