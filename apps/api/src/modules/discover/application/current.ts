import {
  DISCOVER_JOB_TASK_TYPE,
  type DiscoverRefreshResponse,
} from "@ngriffin_uk/polychat-schemas";

import {
  withConnectorRunContext,
  type ServiceContext,
} from "~/infrastructure/context/serviceContext";
import { mergeDiscoverLiveItems } from "~/modules/discover/domain/live";
import { selectDiscoverNewsCategories } from "~/modules/discover/domain/news-categories";
import { listStoryIntakeArticles } from "~/modules/discover/domain/story-intake";
import { DiscoverSeenRepository } from "~/modules/discover/infrastructure/DiscoverSeenRepository";
import { requirePolyContext } from "~/modules/poly/application/poly-context";
import { isPolyContextPaused } from "~/modules/poly/domain/pause";
import { TaskService } from "~/modules/queue/application/TaskService";
import { TaskRepository } from "~/modules/queue/infrastructure/TaskRepository";
import { queueStoryIntake } from "~/modules/stories/application/intake";

import { readDiscoverDayProfile } from "./day-profile";
import { currentDiscoverDeviceLocation, gatherDiscoverLineStatus } from "./line-status";
import { collectDiscoverLiveCandidates } from "./live-candidates";
import { gatherDiscoverObservations } from "./live-observations";
import { readDiscoverLive, updateDiscoverLive } from "./live-store";
import { readDiscoverNews } from "./news";
import { scheduleDiscoverNotifications } from "./notifications";
import { ensureDiscoverLiveSchedule } from "./schedule-upgrade";
import { readDiscoverRoutine } from "./settings";
import { markDiscoverLiveTones } from "./tone";

export async function queueDiscoverCurrent(
  context: ServiceContext,
  now = new Date(),
): Promise<DiscoverRefreshResponse> {
  const user = context.requireUser();
  const [settings, profile, poly] = await Promise.all([
    readDiscoverRoutine(context),
    readDiscoverDayProfile(context),
    requirePolyContext(context),
  ]);

  if (!settings.enabled || !settings.installationId) {
    return { status: "not_enabled", taskId: null };
  }

  if (isPolyContextPaused(poly, now.getTime())) {
    return { status: "paused", taskId: null };
  }

  const bucket = Math.floor(now.getTime() / 60_000);

  await ensureDiscoverLiveSchedule(context, settings);
  const taskId = await new TaskService(context.env, new TaskRepository(context.env)).enqueueTask({
    id: `discover_current_${user.id}_${profile.revision}_${bucket}`,
    task_type: DISCOVER_JOB_TASK_TYPE,
    user_id: user.id,
    task_data: {
      job: "current",
      installationId: settings.installationId,
      scheduledAt: now.toISOString(),
    },
    priority: 6,
  });

  return { status: "queued", taskId };
}

