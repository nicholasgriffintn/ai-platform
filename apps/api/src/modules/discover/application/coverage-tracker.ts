import type { CoverageTracker } from "@ngriffin_uk/polychat-schemas";

import type { ServiceContext } from "~/infrastructure/context/serviceContext";
import { readCoverageTracker } from "~/modules/stories/application/coverage";

import { readDiscoverRoutine } from "./settings";
import { listPositiveIds } from "./tone";

export async function readDiscoverCoverageTracker(
  context: ServiceContext,
  input: { weeks: number },
): Promise<CoverageTracker> {
  const { positiveNews } = await readDiscoverRoutine(context);

  return readCoverageTracker(context.env, {
    ...input,
    ...(positiveNews ? { chooseStories: (stories) => listPositiveIds(context, stories) } : {}),
  });
}
