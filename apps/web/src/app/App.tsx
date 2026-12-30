import { Suspense, useCallback, useEffect, useMemo, useState, type CSSProperties } from 'react';
import { AnimatePresence } from 'motion/react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { ConversationSummary, SetupState } from '@spark-outpost/contracts';
import { AnalyticsSkeleton } from '../analytics/AnalyticsSkeleton.tsx';
import { retainProjectMenuRequest } from '../chat/project/project-menu-request.ts';
import { api, newDraftId, queryKeys } from '../api/client.ts';
import { setupApi, setupKey } from '../api/setup.ts';
import { ChatPanes } from '../chat/split/ChatPanes.tsx';
import { CloudChatView } from '../cloud-chats/CloudChatView.tsx';
import { closeCloudChat, useOpenCloudChatId } from '../cloud-chats/cloud-selection.ts';
import { useChatSplit } from '../chat/split/use-chat-split.ts';
import { useActiveChat } from './use-active-chat.ts';
import { useChatSelection } from './use-chat-selection.ts';
import { queueDraft } from '../chat/composer/pending-draft.ts';
import { StatusCompanion } from '../companion/StatusCompanion.tsx';
import { openBuilderChat } from '../sparks-page/sparks-route.ts';
import { sparkDesktop } from '../desktop/desktop-bridge.ts';
import { AgentTvHost } from '../crew/AgentTvHost.tsx';
import { JUMP_TRIES, scrollToAnchor, scrollToChatApproval } from '../crew/scroll-to-anchor.ts';
import { approvalAnchor } from '../crew/conversation-crew.ts';
import { turnAnchor } from '../chat/outline/outline-model.ts';
import { ConversationList } from '../conversations/ConversationList.tsx';
import { attention, isRunning, rowState } from '../conversations/row-state.ts';
import { SidebarEdges } from '../conversations/SidebarEdges.tsx';
import {
  shellClassName,
  SidebarLayoutProvider,
  useSidebarLayoutState,
} from '../conversations/sidebar-layout.tsx';
import { useSeenChats } from '../conversations/use-chat-viewed.ts';
import { OnScreenChat, onScreenChatIds } from '../conversations/on-screen.ts';
import { isDocLinkOpen, leaveDocs, useDocLinks } from '../docs/doc-route.ts';
import { DocsSkeleton } from '../docs/DocsSkeleton.tsx';
import { Home } from '../home/Home.tsx';
import { ResetHost } from '../reset/ResetHost.tsx';
import { SessionPaletteHost } from '../sessions/SessionPaletteHost.tsx';
import { ChatSwitcherHost } from '../sessions/switcher/ChatSwitcherHost.tsx';
import { useSettingsState } from '../settings/use-settings-state.ts';
import { useAppMenu } from '../desktop/use-app-menu.ts';
import { LEVEL_LABEL } from '../settings/setting-labels.ts';
import { clearSettingFocus, requestSettingFocus } from '../settings/setting-focus.ts';
import { DocsReachable } from '../ui/DocLink.tsx';
import { FreezeWhileHidden } from '../ui/FreezeWhileHidden.tsx';
import { useStableCallback } from '../ui/use-stable-callback.ts';
import { TicketsViewSkeleton } from '../tickets/TicketsViewSkeleton.tsx';
import { unseenNotices } from '../tickets/ticket-model.ts';
import { attentionCount } from '../tickets/ticket-optimistic.ts';
import { ticketKeys } from '../tickets/tickets-api.ts';
import { useTicketInbox } from '../tickets/use-ticket-inbox.ts';
import { useReadyListRequests } from '../reviews/ready-request.ts';
import {
  forgetGithubSettingsRequest,
  useGithubPageOpener,
} from '../reviews/github-settings-request.ts';
import { useTicketRequests } from '../tickets/ticket-request.ts';
import { FullDiskAccessPrompt } from '../settings/FullDiskAccessPrompt.tsx';
import { BackOnlineToast } from './connection/BackOnlineToast.tsx';
import { markConnectionRestored, useConnection } from './connection/connection-store.ts';
import { OfflineScreen } from './connection/OfflineScreen.tsx';
import { PauseBanner } from './pause/PauseBanner.tsx';
import { ReconnectBanner } from './connection/ReconnectBanner.tsx';
import { LivePausedHint } from './live/LivePausedHint.tsx';
import { useAppEvents } from './live/use-app-events.ts';
import { useFirstContent } from './first-content.ts';
import { ChatLinkPages } from './ChatLinkPages.tsx';
import {
  AllThreadsView,
  Analytics,
  DocsPage,
  ReviewsPage,
  MapPage,
  Onboarding,
  PageWait,
  Phone,
  SettingsDialog,
  SparksPage,
  Tickets,
  Today,
} from './lazy-views.tsx';
import { JoinShortcut } from '../calendar/JoinShortcut.tsx';
import { useGithubInboxForSearch } from '../reviews/use-github-inbox.ts';
import type { AppView } from './Destinations.tsx';
import { Navigation, ViewToolbar } from './Navigation.tsx';
import { readSavedView, saveView, useShownView } from './saved-view.ts';
import { readHomeDraftId, saveHomeDraftId } from '../home/home-draft.ts';
import { TeammateHost } from '../teammates/TeammateHost.tsx';
import { useViewOpeners } from './use-view-openers.ts';
import { DefaultLevelNotice } from '../spark/DefaultLevelNotice.tsx';
import { PairingPrompt } from '../phone/PairingPrompt.tsx';
import { PasskeyOffer } from '../phone/PasskeyOffer.tsx';
import { useAttentionTitle } from './use-attention-title.ts';
import { useAlertingChats } from '../attention/use-attention.ts';
import { useAttentionReport } from '../desktop/use-attention-report.ts';
import { useChatRequests } from './chat-request.ts';
import { usePresence } from '../phone/use-presence.ts';
import { focusCardFromNotification } from '../chat/status/focus-pending.ts';
import { useNotificationChats } from '../phone/use-notification-chats.ts';
import { useRemoteClient } from '../phone/use-remote-client.ts';
import { useChatRetention } from './chat-retention.ts';
import { startIdleMotion } from './idle-motion.ts';
import { useDesktopSettingsOpener } from './use-desktop-settings-opener.ts';
import { usePhoneBack } from './use-phone-back.ts';
import '../ui/controls.css';
import { openTodayEvent } from '../calendar/today-request.ts';
import { useLinksToView } from '../browser-view/view-store.ts';

