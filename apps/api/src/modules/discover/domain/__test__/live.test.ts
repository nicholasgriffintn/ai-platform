import { describe, expect, it } from "vitest";

import {
  discoverLiveContentSchema,
  emptyDiscoverLive,
  isDiscoverImageType,
  mergeDiscoverLiveItems,
} from "../live";

describe("isDiscoverImageType", () => {
  it("accepts photos and refuses anything that can carry script", () => {
    expect(isDiscoverImageType("image/jpeg")).toBe(true);
    expect(isDiscoverImageType("image/webp; charset=binary")).toBe(true);
    expect(isDiscoverImageType("image/svg+xml")).toBe(false);
    expect(isDiscoverImageType("text/html")).toBe(false);
  });
});

describe("mergeDiscoverLiveItems", () => {
  it("keeps the feed saveable when a story comes back as a different kind of card", () => {
    const now = new Date("2027-01-02T07:15:00.000Z");
    const shared = {
      id: "item",
      topic: "Podcasts",
      title: "How the lighthouse keepers of Skerryvore lived",
      url: "https://example.com/skerryvore",
      source: "Example",
      summary: "Keepers spent six weeks at a time on the rock.",
      reason: "You follow Podcasts",
      sensitive: false,
    };
    const candidate = {
      id: "item",
      editionId: "live",
      publishedAt: null,
      observedAt: now.toISOString(),
    };
    const first = mergeDiscoverLiveItems(
      emptyDiscoverLive(),
      [{ ...candidate, fingerprint: "read", card: { ...shared, kind: "read", storyId: "story" } }],
      now,
    );
    const second = mergeDiscoverLiveItems(
      { ...emptyDiscoverLive(), ...first },
      [{ ...candidate, fingerprint: "listen", card: { ...shared, kind: "listen" } }],
      now,
    );

    expect(second.items[0]?.card).toEqual({ ...shared, kind: "listen" });
    expect(discoverLiveContentSchema.safeParse({ ...emptyDiscoverLive(), ...second }).success).toBe(
      true,
    );
  });
});
