import { composeDiscoverEditionInputSchema } from "@ngriffin_uk/polychat-schemas";
import { describe, expect, it } from "vitest";

import {
  buildDiscoverEdition,
  discoverTopicKey,
  listEditionLinks,
  listEditionSuggestions,
} from "../edition";
import { withoutExpiredDiscoverItems } from "../expiry";
import type { DiscoverFeedGroup } from "../feed";

function readCard(topic: string, url: string) {
  return {
    kind: "read" as const,
    topic,
    title: `About ${topic}`,
    url,
    source: "Example",
    summary: "A summary.",
    reason: "You asked about it.",
  };
}

const draft = composeDiscoverEditionInputSchema.parse({
  greeting: "Good morning",
  interests: [
    { topic: "Formula 1", reason: "Three chats this week." },
    { topic: "Sourdough", reason: "Your notebook." },
  ],
  brief: [
    {
      kind: "on_this_day",
      label: "On this day",
      text: "1946, the first photo of Earth from space.",
    },
  ],
  cards: [
    readCard("Formula 1", "https://www.example.com/f1/"),
    readCard("Sourdough", "https://example.com/rye-starters"),
    readCard("Sourdough", "https://example.com/rye-starters#comments"),
    {
      kind: "topic",
      topic: "formula 1",
      title: "Brazil",
      angle: "Sprint weekend.",
      prompt: "Tell me about Brazil.",
      reason: "Three chats.",
    },
    { kind: "check_in", question: "How did the interview go?", reason: "You mentioned it." },
  ],
});

const sensitiveDraft = composeDiscoverEditionInputSchema.parse({
  greeting: "Good morning",
  interests: [
    { topic: "Sourdough", reason: "Your notebook." },
    { topic: "Debt repayment", reason: "A chat on Tuesday.", sensitive: true },
  ],
  brief: [],
  cards: [
    { ...readCard("Debt repayment", "https://example.com/debt"), sensitive: true },
    {
      kind: "check_in",
      question: "How is the new medication going?",
      reason: "You mentioned it.",
      sensitive: true,
    },
    readCard("Sourdough", "https://example.com/rye"),
  ],
});

function build(
  hiddenTopics: string[],
  recentUrls: string[],
  options: {
    input?: typeof draft;
    followed?: string[];
    curate?: string;
    resurface?: string[];
    feed?: DiscoverFeedGroup[];
    earlier?: ReturnType<typeof buildDiscoverEdition>[];
  } = {},
) {
  let next = 0;

  return buildDiscoverEdition({
    draft: options.input ?? draft,
    followedTopics: new Set((options.followed ?? []).map(discoverTopicKey)),
    curate: options.curate ?? "",
    resurfaceHrefs: new Set(options.resurface ?? []),
    date: "2026-10-24",
    timezone: "Europe/London",
    generatedAt: "2026-10-24T06:00:00.000Z",
    hiddenTopics: new Set(hiddenTopics.map(discoverTopicKey)),
    seenLinks: listEditionLinks([
      {
        version: 1,
        date: "2026-10-23",
        timezone: "Europe/London",
        greeting: "Hello",
        interests: [],
        brief: [],
        cards: recentUrls.map((url, index) => ({
          ...readCard("Old", url),
          id: `old_${index}`,
          sensitive: false,
        })),
        generatedAt: "2026-10-23T06:00:00.000Z",
      },
    ]),
    shownSuggestions: listEditionSuggestions(options.earlier ?? []),
    feed: options.feed ?? [],
    createId: () => `card_${(next += 1)}`,
  });
}

describe("buildDiscoverEdition", () => {
  it("drops every card and interest on a hidden topic, whatever its casing", () => {
    const edition = build(["FORMULA 1"], []);

    expect(edition.interests.map((interest) => interest.topic)).toEqual(["Sourdough"]);
    expect(edition.cards.map((card) => card.kind)).toEqual(["read", "check_in"]);
  });

  it("never infers health, sexuality, religion, politics or money", () => {
    const edition = build([], [], { input: sensitiveDraft });

    expect(edition.interests.map((interest) => interest.topic)).toEqual(["Sourdough"]);
    expect(edition.cards.map((card) => card.kind)).toEqual(["read"]);
  });

  it("keeps a sensitive topic the person follows or asked for", () => {
    const followed = build([], [], { input: sensitiveDraft, followed: ["debt repayment"] });
    const asked = build([], [], { input: sensitiveDraft, curate: "Anything on debt repayment" });

    expect(followed.interests.map((interest) => interest.topic)).toContain("Debt repayment");
    expect(asked.cards.filter((card) => card.kind === "read")).toHaveLength(2);
    expect(asked.cards.some((card) => card.kind === "check_in")).toBe(false);
  });

  it("does not ask the same question again in a later edition", () => {
    const repeated = build([], [], { earlier: [build([], [])] });

    expect(repeated.cards.some((card) => card.kind === "check_in")).toBe(false);
  });
});

describe("withoutExpiredDiscoverItems", () => {
  const event = { kind: "event", when: "Soon", detail: "Details.", reason: "Your calendar." };
  const edition = build([], [], {
    input: composeDiscoverEditionInputSchema.parse({
      greeting: "Good morning",
      interests: [],
      brief: [{ label: "Today", text: "A busy one." }],
      cards: [
        { ...event, title: "Already over", endsOn: "2026-10-23" },
        { ...event, title: "Standup", endsOn: "2026-10-24", endTime: "09:30" },
        { ...event, title: "Launch day", endsOn: "2026-10-24" },
        { ...event, title: "Gig", endsOn: "2026-10-30" },
        { kind: "check_in", question: "How did the interview go?", reason: "You said." },
      ],
    }),
  });
  const shownAt = (instant: string) =>
    withoutExpiredDiscoverItems(edition, new Date(instant)).cards.map((card) =>
      card.kind === "check_in" ? card.question : card.title,
    );

  it("drops each event once it ends in the person's timezone", () => {
    expect(shownAt("2026-10-24T08:29:00.000Z")).toContain("Standup");
    expect(shownAt("2026-10-24T08:31:00.000Z")).not.toContain("Standup");
    expect(shownAt("2026-10-24T22:59:00.000Z")).toContain("Launch day");
    expect(shownAt("2026-10-24T23:01:00.000Z")).not.toContain("Launch day");
  });

  it("keeps only upcoming events when no newer edition replaces it", () => {
    expect(shownAt("2026-10-27T08:00:00.000Z")).toEqual(["Gig"]);
  });
});
