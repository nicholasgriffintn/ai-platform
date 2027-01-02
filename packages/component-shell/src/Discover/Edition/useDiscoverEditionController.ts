import { useChatStore } from "@ngriffin_uk/polychat-library-client";
import {
  useDiscover,
  useDiscoverFeedback,
  useDiscoverFollows,
  useHouseDiscoverEdition,
  useRefreshDiscover,
  useRequestDiscoverListen,
  useRequestDiscoverWeek,
  useRequestDiscoverEpisode,
  useStartDiscoverStory,
  useUpdateDiscoverSettings,
  useDiscoverFeedPages,
} from "@ngriffin_uk/polychat-library-react";
import type {
  DiscoverCard,
  DiscoverFeedbackSignal,
  UpdateDiscoverSettings,
} from "@ngriffin_uk/polychat-schemas";
import { normaliseComparableText, readLocalTimeZone } from "@ngriffin_uk/polychat-utility-core";
import { startTransition, useMemo, useState } from "react";
import { useSearchParams } from "react-router";

import { cardTopic, hasDiscoverTopic } from "./discover-card-drafts.js";
import type { DiscoverStoryCard } from "./DiscoverStoryTile.js";
import {
  discoverItemKey,
  discoverMediaShelf,
  groupDiscoverCards,
  orderDiscoverItems,
  stepDiscoverItem,
  type DiscoverGraphItem,
  type DiscoverItem,
} from "./item/discover-items.js";
import type { DiscoverCardFeedback } from "./item/DiscoverCardActions.js";
import { useDiscoverLinkedItem } from "./item/useDiscoverLinkedItem.js";
import { discoverFeedEdition, discoverMediaEdition } from "./live/discover-feed-edition.js";
import type { DiscoverMedia } from "./media/media-status.js";

export type DiscoverEditionViewState = "feed" | "card" | "media";

const PLAY_PARAM = "play";
const LINKABLE_MEDIA = [
  "episode",
  "perch",
  "week",
  "wind_down",
] as const satisfies readonly DiscoverMedia[];

function readPlayParam(value: string | null): DiscoverMedia | null {
  return LINKABLE_MEDIA.find((media) => media === value) ?? null;
}

function cardPrompt(card: DiscoverCard): string | null {
  switch (card.kind) {
    case "topic":
    case "action":
      return card.prompt;
    case "check_in":
      return card.question;
    default:
      return null;
  }
}

