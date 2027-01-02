import {
  DISCOVER_CAPABILITY_ID,
  DISCOVER_EDITION_KIND,
  DISCOVER_FEED_PAGE_SIZE,
  discoverEditionContentSchema,
  type DiscoverEdition,
  type DiscoverEditionContent,
  type DiscoverEditionTime,
  type DiscoverResponse,
} from "@ngriffin_uk/polychat-schemas";
import { AssistantError, ErrorType } from "@ngriffin_uk/polychat-utility-server/errors";

import {
  withExecutionRunContext,
  type ServiceContext,
} from "~/infrastructure/context/serviceContext";
import {
  carriedDiscoverMedia,
  discoverEditionGroupId,
  readDiscoverEditionGroupId,
} from "~/modules/discover/domain/edition";
import { withoutExpiredDiscoverItems } from "~/modules/discover/domain/expiry";
import {
  summariseDiscoverFeedPreferences,
  weighDiscoverFeedTopic,
} from "~/modules/discover/domain/feed-weights";
import {
  collectCardSignals,
  summariseDiscoverFeedback,
  type DiscoverFeedbackEntry,
} from "~/modules/discover/domain/feedback";
import { listDiscoverFeedProviders, presentDiscoverFeed } from "~/modules/discover/domain/live";
import { DiscoverSeenRepository } from "~/modules/discover/infrastructure/DiscoverSeenRepository";
import { readOutputContent } from "~/modules/outputs/application/content";
import {
  OutputRepository,
  type OutputRecord,
} from "~/modules/outputs/infrastructure/OutputRepository";

import { listDiscoverAudio } from "./audio-releases";
import { readDiscoverDayProfile } from "./day-profile";
import { publishDiscoverChanged } from "./events";
import { listDiscoverFeedback } from "./feedback";
import { listDiscoverFollows } from "./follows";
import { withCurrentStories } from "./live-feed";
import { readDiscoverLive, discoverLiveId } from "./live-store";
import { readDiscoverNow } from "./now";
import { readDiscoverSettings } from "./settings";
import { latestDiscoverWindDownId } from "./wind-down";

export interface StoredDiscoverEdition {
  id: string;
  revision: number;
  content: DiscoverEditionContent;
}

function readStoredEdition(record: OutputRecord | null): StoredDiscoverEdition | null {
  const content = readOutputContent(record, DISCOVER_EDITION_KIND, discoverEditionContentSchema);

  return record && content && record.project_id === null
    ? { id: record.id, revision: record.revision, content }
    : null;
}

export async function listRecentDiscoverEditions(
  context: ServiceContext,
  userId: number,
  limit: number,
): Promise<StoredDiscoverEdition[]> {
  const records = await context.repositories
    .get(OutputRepository)
    .listPersonalOutputs(userId, DISCOVER_CAPABILITY_ID, { kind: DISCOVER_EDITION_KIND, limit });

  return records.flatMap((record) => {
    const edition = readStoredEdition(record);

    return edition ? [edition] : [];
  });
}

export function withEditionRun(
  context: ServiceContext,
  edition: StoredDiscoverEdition,
): ServiceContext {
  return edition.content.runId && !context.executionRunId
    ? withExecutionRunContext(context, edition.content.runId)
    : context;
}

const EDITION_SAVE_ATTEMPTS = 5;

export async function updateDiscoverEdition(
  context: ServiceContext,
  editionId: string,
  change: (content: DiscoverEditionContent) => DiscoverEditionContent,
): Promise<void> {
  const user = context.requireUser();
  const outputs = context.repositories.get(OutputRepository);

  for (let attempt = 0; attempt < EDITION_SAVE_ATTEMPTS; attempt += 1) {
    const latest = await requireDiscoverEdition(context, user.id, editionId);

    try {
      await outputs.updateOutput(editionId, {
        content: change(latest.content),
        expectedRevision: latest.revision,
        updatedByUserId: user.id,
      });
      await publishDiscoverChanged(context, { id: editionId, revision: latest.revision + 1 });

      return;
    } catch (error) {
      if (!(error instanceof AssistantError) || error.type !== ErrorType.CONFLICT_ERROR) {
        throw error;
      }
    }
  }

  throw new AssistantError("The edition kept changing while saving", ErrorType.CONFLICT_ERROR);
}

export async function requireDiscoverEdition(
  context: ServiceContext,
  userId: number,
  editionId: string,
): Promise<StoredDiscoverEdition> {
  const edition = readStoredEdition(
    await context.repositories.get(OutputRepository).getPersonalOutput(userId, editionId),
  );

  if (!edition) {
    throw new AssistantError("Discover edition not found", ErrorType.NOT_FOUND, 404);
  }

  return edition;
}

const EDITION_HISTORY_LIMIT = 14;

function presentEdition(
  edition: StoredDiscoverEdition | null,
  feedback: readonly DiscoverFeedbackEntry[],
): DiscoverEdition | null {
  return edition
    ? {
        ...edition.content,
        id: edition.id,
        revision: edition.revision,
        feedback: collectCardSignals(feedback, edition.id),
      }
    : null;
}