export async function refreshDiscoverCurrent(
  context: ServiceContext,
  input: { installationId: string; scheduledAt?: string; assertOwned?: () => Promise<void> },
  now = new Date(),
): Promise<{ added: number; changed: boolean }> {
  const [settings, profile, previous, poly] = await Promise.all([
    readDiscoverRoutine(context),
    readDiscoverDayProfile(context),
    readDiscoverLive(context),
    requirePolyContext(context),
  ]);

  if (!settings.enabled || settings.installationId !== input.installationId) {
    return { added: 0, changed: false };
  }

  if (isPolyContextPaused(poly, now.getTime())) {
    return { added: 0, changed: false };
  }

  if (input.scheduledAt) {
    const age = now.getTime() - Date.parse(input.scheduledAt);

    if (!Number.isFinite(age) || age < 0 || age > 2 * 60 * 60 * 1000) {
      return { added: 0, changed: false };
    }
  }

  if (
    previous.profileRevision === profile.revision &&
    previous.checkedAt &&
    now.getTime() - Date.parse(previous.checkedAt) < 5 * 60 * 1000
  ) {
    const current = settings.positiveNews
      ? await markDiscoverLiveTones(context, previous)
      : previous;

    await scheduleDiscoverNotifications(context, previous, current, now);

    return { added: 0, changed: false };
  }

  const previousObservations =
    previous.profileRevision === profile.revision ? previous.observations : [];
  const location = currentDiscoverDeviceLocation(previous, now);
  const [gathered, lineStatus, news] = await Promise.all([
    gatherDiscoverObservations(
      withConnectorRunContext(context),
      profile,
      settings,
      previousObservations,
      now,
      location,
    ),
    gatherDiscoverLineStatus(withConnectorRunContext(context), {
      profile,
      settings,
      live: previous,
      previous: previousObservations,
      now,
    }),
    readDiscoverNews(selectDiscoverNewsCategories(settings.newsCategoryIds), context.env.CACHE),
  ]);
  const observations = [...lineStatus.observations, ...gathered].slice(0, 16);
  const { candidates, storyKeys } = await collectDiscoverLiveCandidates(
    context,
    profile,
    settings,
    news,
    now,
  );
  const intake = listStoryIntakeArticles(news);

  if (intake.length > 0) {
    await queueStoryIntake(context.env, intake);
  }

  const dismissed = await context.repositories.get(DiscoverSeenRepository).dismissed(
    context.requireUser().id,
    candidates.map((candidate) => candidate.id),
  );
  const [latestProfile, latestSettings, latestPoly] = await Promise.all([
    readDiscoverDayProfile(context),
    readDiscoverRoutine(context),
    requirePolyContext(context),
  ]);

  if (latestProfile.revision !== profile.revision) {
    return { added: 0, changed: false };
  }

  if (!latestSettings.enabled || latestSettings.installationId !== input.installationId) {
    return { added: 0, changed: false };
  }

  if (isPolyContextPaused(latestPoly, Date.now())) {
    return { added: 0, changed: false };
  }

  await input.assertOwned?.();
  const merged = await updateDiscoverLive(context, (content) => {
    const live = mergeDiscoverLiveItems(
      content,
      candidates.filter((candidate) => !dismissed.has(candidate.id)),
      now,
      storyKeys,
    );
    const changed =
      JSON.stringify(
        content.observations.map((observation) => [observation.id, observation.fingerprint]),
      ) !==
      JSON.stringify(observations.map((observation) => [observation.id, observation.fingerprint]));

    return {
      ...content,
      ...live,
      observations,
      deviceLocation: currentDiscoverDeviceLocation(content, now),
      lines: lineStatus.lines,
      nearbyLines: lineStatus.nearbyLines,
      profileRevision: profile.revision,
      checkedAt: now.toISOString(),
      updatedAt: changed ? now.toISOString() : live.updatedAt,
    };
  });
  const saved = latestSettings.positiveNews ? await markDiscoverLiveTones(context, merged) : merged;
  const added = saved.sequence - previous.sequence;

  await scheduleDiscoverNotifications(context, previous, saved, now, news);

  context.getLogger({ prefix: "discover/current" }).info("Updated current Discover", {
    added,
    observations: observations.length,
    changed: saved.updatedAt !== previous.updatedAt,
  });

  return { added, changed: saved.updatedAt !== previous.updatedAt };
}

export async function refreshDiscoverNow(
  context: ServiceContext,
  now = new Date(),
): Promise<DiscoverRefreshResponse> {
  const settings = await readDiscoverRoutine(context);

  if (settings.enabled && settings.installationId) {
    try {
      await refreshDiscoverCurrent(context, { installationId: settings.installationId }, now);

      return { status: "queued", taskId: null };
    } catch (error) {
      context
        .getLogger({ prefix: "discover/current" })
        .warn("Inline refresh failed; queueing instead", { error });
    }
  }

  return queueDiscoverCurrent(context, now);
}
