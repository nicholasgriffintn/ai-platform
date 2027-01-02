import {
  getCoverageTracker,
  getStory,
  getStoryEntity,
  getStoryWorld,
} from "@ngriffin_uk/polychat-library-client";
import { useQuery, queryOptions } from "@tanstack/react-query";

const STORY_STALE_MS = 1000 * 60 * 5;

export const storyQueryOptions = (storyId: string | undefined) =>
  queryOptions({
    queryKey: ["stories", storyId],
    queryFn: () => getStory(storyId ?? ""),
    staleTime: STORY_STALE_MS,
  });

export function useStory(storyId: string | undefined) {
  return useQuery({ ...storyQueryOptions(storyId), enabled: Boolean(storyId) });
}

export const storyEntityQueryOptions = (entityId: string | undefined) =>
  queryOptions({
    queryKey: ["stories", "entities", entityId],
    queryFn: () => getStoryEntity(entityId ?? ""),
    staleTime: STORY_STALE_MS,
  });

export function useStoryEntity(entityId: string | undefined) {
  return useQuery({ ...storyEntityQueryOptions(entityId), enabled: Boolean(entityId) });
}

export const storyWorldQueryOptions = (storyId: string | undefined) =>
  queryOptions({
    queryKey: ["stories", storyId, "world"],
    queryFn: () => getStoryWorld(storyId ?? ""),
    staleTime: STORY_STALE_MS,
  });

export function useStoryWorld(storyId: string | undefined) {
  return useQuery({ ...storyWorldQueryOptions(storyId), enabled: Boolean(storyId) });
}

export const COVERAGE_TRACKER_QUERY_KEY = ["stories", "tracker"] as const;

export const coverageTrackerQueryOptions = (weeks: number) =>
  queryOptions({
    queryKey: [...COVERAGE_TRACKER_QUERY_KEY, weeks],
    queryFn: () => getCoverageTracker(weeks),
    staleTime: STORY_STALE_MS,
  });

export function useCoverageTracker(weeks: number, enabled = true) {
  return useQuery({ ...coverageTrackerQueryOptions(weeks), enabled });
}