function ChatShell({ entering }: { entering: boolean }) {
  const queryClient = useQueryClient();
  const live = useAppEvents();
  const connection = useConnection();
  const conversations = useQuery({
    queryKey: queryKeys.conversations,
    queryFn: api.listConversations,
  });
  const split = useChatSplit(conversations.data);
  const cloudChatId = useOpenCloudChatId();
  const [draftId, setDraftId] = useState(newDraftId);
  const [settings, setSettings] = useSettingsState();
  const [storedView, setViewState] = useState<AppView>(() =>
    isDocLinkOpen() ? 'docs' : readSavedView(),
  );
  const setView = useCallback((next: AppView) => {
    clearSettingFocus();
    setViewState(next);
    saveView(next);
    if (next !== 'docs') leaveDocs();
    if (next !== 'github') forgetGithubSettingsRequest();
  }, []);
  useDocLinks(() => {
    setView('docs');
    setSettings(null);
  });
  const [homeDraftId, setHomeDraftId] = useState(readHomeDraftId);
  const rotateHomeDraft = useCallback((next: string) => {
    saveHomeDraftId(next);
    setHomeDraftId(next);
  }, []);
  const [pull, setPull] = useState<{ id: string; mine: boolean } | null>(null);
  const [ticketFocus, setTicketFocus] = useState<string | null>(null);
  const openTicket = useCallback(
    (itemId: string) => {
      void queryClient.invalidateQueries({ queryKey: ticketKeys.all });
      setTicketFocus(itemId);
      setView('tickets');
    },
    [setView, queryClient],
  );
  useTicketRequests(openTicket);
  const openReadyList = useCallback(() => setView('github'), [setView]);
  useReadyListRequests(openReadyList);
  useGithubPageOpener(openReadyList);
  const chats = conversations.data ?? [];
  const alerting = useAlertingChats();
  const waiting = attention(chats, [], alerting).count;
  const { inbox } = useTicketInbox();
  const ticketsWaiting = attentionCount(inbox.data);
  const ticketNotices = unseenNotices(inbox.data?.tickets ?? []);
  const { remote } = useRemoteClient();
  useGithubInboxForSearch();
  const view = useShownView(storedView, remote);
  const chatsShown = view === 'chats' || view === 'threads';
  const layout = useSidebarLayoutState(waiting > 0, view === 'browser', chatsShown);
  useAttentionTitle(waiting);
  useAttentionReport(conversations.data);
  useAppMenu(view === 'browser' ? !layout.browserHidden : layout.available ? !layout.hidden : null);
  const finished = chats.some((chat) => rowState(chat, false).tone === 'done');
  const mood =
    waiting > 0 ? 'alert' : chats.some(isRunning) ? 'working' : finished ? 'happy' : null;

  const { selectChat, leaveChat } = useChatSelection(
    split,
    view === 'chats' && !cloudChatId && !settings,
  );
  const startDraft = useStableCallback(() => {
    const next = newDraftId();
    layout.closeDrawer();
    setDraftId(next);
    selectChat(next);
    setView('chats');
    return next;
  });

  const startDraftInProject = useStableCallback((projectId: string) => {
    const next = startDraft();
    void api
      .updateChatSettings(next, { projectIds: [projectId] })
      .then(() => queryClient.invalidateQueries({ queryKey: queryKeys.conversation(next) }));
    return next;
  });

  const chatAboutFile = (projectId: string, path: string) => {
    queueDraft(startDraftInProject(projectId), `About \`${path}\`: `);
  };

  const openChat = useStableCallback((id: string) => {
    selectChat(id);
    setView('chats');
    layout.closeDrawer();
  });

  useEffect(
    () =>
      sparkDesktop()?.onOpenChat((id, runId, pilotApprovalId) => {
        if (pilotApprovalId) setSettings(null);
        openChat(id);
        if (pilotApprovalId) scrollToAnchor(approvalAnchor(pilotApprovalId), JUMP_TRIES);
        else if (runId) scrollToAnchor(turnAnchor(runId), JUMP_TRIES);
      }),
    [openChat, setSettings],
  );
  useChatRequests(openChat);
  const startDraftChat = useStableCallback((text: string) => queueDraft(startDraft(), text));
  const showView = useCallback(
    (next: AppView) => {
      setSettings(null);
      setView(next);
    },
    [setSettings, setView],
  );
  useViewOpeners(view, showView);
  usePresence(remote);
  const openChatAndFocusCard = useStableCallback((chatId: string, cardId: string | null) => {
    setSettings(null);
    openChat(chatId);
    if (cardId) focusCardFromNotification(cardId);
  });
  useNotificationChats(remote, openChatAndFocusCard);
  useDesktopSettingsOpener(
    setSettings,
    useStableCallback(() => showView('phone')),
  );

  const openAtCard = (chat: ConversationSummary) => {
    openChat(chat.id);
    scrollToChatApproval(chat);
  };

  const activeId = useActiveChat(split, conversations.data, draftId);
  const besideId = activeId ? split.secondary : null;
  const shownIds = useMemo(
    () => [activeId, besideId].filter((id): id is string => id !== null),
    [activeId, besideId],
  );
  const onScreenIds = onScreenChatIds({
    chatsView: view === 'chats' && cloudChatId === null,
    settingsOpen: settings !== null,
    shownIds,
  });
  useEffect(() => retainProjectMenuRequest(onScreenIds), [onScreenIds]);
  usePhoneBack(layout, view === 'chats' && shownIds.length > 0, settings !== null, setSettings);
  const focusedChatId = split.focus === 'secondary' ? besideId : activeId;
  useChatRetention(focusedChatId);
  const [worldChat, setWorldChat] = useState<string | null>(null);
  const viewedIds = useMemo(
    () => (view === 'threads' && worldChat && settings === null ? [worldChat] : onScreenIds),
    [view, worldChat, settings, onScreenIds],
  );
  useSeenChats(viewedIds, chats, remote);
  const openBeside = useStableCallback((id: string) => {
    closeCloudChat();
    split.openBeside(id, activeId);
    setView('chats');
  });

  const onNavigate = useStableCallback((next: AppView) => {
    layout.closeDrawer();
    setView(next);
    if (next === view && view === 'chats' && !layout.floating) layout.reveal();
  });
  const openSparkSettings = useStableCallback(() => setSettings('spark'));

  return (
    <SidebarLayoutProvider value={layout}>
      <div
        className={shellClassName(layout, entering)}
        style={layout.width ? ({ '--side-w': `${layout.width}px` } as CSSProperties) : undefined}
      >
        <Navigation
          chats={chats}
          focusedId={cloudChatId ?? focusedChatId}
          onNew={startDraft}
          onOpenChat={openChat}
          openPull={(id, mine) => {
            setPull({ id, mine });
            setView('github');
          }}
          view={view}
          waiting={waiting}
          ticketsWaiting={ticketsWaiting}
          ticketNotices={ticketNotices}
          mood={mood}
          onView={onNavigate}
          onSettings={openSparkSettings}
        >
          <div className="view">
            <OnScreenChat.Provider value={onScreenIds}>
              <ConversationList
                openIds={shownIds}
                onSelect={openChat}
                onOpenByNumber={openChat}
                onOpenBeside={split.canSplit ? openBeside : null}
                onLeave={leaveChat}
                onNew={startDraft}
                onNewInProject={startDraftInProject}
                allThreads={view === 'threads'}
                onAllThreads={(open) => onNavigate(open ? 'threads' : 'chats')}
              />
              {layout.available && <SidebarEdges />}
              {!chatsShown && <ViewToolbar chats={chats} id={cloudChatId ?? focusedChatId} />}
              <div className="chat-surface" hidden={view !== 'chats'}>
                <FreezeWhileHidden hidden={!chatsShown}>
                  {cloudChatId ? (
                    <CloudChatView key={cloudChatId} id={cloudChatId} />
                  ) : activeId ? (
                    <ChatPanes
                      suspended={view === 'threads'}
                      primary={activeId}
                      control={split}
                      onOpenChat={openChat}
                    />
                  ) : (
                    <main className="main" aria-busy="true" />
                  )}
                </FreezeWhileHidden>
              </div>
            </OnScreenChat.Provider>
            {view === 'threads' && (
              <Suspense fallback={<PageWait label="Lookout" />}>
                <AllThreadsView onOpenChat={openChat} onWorldChat={setWorldChat} />
              </Suspense>
            )}
            {view === 'home' && (
              <Home
                chats={chats}
                loading={conversations.isPending}
                draftId={homeDraftId}
                onOpenChat={openAtCard}
                onRotateDraft={rotateHomeDraft}
                onOpenId={openChat}
                onChats={() => setView('chats')}
                onTickets={(itemId) => {
                  setTicketFocus(itemId);
                  setView('tickets');
                }}
                onProviders={() => setSettings('ai')}
              />
            )}
            <ChatLinkPages view={view} onOpenChat={openChat} />
            {view === 'today' && (
              <Suspense fallback={<PageWait label="Today" />}>
                <Today chats={chats} onStartChat={startDraftChat} onOpenChat={openChat} />
              </Suspense>
            )}
            {view === 'analytics' && (
              <Suspense fallback={<AnalyticsSkeleton />}>
                <Analytics onStartChat={startDraftChat} />
              </Suspense>
            )}
            {view === 'tickets' && (
              <Suspense fallback={<TicketsViewSkeleton />}>
                <Tickets
                  focusId={ticketFocus}
                  onOpenChat={openChat}
                  onHome={() => {
                    setTicketFocus(null);
                    setView('home');
                  }}
                />
              </Suspense>
            )}
            {view === 'github' && (
              <Suspense fallback={<PageWait label="Reviews" />}>
                <ReviewsPage onOpenChat={openChat} pull={pull} onOpened={() => setPull(null)} />
              </Suspense>
            )}
            {view === 'sparks' && (
              <Suspense fallback={<main className="main" aria-label="Sparks" aria-busy="true" />}>
                <SparksPage />
              </Suspense>
            )}
            {view === 'map' && (
              <Suspense fallback={<PageWait label="Camp map" />}>
                <MapPage onOpenInChat={chatAboutFile} onOpenChat={openChat} />
              </Suspense>
            )}
            {view === 'docs' && (
              <Suspense fallback={<DocsSkeleton />}>
                <DocsPage />
              </Suspense>
            )}
            {view === 'phone' && (
              <Suspense fallback={<PageWait label="Remote control" />}>
                <Phone />
              </Suspense>
            )}
            {view === 'chats' && (
              <AgentTvHost
                activeId={activeId}
                onGoTo={(id) => {
                  selectChat(id);
                  layout.closeDrawer();
                }}
              />
            )}
            <StatusCompanion
              chats={chats}
              visible={
                !layout.narrow &&
                view !== 'map' &&
                view !== 'browser' &&
                (view !== 'chats' || activeId === null)
              }
              onOpenChat={openAtCard}
              onHome={() => setView('home')}
              onBuild={openBuilderChat}
            />
          </div>
        </Navigation>
        {live.paused && !connection.lost && <LivePausedHint />}
        <DefaultLevelNotice
          onSettings={() => {
            requestSettingFocus(LEVEL_LABEL);
            setSettings('chats');
          }}
        />
        {!settings && <FullDiskAccessPrompt />}
        <PasskeyOffer />
        <PairingPrompt onOpenDevices={() => showView('phone')} />
        <SessionPaletteHost onOpenChat={openChat} />
        <ChatSwitcherHost currentId={focusedChatId} onOpenChat={openChat} />
        <JoinShortcut remote={remote} onOpenEvent={openTodayEvent} />
        <TeammateHost />
        <AnimatePresence>
          {settings && (
            <Suspense key="settings" fallback={null}>
              <SettingsDialog
                onDevices={() => showView('phone')}
                section={settings}
                onSection={setSettings}
                onClose={() => setSettings(null)}
                onOpenChat={(id) => openChatAndFocusCard(id, null)}
              />
            </Suspense>
          )}
        </AnimatePresence>
      </div>
    </SidebarLayoutProvider>
  );
}

