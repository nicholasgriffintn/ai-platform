import { describe, expect, it } from "vitest";

import { fillDiscoverFeed, type DiscoverFeedGroup } from "../feed";
import { collectSeenLinks } from "../links";

function group(topic: string, relevance: readonly number[]): DiscoverFeedGroup {
  return {
    topic,
    lead: topic,
    ranked: true,
    items: relevance.map((value, index) => ({
      title: `${topic} ${index}`,
      url: `https://${topic}.example/${index}`,
      snippet: "What happened.",
      relevance: value,
    })),
  };
}

describe("fillDiscoverFeed", () => {
  it("puts stronger stories first across topics without letting one topic take over", () => {
    let id = 0;
    const cards = fillDiscoverFeed({
      groups: [group("habits", [0.55, 0.5]), group("films", [0.95, 0.9, 0.9, 0.9])],
      seen: collectSeenLinks([]),
      skipTopics: new Set(),
      limit: 5,
      createId: () => String((id += 1)),
    });

    expect(cards.map((card) => ("title" in card ? card.title : ""))).toEqual([
      "films 0",
      "films 1",
      "films 2",
      "habits 0",
      "films 3",
    ]);
  });
});
