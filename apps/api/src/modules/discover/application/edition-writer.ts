import { renderPrompt } from "@ngriffin_uk/polychat-ai-prompts";
import { getLogger } from "@ngriffin_uk/polychat-ai-telemetry";
import {
  DISCOVER_MAX_CARDS,
  discoverEditionExtrasSchema,
  discoverEditionOpeningSchema,
  discoverEditionStoriesSchema,
  type ComposeDiscoverEditionInput,
} from "@ngriffin_uk/polychat-schemas";
import { markdownBullets, markdownSection } from "@ngriffin_uk/polychat-utility-core";
import { getErrorMessage } from "@ngriffin_uk/polychat-utility-server/errors";
import type z from "zod/v4";

import type { ServiceContext } from "~/infrastructure/context/serviceContext";
import {
  describeDiscoverDay,
  describeDiscoverNews,
  describeDiscoverReader,
  describeDiscoverShown,
} from "~/modules/discover/domain/context";
import {
  chooseDiscoverStoryCards,
  completeDiscoverBrief,
  describeDiscoverAnniversary,
  describeDiscoverDraftCard,
  keepGroundedDiscoverCards,
} from "~/modules/discover/domain/edition-draft";
import { generateSystemObject } from "~/modules/models/application/system-object";
import { retrieveOnThisDay } from "~/modules/tools/application/retrieval/on-this-day";

import { buildDiscoverContextSnapshot } from "./context";
import { keepPositiveDiscoverAngles } from "./tone";

const logger = getLogger({ prefix: "discover/edition-writer" });
const ON_THIS_DAY_COUNT = 20;

type EditionPart = "stories" | "extras" | "opening";

function writePart<T>(
  context: ServiceContext,
  part: EditionPart,
  schema: z.ZodType<T>,
  material: readonly string[],
): Promise<T> {
  return generateSystemObject(context, {
    role: "writing",
    name: `discover_edition_${part}`,
    requiresReasoning: false,
    schema,
    system: renderPrompt(`discover/edition/${part}`),
    material: material.join("\n\n"),
  });
}

async function withoutPart<T>(part: string, work: Promise<T>, fallback: T): Promise<T> {
  try {
    return await work;
  } catch (error) {
    logger.warn("Part of a Discover edition could not be written", {
      part,
      error_message: getErrorMessage(error),
    });

    return fallback;
  }
}

export async function writeDiscoverEdition(
  context: ServiceContext,
  request?: string,
): Promise<ComposeDiscoverEditionInput> {
  const snapshot = await buildDiscoverContextSnapshot(context);
  const reader = [
    ...(request
      ? [markdownSection("They just asked for this change to the edition", [request], "")]
      : []),
    ...describeDiscoverReader(snapshot),
  ];
  const day = describeDiscoverDay(snapshot);
  const shown = describeDiscoverShown(snapshot);
  const [stories, extras, onThisDay] = await Promise.all([
    withoutPart(
      "stories",
      writePart(context, "stories", discoverEditionStoriesSchema, [
        ...reader,
        ...day,
        ...describeDiscoverNews(snapshot),
        ...shown,
      ]),
      { interests: [], reads: [], angles: [] },
    ),
    withoutPart(
      "extras",
      writePart(context, "extras", discoverEditionExtrasSchema, [...reader, ...day, ...shown]),
      { cards: [] },
    ),
    withoutPart("on this day", retrieveOnThisDay(snapshot.date, ON_THIS_DAY_COUNT), []),
  ]);
  const chosen = chooseDiscoverStoryCards(stories, snapshot.research);
  const cards = [
    ...(snapshot.positiveNews ? await keepPositiveDiscoverAngles(context, chosen) : chosen),
    ...keepGroundedDiscoverCards(extras.cards, snapshot),
  ].slice(0, DISCOVER_MAX_CARDS);
  const material = [
    ...reader,
    ...day,
    markdownSection(
      "The cards in this edition",
      markdownBullets(cards.map(describeDiscoverDraftCard)),
      "None: the page shows today's news instead.",
    ),
    markdownSection(
      "On this day",
      markdownBullets(
        onThisDay.flatMap((event) =>
          event.url ? [`${describeDiscoverAnniversary(event)} (${event.url})`] : [],
        ),
      ),
      "Nothing suitable. Leave it out.",
    ),
  ];
  const opening = await writePart(context, "opening", discoverEditionOpeningSchema, material);

  return {
    greeting: opening.greeting,
    brief: completeDiscoverBrief(opening, onThisDay, material.join("\n")),
    interests: stories.interests,
    cards,
  };
}
