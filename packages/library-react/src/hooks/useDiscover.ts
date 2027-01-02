import {
  followDiscoverTopic,
  getDiscover,
  getDiscoverCover,
  getDiscoverItemImage,
  getDiscoverEpisode,
  getDiscoverWindDown,
  getDiscoverWindDownTonight,
  getHouseDiscoverEdition,
  queueDiscoverSeasonListen,
  startDiscoverStory,
  startDiscoverWindDown,
  unfollowDiscoverTopic,
  refreshDiscover,
  requestDiscoverEpisode,
  recordDiscoverEpisodeProgress,
  requestDiscoverFraming,
  requestDiscoverListen,
  requestDiscoverWeek,
  retryDiscoverEpisodeChapter,
  sendDiscoverFeedback,
  updateDiscoverSettings,
} from "@ngriffin_uk/polychat-library-client";
import type {
  CreateDiscoverWindDown,
  DiscoverEpisode,
  DiscoverEpisodeProgress,
  DiscoverFeedbackRequest,
  DiscoverResponse,
  DiscoverWindDown,
  Source,
  UpdateDiscoverSettings,
} from "@ngriffin_uk/polychat-schemas";
import { useMutation, useQuery, useQueryClient, queryOptions } from "@tanstack/react-query";

import { typedMutationOptions } from "../lib/mutations/mutation-meta.js";
import { useLiveOrPoll } from "../sync/live-or-poll.js";
import { NOTEBOOKS_QUERY_KEY } from "./useNotebooks.js";
import { SOURCE_QUERY_KEYS } from "./useSources.js";
import { COVERAGE_TRACKER_QUERY_KEY } from "./useStory.js";

export const DISCOVER_QUERY_KEY = ["discover"] as const;

const AWAITING_EDITION_POLL_MS = 8_000;

function isAwaitingEdition(data: DiscoverResponse | undefined, requestedAt: number | null) {
  if (requestedAt === null) {
    return false;
  }

  const generatedAt = data?.edition ? Date.parse(data.edition.generatedAt) : Number.NaN;

  return !Number.isFinite(generatedAt) || generatedAt < requestedAt;
}

function isAwaitingMedia(data: DiscoverResponse | undefined, mediaRequestedAt: number | null) {
  const edition = data?.edition;

  if (!edition) {
    return false;
  }

  return (
    edition.cards.some((card) => card.kind === "topic" && !card.coverId) ||
    (mediaRequestedAt !== null && !edition.episodeId && !edition.episodeFailed)
  );
}

export const discoverQueryOptions = () =>
  queryOptions({ queryKey: DISCOVER_QUERY_KEY, queryFn: getDiscover });

export function useDiscover(
  enabled: boolean,
  requestedAt: number | null = null,
  mediaRequestedAt: number | null = null,
) {
  const liveOrPoll = useLiveOrPoll();
  const query = useQuery({
    ...discoverQueryOptions(),
    enabled,
    refetchInterval: (current) =>
      liveOrPoll(
        current,
        isAwaitingEdition(current.state.data, requestedAt) ||
          isAwaitingMedia(current.state.data, mediaRequestedAt)
          ? AWAITING_EDITION_POLL_MS
          : current.state.data?.settings.enabled
            ? 60_000
            : false,
        "discover.changed",
      ),
  });

  return { ...query, isAwaitingEdition: isAwaitingEdition(query.data, requestedAt) };
}

export const HOUSE_DISCOVER_QUERY_KEY = ["discover", "house"] as const;

const HOUSE_EDITION_STALE_MS = 60 * 60 * 1000;

export const houseDiscoverEditionQueryOptions = () =>
  queryOptions({
    queryKey: HOUSE_DISCOVER_QUERY_KEY,
    queryFn: getHouseDiscoverEdition,
    staleTime: HOUSE_EDITION_STALE_MS,
  });

export function useHouseDiscoverEdition(enabled: boolean) {
  return useQuery({ ...houseDiscoverEditionQueryOptions(), enabled });
}