async function listDiscoverEditionHistory(
  context: ServiceContext,
  userId: number,
): Promise<DiscoverResponse["editions"]> {
  const groups = await context.repositories
    .get(OutputRepository)
    .listPersonalOutputGroups(
      userId,
      DISCOVER_CAPABILITY_ID,
      DISCOVER_EDITION_KIND,
      EDITION_HISTORY_LIMIT,
    );

  return groups.flatMap((group) => {
    const edition = readDiscoverEditionGroupId(group.group_id);

    return edition ? [{ id: group.id, ...edition }] : [];
  });
}

export async function readDiscover(context: ServiceContext): Promise<DiscoverResponse> {
  const user = context.requireUser();
  const [
    settings,
    latest,
    editions,
    follows,
    windDownId,
    feedback,
    dayProfile,
    live,
    exposure,
    briefings,
  ] = await Promise.all([
    readDiscoverSettings(context),
    listRecentDiscoverEditions(context, user.id, 1),
    listDiscoverEditionHistory(context, user.id),
    listDiscoverFollows(context, user.id),
    latestDiscoverWindDownId(context, user.id),
    listDiscoverFeedback(context, user.id),
    readDiscoverDayProfile(context),
    readDiscoverLive(context),
    context.repositories.get(DiscoverSeenRepository).exposure(user.id),
    listDiscoverAudio(context),
  ]);
  const preferences = summariseDiscoverFeedPreferences(feedback, exposure);
  const now = new Date();
  const edition = latest[0]
    ? { ...latest[0], content: withoutExpiredDiscoverItems(latest[0].content, now) }
    : null;

  return {
    settings,
    follows,
    windDownId,
    edition: presentEdition(edition, feedback),
    editions,
    dayProfile,
    now: await readDiscoverNow(context, {
      live,
      profile: dayProfile,
      sources: settings.sources,
      now,
    }),
    feed: presentDiscoverFeed(await withCurrentStories(context, live), {
      allowedProviders: listDiscoverFeedProviders(settings.sources),
      seen: exposure.seen,
      positiveNews: settings.positiveNews,
      limit: DISCOVER_FEED_PAGE_SIZE,
      leadWithShelf: true,
      weighTopic: (topic) => weighDiscoverFeedTopic(topic, preferences),
      now,
      mutedTopics: [...dayProfile.mutedTopics, ...summariseDiscoverFeedback(feedback).hiddenTopics],
      feedback: collectCardSignals(feedback, discoverLiveId(user.id)),
    }),
    briefings,
  };
}

export async function readDiscoverEditionByDate(
  context: ServiceContext,
  date: string,
  time: DiscoverEditionTime,
): Promise<DiscoverEdition> {
  const user = context.requireUser();
  const edition = readStoredEdition(
    await context.repositories
      .get(OutputRepository)
      .getPersonalOutputByGroup(user.id, discoverEditionGroupId(date, time), DISCOVER_EDITION_KIND),
  );
  const presented = presentEdition(
    edition,
    edition ? await listDiscoverFeedback(context, user.id) : [],
  );

  if (!presented) {
    throw new AssistantError("No Discover edition for that day", ErrorType.NOT_FOUND, 404);
  }

  return presented;
}

export async function saveDiscoverEdition(
  context: ServiceContext,
  userId: number,
  content: DiscoverEditionContent,
): Promise<StoredDiscoverEdition> {
  const outputs = context.repositories.get(OutputRepository);
  const checked = discoverEditionContentSchema.safeParse(content);

  if (!checked.success) {
    const issue = checked.error.issues[0];

    throw new AssistantError(
      `Discover edition is not valid at ${issue?.path.join(".") || "root"}: ${issue?.message ?? "unknown"}`,
      ErrorType.INTERNAL_ERROR,
    );
  }

  const groupId = discoverEditionGroupId(content.date, content.edition);
  const existing = await outputs.getPersonalOutputByGroup(userId, groupId, DISCOVER_EDITION_KIND);
  const morning =
    content.edition === "evening"
      ? readStoredEdition(
          await outputs.getPersonalOutputByGroup(
            userId,
            discoverEditionGroupId(content.date),
            DISCOVER_EDITION_KIND,
          ),
        )?.content
      : undefined;
  const carried = {
    ...content,
    ...carriedDiscoverMedia(readStoredEdition(existing)?.content, morning),
  };
  const title = `Discover, ${content.date}`;
  const record = existing
    ? await outputs.updateOutput(existing.id, {
        title,
        status: "ready",
        content: carried,
        expectedRevision: existing.revision,
        updatedByUserId: userId,
      })
    : await outputs.createOutput({
        createdByUserId: userId,
        capabilityId: DISCOVER_CAPABILITY_ID,
        groupId,
        kind: DISCOVER_EDITION_KIND,
        title,
        status: "ready",
        sensitivity: "personal",
        content: carried,
      });
  const stored = readStoredEdition(record);

  if (!stored) {
    throw new AssistantError("Discover edition could not be saved", ErrorType.INTERNAL_ERROR);
  }

  await publishDiscoverChanged(context, { id: stored.id, revision: stored.revision });

  return stored;
}