export function useDiscoverEditionController() {
  const isAuthenticated = useChatStore((state) => state.isAuthenticated);
  const isAuthenticationLoading = useChatStore((state) => state.isAuthenticationLoading);
  const isPro = useChatStore((state) => state.isPro);
  const setChatInput = useChatStore((state) => state.setChatInput);
  const [searchParams, setSearchParams] = useSearchParams();
  const linkedMedia = readPlayParam(searchParams.get(PLAY_PARAM));
  const [requestedAt, setRequestedAt] = useState<number | null>(null);
  const [episodeRequestedAt, setEpisodeRequestedAt] = useState<number | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const linkedItem = useDiscoverLinkedItem();
  const [graphItem, setGraphItem] = useState<DiscoverGraphItem | null>(linkedItem.linked);
  const [graphCardId, setGraphCardId] = useState<string | null>(null);
  const [view, setView] = useState<DiscoverEditionViewState>(linkedMedia ? "media" : "feed");
  const [chosenMedia, setChosenMedia] = useState<DiscoverMedia | null>(linkedMedia);
  const [mediaPlaying, setMediaPlaying] = useState(false);
  const [selectedBriefingId, setSelectedBriefingId] = useState<string | null>(null);
  const discover = useDiscover(isAuthenticated, requestedAt, episodeRequestedAt);
  const ownEdition = discover.data?.edition ?? null;
  const liveFeed = useDiscoverFeedPages(discover.data?.feed, discover.data?.dayProfile?.revision);
  const feedEdition = useMemo(
    () => discoverFeedEdition(discover.data, liveFeed.items),
    [discover.data, liveFeed.items],
  );
  const mediaEdition = useMemo(
    () => discoverMediaEdition(discover.data, liveFeed.items, selectedBriefingId),
    [discover.data, liveFeed.items, selectedBriefingId],
  );
  const settings = discover.data?.settings ?? null;
  const isAwaitingEdition = discover.isAwaitingEdition;
  const needsHouseEdition =
    !isAuthenticationLoading &&
    (!isAuthenticated || (discover.isFetched && !ownEdition && !feedEdition && !isAwaitingEdition));
  const house = useHouseDiscoverEdition(needsHouseEdition);
  const edition = feedEdition ?? ownEdition ?? (needsHouseEdition ? (house.data ?? null) : null);
  const isHouseEdition = !ownEdition && !feedEdition && edition !== null;
  const requestEpisode = useRequestDiscoverEpisode();
  const requestListen = useRequestDiscoverListen();
  const requestWeek = useRequestDiscoverWeek();
  const startStory = useStartDiscoverStory();
  const [storyCardId, setStoryCardId] = useState<string | null>(null);
  const [storyWindDownId, setStoryWindDownId] = useState<string | null>(null);
  const updateSettings = useUpdateDiscoverSettings();
  const refresh = useRefreshDiscover();
  const feedback = useDiscoverFeedback();
  const follows = useDiscoverFollows();
  const followed = discover.data?.follows ?? [];
  const followFor = (card: DiscoverCard) =>
    hasDiscoverTopic(card)
      ? followed.find(
          (follow) =>
            normaliseComparableText(follow.topic) === normaliseComparableText(cardTopic(card)),
        )
      : undefined;
  const selectedCard =
    view === "card" ? (edition?.cards.find((card) => card.id === selectedId) ?? null) : null;
  const media: DiscoverMedia =
    chosenMedia ?? (settings && settings.episode !== "off" ? "episode" : "perch");
  const mediaShelf = useMemo(
    () => (mediaEdition && settings ? discoverMediaShelf(mediaEdition, settings) : []),
    [mediaEdition, settings],
  );
  const items = useMemo(
    () => (edition ? orderDiscoverItems(mediaShelf, groupDiscoverCards(edition.cards)) : []),
    [mediaShelf, edition],
  );
  const mediaOpen = view === "media" && isAuthenticated;
  const panelItem = useMemo<DiscoverItem | null>(
    () =>
      graphItem ??
      (selectedCard && edition
        ? { type: "card", card: selectedCard }
        : mediaOpen
          ? { type: "media", media }
          : null),
    [graphItem, media, mediaOpen, edition, selectedCard],
  );
  const panelIndex = panelItem
    ? items.findIndex((item) => discoverItemKey(item) === discoverItemKey(panelItem))
    : -1;
  const hiddenTopics = new Set(
    (edition?.cards ?? []).flatMap((card) =>
      hasDiscoverTopic(card) && edition?.feedback[card.id]?.includes("hide")
        ? [normaliseComparableText(cardTopic(card))]
        : [],
    ),
  );

  const setPlayParam = (next: DiscoverMedia | null) => {
    const params = new URLSearchParams(searchParams);

    if (next && LINKABLE_MEDIA.some((linkable) => linkable === next)) {
      params.set(PLAY_PARAM, next);
    } else {
      params.delete(PLAY_PARAM);
    }

    if (params.toString() !== searchParams.toString()) {
      setSearchParams(params, { replace: true });
    }
  };

  const writeEditionNow = async () => {
    const result = await refresh.mutateAsync();

    if (result.status === "queued") {
      setRequestedAt(Date.now());
    }

    return result;
  };

  const openMedia = (next: DiscoverMedia, briefingId?: string) => {
    if (next === "perch" && !mediaPlaying) {
      setSelectedBriefingId(briefingId ?? null);
    }

    setChosenMedia(next);
    setSelectedId(null);
    setGraphItem(null);
    setView("media");
    setPlayParam(next);
  };

  const openGraphItem = (item: DiscoverGraphItem, cardId: string | null = null) => {
    setGraphItem(item);
    setGraphCardId(cardId);
    setSelectedId(null);
    setView("feed");
    setPlayParam(null);
  };

  const closePanel = () => {
    setSelectedId(null);
    setGraphItem(null);
    setGraphCardId(null);
    setView("feed");
    setPlayParam(null);
    linkedItem.leave();
  };

  const sendFeedback = (card: DiscoverCard, signal: DiscoverFeedbackSignal) => {
    const collectionId =
      liveFeed.items.find((item) => item.card.id === card.id)?.editionId ?? ownEdition?.id;

    if (!collectionId) {
      return;
    }

    feedback.mutate({ editionId: collectionId, cardId: card.id, signal });
  };

  const toggleFollow = (card: DiscoverCard) => {
    const current = followFor(card);

    if (current) {
      follows.unfollow.mutate(current.notebookId);
    } else if (hasDiscoverTopic(card)) {
      follows.follow.mutate(cardTopic(card));
    }
  };

  const markOpened = (card: DiscoverCard) => {
    if (!edition?.feedback[card.id]?.includes("opened")) {
      sendFeedback(card, "opened");
    }
  };

  const openCard = (card: DiscoverCard | null) => {
    if (card && isHouseEdition) {
      const prompt = cardPrompt(card);

      if (prompt) {
        setChatInput(prompt);
      }

      closePanel();

      return;
    }

    setSelectedId(card?.id ?? null);
    setGraphItem(null);
    setView(card ? "card" : "feed");
    setPlayParam(null);

    if (card) {
      markOpened(card);
    }
  };

  const select = (card: DiscoverCard | null) => {
    if (card?.kind === "read" && card.storyId && !isHouseEdition) {
      openGraphItem({ type: "story", storyId: card.storyId }, card.id);
      startTransition(() => markOpened(card));

      return;
    }

    openCard(card);
  };

  const playStory = (cardId: string) => {
    const collectionId =
      liveFeed.items.find((item) => item.card.id === cardId)?.editionId ?? ownEdition?.id;

    if (!collectionId) {
      return;
    }

    setStoryCardId(cardId);
    startStory.mutate(
      { editionId: collectionId, cardId },
      {
        onSuccess: (windDown) => {
          setStoryWindDownId(windDown.id);
          openMedia("story");
        },
      },
    );
  };

  return {
    isAuthenticated,
    isAuthenticationLoading,
    isPro,
    discover,
    house,
    edition,
    ownEdition,
    mediaEdition,
    openBriefing: (id: string) => openMedia("perch", id),
    panelEdition:
      selectedCard && liveFeed.items.some((item) => item.card.id === selectedCard.id)
        ? feedEdition
        : ownEdition,
    liveFeed,
    isHouseEdition,
    settings,
    selectedCard,
    selectedCardId: selectedCard?.id ?? (graphItem ? graphCardId : null),
    openStory: (storyId: string) => openGraphItem({ type: "story", storyId }),
    openEntity: (entityId: string) => openGraphItem({ type: "entity", entityId }),
    openAngles: () => openGraphItem({ type: "angles" }),
    view,
    media,
    mediaPlaying,
    setMediaPlaying,
    openMedia,
    startingStoryId: startStory.isPending ? storyCardId : null,
    failedStoryId: startStory.isError ? storyCardId : null,
    openStoryId: view === "media" && media === "story" ? storyCardId : null,
    storyWindDownId,
    isStartingStory: startStory.isPending,
    startStory: (card: DiscoverStoryCard) => {
      markOpened(card);
      playStory(card.id);
    },
    retryStory: () => {
      if (storyCardId) {
        playStory(storyCardId);
      }
    },
    showMedia: () => {
      setGraphItem(null);
      setView("media");
      setPlayParam(media);
    },
    windDownId: discover.data?.windDownId ?? null,
    isRecordingWeek: requestWeek.isPending,
    recordWeekError: requestWeek.error,
    recordWeek: () => {
      if (ownEdition) {
        requestWeek.mutate(ownEdition.id);
      }
    },
    isRecordingListen: requestListen.isPending,
    recordListenError: requestListen.error,
    recordListen: () => {
      if (ownEdition) {
        requestListen.mutate(ownEdition.id);
      }
    },
    isAwaitingEpisode:
      episodeRequestedAt !== null && !ownEdition?.episodeId && !ownEdition?.episodeFailed,
    isRequestingEpisode: requestEpisode.isPending,
    requestEpisodeError: requestEpisode.error,
    requestEpisode: () => {
      if (!ownEdition) {
        return;
      }

      requestEpisode.mutate(ownEdition.id, {
        onSuccess: () => setEpisodeRequestedAt(Date.now()),
      });
    },
    closePanel,
    isAwaitingEdition,
    isSavingSettings: updateSettings.isPending,
    isRefreshing: refresh.isPending,
    isSendingFeedback: feedback.isPending,
    follows: followed,
    followFor,
    feedbackFor: (card: DiscoverCard): DiscoverCardFeedback => ({
      signals: edition?.feedback[card.id] ?? [],
      isSending: feedback.isPending,
      follow: followFor(card),
      isChangingFollow: follows.follow.isPending || follows.unfollow.isPending,
      onFeedback: sendFeedback,
      onToggleFollow: toggleFollow,
    }),
    isChangingFollow: follows.follow.isPending || follows.unfollow.isPending,
    toggleFollow,
    unfollow: (notebookId: string) => follows.unfollow.mutate(notebookId),
    refreshStatus: refresh.data?.status ?? null,
    isTopicHidden: (card: DiscoverCard) =>
      hasDiscoverTopic(card) && hiddenTopics.has(normaliseComparableText(cardTopic(card))),
    select,
    mediaShelf,
    panelItem,
    panelPosition: panelIndex >= 0 ? `${panelIndex + 1} of ${items.length}` : null,
    step: (direction: 1 | -1) => {
      const next = stepDiscoverItem(items, panelItem, direction);

      if (next?.type === "card") {
        openCard(next.card);
      } else if (next) {
        openMedia(next.media);
      }
    },
    sendFeedback,
    writeEditionNow,
    turnOn: async () => {
      await updateSettings.mutateAsync({ enabled: true, timezone: readLocalTimeZone() });
      await writeEditionNow();
    },
    toggle: (enabled: boolean) =>
      updateSettings.mutate(
        enabled ? { enabled: true, timezone: readLocalTimeZone() } : { enabled: false },
      ),
    useSource: (providerId: string, used: boolean) =>
      settings &&
      updateSettings.mutate({ enabled: settings.enabled, source: { providerId, used } }),
    saveCurate: (curate: string) =>
      settings && updateSettings.mutate({ enabled: settings.enabled, curate }),
    saveFeeds: (feeds: string[]) =>
      settings && updateSettings.mutate({ enabled: settings.enabled, feeds }),
    saveNewsCategories: (newsCategories: string[]) =>
      settings && updateSettings.mutate({ enabled: settings.enabled, newsCategories }),
    savePreferences: (
      preferences: Pick<
        UpdateDiscoverSettings,
        "positiveNews" | "listen" | "evening" | "episode" | "style" | "notify"
      >,
    ) => settings && updateSettings.mutate({ enabled: settings.enabled, ...preferences }),
  };
}

export type DiscoverEditionController = ReturnType<typeof useDiscoverEditionController>;