export function useUpdateDiscoverSettings() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (input: UpdateDiscoverSettings) => updateDiscoverSettings(input),
    onSuccess: (settings) => {
      queryClient.setQueryData<DiscoverResponse>(DISCOVER_QUERY_KEY, (current) =>
        current ? { ...current, settings } : current,
      );
    },
    meta: { invalidates: [DISCOVER_QUERY_KEY, COVERAGE_TRACKER_QUERY_KEY] },
  });
}

export function useRefreshDiscover() {
  return useMutation({ mutationFn: () => refreshDiscover() });
}

export function useDiscoverFeedback() {
  const queryClient = useQueryClient();

  return useMutation(
    typedMutationOptions({
      mutationFn: (input: DiscoverFeedbackRequest) => sendDiscoverFeedback(input),
      onSuccess: (result, input) => {
        queryClient.setQueryData<DiscoverResponse>(DISCOVER_QUERY_KEY, (current) =>
          current?.edition?.id === input.editionId
            ? {
                ...current,
                edition: {
                  ...current.edition,
                  feedback: { ...current.edition.feedback, [result.cardId]: result.signals },
                },
              }
            : current,
        );
      },
      meta: {
        invalidates: ({ editionId }) =>
          editionId.startsWith("discover_live_") ? [DISCOVER_QUERY_KEY] : [],
      },
    }),
  );
}

const DISCOVER_MEDIA_QUERY_KEY = ["discover-media"] as const;

export const discoverCoverQueryOptions = (coverId: string | undefined) =>
  queryOptions({
    queryKey: [...DISCOVER_MEDIA_QUERY_KEY, "cover", coverId],
    queryFn: () => getDiscoverCover(coverId ?? ""),
    staleTime: Number.POSITIVE_INFINITY,
    retry: false,
  });

export function useDiscoverCover(coverId: string | undefined) {
  return useQuery({ ...discoverCoverQueryOptions(coverId), enabled: Boolean(coverId) });
}

export const discoverItemImageQueryOptions = (itemId: string | undefined) =>
  queryOptions({
    queryKey: [...DISCOVER_MEDIA_QUERY_KEY, "item-image", itemId],
    queryFn: () => getDiscoverItemImage(itemId ?? ""),
    staleTime: Number.POSITIVE_INFINITY,
    retry: false,
  });

export function useDiscoverItemImage(itemId: string | undefined) {
  return useQuery({ ...discoverItemImageQueryOptions(itemId), enabled: Boolean(itemId) });
}

export function useDiscoverFollows() {
  const refreshKeys = [DISCOVER_QUERY_KEY, [NOTEBOOKS_QUERY_KEY]];
  const follow = useMutation({
    mutationFn: (topic: string) => followDiscoverTopic(topic),
    meta: { invalidates: refreshKeys, awaitInvalidation: true },
  });
  const unfollow = useMutation({
    mutationFn: (notebookId: string) => unfollowDiscoverTopic(notebookId),
    meta: { invalidates: refreshKeys, awaitInvalidation: true },
  });

  return { follow, unfollow };
}

export function useRequestDiscoverWeek() {
  return useMutation({
    mutationFn: (editionId: string) => requestDiscoverWeek(editionId),
    meta: { invalidates: [DISCOVER_QUERY_KEY], awaitInvalidation: true },
  });
}

export function useRequestDiscoverListen() {
  return useMutation({
    mutationFn: (editionId: string) => requestDiscoverListen(editionId),
    meta: { invalidates: [DISCOVER_QUERY_KEY], awaitInvalidation: true },
  });
}

export function useDiscoverFraming(editionId: string, cardId: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: () => requestDiscoverFraming(editionId, cardId),
    onSuccess: (source: Source) =>
      queryClient.setQueryData(SOURCE_QUERY_KEYS.detail(source.id), source),
  });
}

const EPISODE_POLL_MS = 6_000;
const WIND_DOWN_POLL_MS = 3_000;

