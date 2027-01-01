import type {
  CoverageTracker,
  EntityPage,
  StoryPage,
  StoryWorld,
} from "@ngriffin_uk/polychat-schemas";

import { requestApi } from "./openapi-client.js";

export function getStory(storyId: string): Promise<StoryPage> {
  return requestApi("get", "/stories/{story_id}", { path: { story_id: storyId } });
}

export function getStoryEntity(entityId: string): Promise<EntityPage> {
  return requestApi("get", "/stories/entities/{entity_id}", { path: { entity_id: entityId } });
}

export function getStoryWorld(storyId: string): Promise<StoryWorld> {
  return requestApi("get", "/stories/{story_id}/world", { path: { story_id: storyId } });
}

export function getCoverageTracker(weeks?: number): Promise<CoverageTracker> {
  return requestApi("get", "/stories/tracker", { query: { weeks } });
}
