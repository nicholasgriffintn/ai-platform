import { Button, cn, LoadingSpinner } from "@ngriffin_uk/polychat-component-ui";
import { getErrorMessage } from "@ngriffin_uk/polychat-utility-core";
import { useElementHeightVariable } from "@ngriffin_uk/polychat-utility-react";
import { Settings2 } from "lucide-react";
import { useLayoutEffect, useRef, useState, type ReactNode, type UIEvent } from "react";

import { PageShell } from "../../Shell/PageShell.js";
import { DiscoverAnglesSection } from "../Tracker/DiscoverAnglesSection.js";
import { DiscoverDayDialog } from "./day/DiscoverDayDialog.js";
import { DiscoverBrief } from "./DiscoverBrief.js";
import { DiscoverFeed } from "./DiscoverFeed.js";
import { DiscoverMasthead } from "./DiscoverMasthead.js";
import { DiscoverMediaShelf } from "./DiscoverMediaShelf.js";
import { DiscoverSettingsDialog } from "./DiscoverSettingsDialog.js";
import { DiscoverNoEdition, DiscoverPreparing, DiscoverTurnOn } from "./DiscoverStates.js";
import { DiscoverWelcome } from "./DiscoverWelcome.js";
import { slideInPanel } from "./item/discover-motion.js";
import { DISCOVER_PANEL_WIDTH, DiscoverItemPanel } from "./item/DiscoverItemPanel.js";
import { useDiscoverPanelMotion } from "./item/useDiscoverPanelMotion.js";
import { discoverCurrentBrief } from "./live/discover-feed-edition.js";
import { DiscoverLiveContent } from "./live/DiscoverLiveContent.js";
import { DiscoverSourceNotice } from "./live/DiscoverSourceNotice.js";
import {
  useDiscoverEditionController,
  type DiscoverEditionController,
} from "./useDiscoverEditionController.js";
import { useDiscoverGreeting } from "./useDiscoverGreeting.js";

const REFRESH_MESSAGES = {
  blocked: "Discover can't run right now. Check your Scheduled page.",
  paused: "Discover is paused. Turn it back on in settings.",
  not_enabled: "Turn Discover on first.",
  no_model:
    "Your plan has no writing model. Upgrade, or add a provider key and choose a writing model.",
} as const;

const CHAT_PANEL_CLASS = `absolute inset-0 z-20 flex min-h-0 flex-col bg-background lg:static lg:inset-auto lg:z-auto lg:shrink-0 lg:border-l lg:border-border ${DISCOVER_PANEL_WIDTH}`;

const FLOATING_COMPOSER_CLASS =
  "pointer-events-none absolute inset-x-0 bottom-0 z-20 flex flex-col pt-24 pb-2 transition-[opacity,translate] duration-200 ease-[cubic-bezier(.2,.8,.2,1)] [background:linear-gradient(to_top,var(--background)_calc(100%-6rem),transparent)] sm:pb-4 @4xl/discover-pane:px-12 motion-reduce:transition-none";

const COMPOSER_CLEARANCE = "7.5rem";
const COMPOSER_HEIGHT_VARIABLE = "--discover-composer-height";

const SCROLLED_THRESHOLD = 24;

export interface DiscoverChatSlot {
  isOpen: boolean;
  header: ReactNode;
  thread: ReactNode;
}

