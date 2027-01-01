import type {
  CreateDiscoverWindDown,
  DiscoverWindDown,
  DiscoverWindDownBed,
  DiscoverWindDownTonight,
  DiscoverEpisode,
  DiscoverEpisodeProgress,
  DiscoverEpisodeViewerProgress,
  DiscoverFollow,
  DiscoverEdition,
  DiscoverEditionTime,
  DiscoverFeedbackRequest,
  DiscoverFeedbackResponse,
  DiscoverListenResponse,
  DiscoverRefreshResponse,
  DiscoverResponse,
  DiscoverSettings,
  Source,
  UpdateDiscoverSettings,
  DiscoverDayProfile,
  UpdateDiscoverDayProfile,
  DiscoverFeedPage,
  DiscoverFeedQuery,
  DiscoverSeenRequest,
} from "@ngriffin_uk/polychat-schemas";

import { apiMediaUrl } from "./media-url.js";
import { requestApi, requestApiBlob } from "./openapi-client.js";

export function getDiscover(): Promise<DiscoverResponse> {
  return requestApi("get", "/discover");
}

export function updateDiscoverDayProfile(
  input: UpdateDiscoverDayProfile,
): Promise<DiscoverDayProfile> {
  return requestApi("patch", "/discover/day-profile", { body: input });
}

export function getDiscoverFeed(input: Partial<DiscoverFeedQuery> = {}): Promise<DiscoverFeedPage> {
  return requestApi("get", "/discover/feed", { query: { after: input.after, limit: input.limit } });
}

export function markDiscoverSeen(input: DiscoverSeenRequest): Promise<{ updated: number }> {
  return requestApi("post", "/discover/feed/seen", { body: input });
}

export function dismissDiscoverItem(itemId: string): Promise<{ updated: number }> {
  return requestApi("post", "/discover/feed/{item_id}/dismiss", {
    path: { item_id: itemId },
  });
}

export function refreshDiscoverCurrent(): Promise<DiscoverRefreshResponse> {
  return requestApi("post", "/discover/current/refresh");
}

export function getHouseDiscoverEdition(): Promise<DiscoverEdition> {
  return requestApi("get", "/discover/house");
}

export function getDiscoverEdition(
  date: string,
  edition: DiscoverEditionTime = "morning",
): Promise<DiscoverEdition> {
  return requestApi("get", "/discover/editions/{date}", { path: { date }, query: { edition } });
}

export function updateDiscoverSettings(input: UpdateDiscoverSettings): Promise<DiscoverSettings> {
  return requestApi("patch", "/discover/settings", { body: input });
}

export function refreshDiscover(): Promise<DiscoverRefreshResponse> {
  return requestApi("post", "/discover/refresh");
}

export function sendDiscoverFeedback(
  input: DiscoverFeedbackRequest,
): Promise<DiscoverFeedbackResponse> {
  return requestApi("post", "/discover/feedback", { body: input });
}

export function getDiscoverCover(coverId: string): Promise<Blob> {
  return requestApiBlob("/discover/covers/{cover_id}", { path: { cover_id: coverId } });
}

export function getDiscoverItemImage(itemId: string): Promise<Blob> {
  return requestApiBlob("/discover/feed/{item_id}/image", { path: { item_id: itemId } });
}

export function followDiscoverTopic(topic: string): Promise<DiscoverFollow> {
  return requestApi("post", "/discover/follows", { body: { topic } });
}

export function unfollowDiscoverTopic(notebookId: string): Promise<{ notebookId: string }> {
  return requestApi("delete", "/discover/follows/{notebook_id}", {
    path: { notebook_id: notebookId },
  });
}

export function requestDiscoverListen(editionId: string): Promise<DiscoverListenResponse> {
  return requestApi("post", "/discover/editions/{edition_id}/listen", {
    path: { edition_id: editionId },
  });
}

export function requestDiscoverWeek(editionId: string): Promise<{ queued: true }> {
  return requestApi("post", "/discover/editions/{edition_id}/week", {
    path: { edition_id: editionId },
  });
}

export function requestDiscoverFraming(editionId: string, cardId: string): Promise<Source> {
  return requestApi("post", "/discover/editions/{edition_id}/cards/{card_id}/framing", {
    path: { edition_id: editionId, card_id: cardId },
  });
}

function episodePath(episodeId: string, suffix = ""): string {
  return `/discover/episodes/${encodeURIComponent(episodeId)}${suffix}`;
}

export function getDiscoverEpisode(episodeId: string): Promise<DiscoverEpisode> {
  return requestApi("get", "/discover/episodes/{episode_id}", { path: { episode_id: episodeId } });
}

export function requestDiscoverEpisode(editionId: string): Promise<{ queued: true }> {
  return requestApi("post", "/discover/editions/{edition_id}/episode", {
    path: { edition_id: editionId },
  });
}

export function getDiscoverEpisodeAudioUrl(episodeId: string, chapter: number): string {
  return apiMediaUrl(episodePath(episodeId, `/chapters/${chapter}/audio`));
}

export function recordDiscoverEpisodeProgress(
  episodeId: string,
  progress: DiscoverEpisodeProgress,
): Promise<DiscoverEpisodeViewerProgress> {
  return requestApi("post", "/discover/episodes/{episode_id}/progress", {
    path: { episode_id: episodeId },
    body: progress,
  });
}

export function retryDiscoverEpisodeChapter(
  episodeId: string,
  chapter: number,
): Promise<{ queued: true }> {
  return requestApi("post", "/discover/episodes/{episode_id}/chapters/{chapter}/retry", {
    path: { episode_id: episodeId, chapter },
  });
}

export function getDiscoverEpisodeShotUrl(
  episodeId: string,
  location: { chapter: number; scene: number; shot: number },
): string {
  return apiMediaUrl(
    episodePath(
      episodeId,
      `/chapters/${location.chapter}/scenes/${location.scene}/shots/${location.shot}`,
    ),
  );
}

export function startDiscoverWindDown(input: CreateDiscoverWindDown): Promise<DiscoverWindDown> {
  return requestApi("post", "/discover/wind-down", { body: input });
}

export function startDiscoverStory(editionId: string, cardId: string): Promise<DiscoverWindDown> {
  return requestApi("post", "/discover/editions/{edition_id}/cards/{card_id}/story", {
    path: { edition_id: editionId, card_id: cardId },
  });
}

export function getDiscoverWindDown(windDownId: string): Promise<DiscoverWindDown> {
  return requestApi("get", "/discover/wind-down/{wind_down_id}", {
    path: { wind_down_id: windDownId },
  });
}

export function getDiscoverWindDownTonight(): Promise<DiscoverWindDownTonight> {
  return requestApi("get", "/discover/wind-down/tonight");
}

export function getDiscoverWindDownBedUrl(bed: DiscoverWindDownBed): string {
  return apiMediaUrl(`/discover/wind-down/beds/${encodeURIComponent(bed)}`);
}

export function getDiscoverWindDownStepUrl(windDownId: string, step: number): string {
  return apiMediaUrl(`/discover/wind-down/${encodeURIComponent(windDownId)}/steps/${step}/audio`);
}

export function queueDiscoverSeasonListen(seasonId: string): Promise<{ queued: true }> {
  return requestApi("post", "/discover/seasons/{season_id}/listen", {
    path: { season_id: seasonId },
  });
}