export function App() {
  const setup = useQuery({ queryKey: setupKey, queryFn: setupApi.get, retry: false });
  const queryClient = useQueryClient();
  const connection = useConnection();
  const [entering, setEntering] = useState(false);
  useEffect(() => startIdleMotion(), []);
  useLinksToView();
  useFirstContent(setup.data !== undefined || setup.isError);

  function handleOnboardingFinished() {
    saveView('threads');
    setEntering(true);
    setTimeout(() => setEntering(false), 250);
  }

  function restoreSetup(state: SetupState) {
    markConnectionRestored();
    queryClient.setQueryData(setupKey, state);
  }

  if (setup.data === undefined) {
    if (!setup.isError) return <div className="app" aria-hidden="true" />;
    return (
      <OfflineScreen
        error={setup.error}
        failedAt={setup.errorUpdatedAt}
        onRetry={setupApi.get}
        onBack={restoreSetup}
      />
    );
  }
  return (
    <>
      {setup.data.profile.onboardingCompleted ? (
        <DocsReachable value>
          <ChatShell entering={entering} />
        </DocsReachable>
      ) : (
        <Suspense fallback={<div className="app" aria-hidden="true" />}>
          <Onboarding onFinished={handleOnboardingFinished} />
        </Suspense>
      )}
      {connection.lost && <ReconnectBanner />}
      {!connection.lost && setup.data.profile.onboardingCompleted && <PauseBanner />}
      {connection.recoveries > 0 && <BackOnlineToast key={connection.recoveries} />}
      <ResetHost />
    </>
  );
}