function DiscoverEditionBody({ controller }: { controller: DiscoverEditionController }) {
  const { edition, ownEdition, settings, isAuthenticated } = controller;
  const refreshMessage =
    controller.refreshStatus && controller.refreshStatus !== "queued"
      ? REFRESH_MESSAGES[controller.refreshStatus]
      : null;
  const pausedForBudget = settings?.pausedReason === "budget";
  const showTurnOn =
    isAuthenticated && settings !== null && !settings.enabled && !pausedForBudget && !ownEdition;
  const showNoEdition =
    isAuthenticated && settings?.enabled === true && !ownEdition && !controller.isAwaitingEdition;
  const dayProfile = controller.discover.data?.dayProfile;
  const live =
    isAuthenticated &&
    settings?.enabled &&
    controller.discover.data?.now &&
    dayProfile &&
    edition &&
    !controller.isHouseEdition;
  const feed = live ? (
    <DiscoverLiveContent controller={controller} />
  ) : edition ? (
    <DiscoverFeed
      edition={edition}
      selectedId={controller.selectedCardId}
      isTopicHidden={controller.isTopicHidden}
      isFollowing={(card) => Boolean(controller.followFor(card))}
      onSelect={controller.select}
      startingStoryId={controller.startingStoryId}
      failedStoryId={controller.failedStoryId}
      openStoryId={controller.openStoryId}
      onStartStory={controller.startStory}
      angles={
        <DiscoverAnglesSection
          enabled={controller.isAuthenticated && !controller.isHouseEdition}
          onOpenStory={controller.openStory}
          onOpenEntity={controller.openEntity}
          onOpenAngles={controller.openAngles}
        />
      }
      mediaCount={ownEdition && settings ? controller.mediaShelf.length : 0}
      media={
        ownEdition && settings ? (
          <DiscoverMediaShelf
            edition={ownEdition}
            media={controller.mediaShelf}
            awaitingEpisode={controller.isAwaitingEpisode}
            windDownId={controller.windDownId}
            active={controller.panelItem?.type === "media" ? controller.media : null}
            onOpen={controller.openMedia}
          />
        ) : null
      }
    />
  ) : controller.house.isLoading ? (
    <div className="flex justify-center py-10">
      <LoadingSpinner />
    </div>
  ) : null;

  return (
    <>
      {refreshMessage && <p className="text-sm text-muted-foreground">{refreshMessage}</p>}
      {pausedForBudget && (
        <p className="text-sm text-muted-foreground">
          Discover is paused because it reached its monthly budget. Manage your budget in Discover
          settings.
        </p>
      )}
      {showTurnOn && (
        <DiscoverTurnOn
          isWorking={controller.isSavingSettings || controller.isRefreshing}
          onTurnOn={() => void controller.turnOn()}
        />
      )}
      {showNoEdition && !live && (
        <DiscoverNoEdition
          morning={dayProfile?.moments.morning ?? "07:00"}
          isRefreshing={controller.isRefreshing}
          onWriteNow={() => void controller.writeEditionNow()}
        />
      )}
      {controller.isAwaitingEdition && !live ? <DiscoverPreparing /> : feed}
    </>
  );
}