function isEpisodeInProgress(episode: DiscoverEpisode | undefined): boolean {
  return Boolean(
    episode?.chapters.some(
      (chapter) =>
        (chapter.status !== "ready" && chapter.status !== "failed") ||
        (chapter.status === "ready" &&
          chapter.scenes.some((scene) => scene.shots.some((shot) => !shot.image))),
    ),
  );
}

function isWindDownInProgress(windDown: DiscoverWindDown | undefined): boolean {
  return windDown?.status === "pending" || windDown?.status === "speaking";
}

export const discoverEpisodeQueryOptions = (episodeId: string | undefined) =>
  queryOptions({
    queryKey: [...DISCOVER_QUERY_KEY, "episode", episodeId],
    queryFn: () => getDiscoverEpisode(episodeId ?? ""),
  });

export function useDiscoverEpisode(episodeId: string | undefined) {
  const liveOrPoll = useLiveOrPoll();

  return useQuery({
    ...discoverEpisodeQueryOptions(episodeId),
    enabled: Boolean(episodeId),
    refetchInterval: (query) =>
      liveOrPoll(
        query,
        isEpisodeInProgress(query.state.data) ? EPISODE_POLL_MS : false,
        "discover.changed",
      ),
  });
}

export function useRecordDiscoverEpisodeProgress(episodeId: string) {
  return useMutation({
    mutationFn: (progress: DiscoverEpisodeProgress) =>
      recordDiscoverEpisodeProgress(episodeId, progress),
  });
}

export function useRetryDiscoverEpisodeChapter(episodeId: string) {
  return useMutation({
    mutationFn: (chapter: number) => retryDiscoverEpisodeChapter(episodeId, chapter),
    meta: { invalidates: [[...DISCOVER_QUERY_KEY, "episode", episodeId]], awaitInvalidation: true },
  });
}

export function useRequestDiscoverEpisode() {
  return useMutation({ mutationFn: (editionId: string) => requestDiscoverEpisode(editionId) });
}

export const discoverWindDownQueryOptions = (windDownId: string | null | undefined) =>
  queryOptions({
    queryKey: [...DISCOVER_QUERY_KEY, "wind-down", windDownId],
    queryFn: () => getDiscoverWindDown(windDownId ?? ""),
  });

export function useDiscoverWindDown(windDownId: string | null | undefined) {
  const liveOrPoll = useLiveOrPoll();

  return useQuery({
    ...discoverWindDownQueryOptions(windDownId),
    enabled: Boolean(windDownId),
    refetchInterval: (query) =>
      liveOrPoll(
        query,
        isWindDownInProgress(query.state.data) ? WIND_DOWN_POLL_MS : false,
        "discover.changed",
      ),
  });
}

export const discoverWindDownTonightQueryOptions = () =>
  queryOptions({
    queryKey: [...DISCOVER_QUERY_KEY, "wind-down", "tonight"],
    queryFn: getDiscoverWindDownTonight,
  });

export function useDiscoverWindDownTonight(enabled: boolean) {
  return useQuery({ ...discoverWindDownTonightQueryOptions(), enabled });
}

export function useStartDiscoverWindDown() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (input: CreateDiscoverWindDown) => startDiscoverWindDown(input),
    onSuccess: (windDown) => {
      queryClient.setQueryData<DiscoverResponse>(DISCOVER_QUERY_KEY, (current) =>
        current ? { ...current, windDownId: windDown.id } : current,
      );
    },
    meta: { invalidates: [[...DISCOVER_QUERY_KEY, "wind-down", "tonight"]] },
  });
}

export function useStartDiscoverStory() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ editionId, cardId }: { editionId: string; cardId: string }) =>
      startDiscoverStory(editionId, cardId),
    onSuccess: (windDown) => {
      queryClient.setQueryData([...DISCOVER_QUERY_KEY, "wind-down", windDown.id], windDown);
    },
  });
}

export function useQueueDiscoverSeasonListen() {
  return useMutation({ mutationFn: (seasonId: string) => queueDiscoverSeasonListen(seasonId) });
}