export function DiscoverEditionView({ chat }: { chat?: DiscoverChatSlot }) {
  const controller = useDiscoverEditionController();
  const [showSettings, setShowSettings] = useState(false);
  const [showDay, setShowDay] = useState(false);
  const { greeting: dayGreeting, today } = useDiscoverGreeting(
    controller.discover.data?.dayProfile?.timezone,
  );
  const { sourceRef: composerRef, targetRef: feedContentRef } = useElementHeightVariable<
    HTMLDivElement,
    HTMLDivElement
  >(COMPOSER_HEIGHT_VARIABLE);
  const [scrolled, setScrolled] = useState(false);
  const { feedRef, panelRef, capture, playEntrance, open, shown, occupied } =
    useDiscoverPanelMotion(controller.panelItem);
  const chatPanelRef = useRef<HTMLDivElement>(null);
  const chatPanelOpen = Boolean(chat?.isOpen) && controller.panelItem === null;

  useLayoutEffect(() => {
    if (chatPanelOpen) {
      slideInPanel(chatPanelRef.current);
    }
  }, [chatPanelOpen]);

  const { discover, edition, ownEdition, settings, isAuthenticated } = controller;
  const greeting =
    controller.isHouseEdition && !isAuthenticated && edition
      ? { opener: edition.greeting, name: null }
      : dayGreeting;
  const isLoading =
    controller.isAuthenticationLoading || (isAuthenticated && (discover.isLoading || !settings));

  if (isLoading) {
    return (
      <>
        <PageShell.Header title="Discover" bordered />
        <div className="flex h-full items-center justify-center">
          {discover.error ? (
            <p className="text-sm text-failure">
              {getErrorMessage(discover.error, "Discover could not be loaded")}
            </p>
          ) : (
            <LoadingSpinner />
          )}
        </div>
      </>
    );
  }

  const detailOpen = controller.panelItem !== null;
  const chatOpen = chatPanelOpen;
  const showChat = chat !== undefined && !(chat.isOpen && detailOpen);
  const floatingComposer = showChat && !chatOpen;
  const panelOpen = detailOpen || chatOpen;

  const headerActions =
    isAuthenticated && settings ? (
      <Button
        variant="outline"
        size="sm"
        collapseLabel
        icon={<Settings2 size={14} aria-hidden />}
        aria-label="Discover settings"
        title="Discover settings"
        onClick={() => setShowSettings(true)}
      >
        {discover.data?.dayProfile?.onboarded ? "Settings" : "Set up Discover"}
      </Button>
    ) : undefined;

  return (
    <>
      <PageShell.Header title="Discover" actionContent={headerActions} bordered />
      {showDay && discover.data?.dayProfile ? (
        <DiscoverDayDialog
          profile={discover.data.dayProfile}
          audioEnabled={settings?.listen ?? false}
          onClose={() => setShowDay(false)}
        />
      ) : null}
      {isAuthenticated && settings && (
        <DiscoverSettingsDialog
          open={showSettings}
          onOpenChange={setShowSettings}
          settings={settings}
          isSaving={controller.isSavingSettings}
          canWriteAgain={Boolean(ownEdition)}
          isWriting={controller.isRefreshing || controller.isAwaitingEdition}
          onWriteAgain={() => void controller.writeEditionNow()}
          follows={controller.follows}
          onUnfollow={controller.unfollow}
          onToggle={controller.toggle}
          onUseSource={controller.useSource}
          onSaveCurate={controller.saveCurate}
          onSaveFeeds={controller.saveFeeds}
          onSaveNewsCategories={controller.saveNewsCategories}
          onSavePreferences={controller.savePreferences}
          dayProfile={discover.data?.dayProfile}
          onEditDay={() => {
            setShowSettings(false);
            setShowDay(true);
          }}
        />
      )}
      <div className="relative flex h-full min-h-0 overflow-hidden">
        <div className="@container/discover-pane relative flex min-h-0 min-w-0 flex-1">
          <div
            ref={feedRef}
            data-header-scroll-source
            className={cn(
              "min-h-0 min-w-0 flex-1 overflow-x-hidden overflow-y-auto",
              panelOpen && "hidden lg:block",
            )}
            onClickCapture={(event) => capture(event.target)}
            onScroll={(event: UIEvent<HTMLDivElement>) =>
              setScrolled(event.currentTarget.scrollTop > SCROLLED_THRESHOLD)
            }
          >
            <div
              ref={feedContentRef}
              className={cn(
                "@container/discover flex flex-col gap-10 px-4 pt-6 pb-12 @4xl/discover-pane:px-16 @4xl/discover-pane:pt-8",
                chatOpen ? "w-full" : "w-[100cqw]",
              )}
              style={
                floatingComposer
                  ? {
                      paddingBottom: `calc(var(${COMPOSER_HEIGHT_VARIABLE}, 0px) + ${COMPOSER_CLEARANCE})`,
                    }
                  : undefined
              }
            >
              <DiscoverMasthead
                today={today}
                greeting={greeting}
                intro={
                  controller.isHouseEdition && !controller.isPro ? (
                    <DiscoverWelcome isAuthenticated={isAuthenticated} />
                  ) : settings?.enabled ? (
                    <DiscoverSourceNotice sources={settings.sources} />
                  ) : null
                }
              >
                {edition ? (
                  <DiscoverBrief lines={discoverCurrentBrief(discover.data, edition.brief)} />
                ) : null}
              </DiscoverMasthead>
              <DiscoverEditionBody controller={controller} />
            </div>
          </div>
          {showChat ? (
            <div
              ref={chatPanelRef}
              data-composer-suggestions={!chatOpen && scrolled ? "hidden" : undefined}
              inert={detailOpen}
              className={
                chatOpen
                  ? CHAT_PANEL_CLASS
                  : cn(FLOATING_COMPOSER_CLASS, detailOpen && "translate-y-6 opacity-0")
              }
            >
              {chatOpen ? chat.header : null}
              <div
                ref={composerRef}
                className={
                  chatOpen
                    ? "min-h-0 flex-1"
                    : "pointer-events-auto mx-auto w-full max-w-[48rem] [&_[data-chat-input-shell]]:shadow-xl"
                }
              >
                {chat.thread}
              </div>
            </div>
          ) : null}
        </div>
        <DiscoverItemPanel
          controller={controller}
          panelRef={panelRef}
          playEntrance={playEntrance}
          open={open}
          shown={shown}
          occupied={occupied}
        />
      </div>
    </>
  );
}
