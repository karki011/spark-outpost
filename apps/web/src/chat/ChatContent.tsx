import type { ChatViewProps } from './ChatView.tsx';
import './chat-surface.css';
import { useSessionChoice, type useSessionDraft } from './use-session-choice.tsx';
import { DraftHeader, DraftHeading, RecentChats } from './NewChat.tsx';
import {
  DEFAULT_INVOLVEMENT_LEVEL,
  DEFAULT_WIDE_WINDOW,
  EMPTY_CONVERSATION_USAGE,
  type AgentCommand,
  type ConversationSummary,
  type ChangeEntry,
  type Run,
  type TaskOverview,
} from '@spark-outpost/contracts';
import { useMemo, useRef, useState } from 'react';
import { AnimatePresence } from 'motion/react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { queryKeys, useApi } from '../api/client.ts';
import { invalidateLiveSoon } from '../app/live/invalidate-live.ts';
import { createSetupApi, setupKey } from '../api/setup.ts';
import { usePlaceApi } from '../places/PlaceScope.tsx';
import { DiffChip } from '../diff/DiffChip.tsx';
import { DiffDrawerHost, useDiffDrawer } from '../diff/DiffDrawerHost.tsx';
import { AuditDialog } from '../audit/AuditDialog.tsx';
import { belongsTo, conversationCrew, storedCrew, tvCrew } from '../crew/conversation-crew.ts';
import { SidebarToggle } from '../conversations/sidebar-layout.tsx';
import { BrowserPane } from '../browser/BrowserPane.tsx';
import { ChatLinks } from '../browser/ChatLinks.tsx';
import { usePreviewDockTab } from '../browser/use-chat-preview.ts';
import { useBrowserPane } from '../browser/pane-open.ts';
import { useArtifactPane } from './artifacts/artifact-pane-store.ts';
import { artifactTab } from './artifacts/artifact-tab.tsx';
import { useBrowserInput } from '../browser/use-browser-input.ts';
import { TerminalDock } from '../terminal/dock/TerminalDock.tsx';
import { usePaneRemote } from '../phone/use-pane-remote.ts';
import { PanelOpenContext } from '../tasks/panel-open.ts';
import { useTaskPanel } from '../tasks/work-panel-state.ts';
import type { WorkTab } from '../tasks/work-tabs.ts';
import { WorkPanel } from '../tasks/WorkPanel.tsx';
import { WorkPanelToggle } from '../tasks/WorkPanelToggle.tsx';
import { DropOverlay } from './attachments/DropOverlay.tsx';
import type { useAttachments } from './attachments/use-attachments.ts';
import { useFileDrop } from './attachments/use-file-drop.ts';
import { ChatHeadTools } from './ChatHeadTools.tsx';
import { Composer } from './Composer.tsx';
import { useAgentCommands } from './composer/use-agent-commands.ts';
import { ComposerTop } from './now-band/ComposerTop.tsx';
import { ChatContexts } from './ChatContexts.tsx';
import { AgentConversation } from './subagents/AgentConversation.tsx';
import { useChatAgents } from './subagents/use-chat-agents.ts';
import { createStatusStore } from './status/status-store.ts';
import { providerName } from './provider-name.ts';
import { ChatCrumb, ChatHeadStatus } from './project/ChatCrumb.tsx';
import { useLinkedProjects } from './project/use-chat-repos.ts';
import { ComposerDock } from './dock/ComposerDock.tsx';
import { usePullRequestRefresh } from './pull-request/use-pull-request-refresh.ts';
import { ChatTicketBar } from './tickets/ChatTicketBar.tsx';
import { ChatTicketChips } from './tickets/ChatTicketChips.tsx';
import { useChatTickets } from './tickets/use-chat-tickets.ts';
import { useChatWorkspace } from './project/use-chat-workspace.ts';
import { useChatBrowserHome } from './project/chat-browser-home.ts';
import { chatHeading, useChatPane, usePaneLandmark } from './split/chat-pane.ts';
import { ChatTitle } from './ChatTitle.tsx';
import { ChatRail } from './rail/ChatRail.tsx';
import { hasTodo } from '../todo/task-todo.ts';
import { useChatRail, useRoomy } from './rail/use-rail-layout.ts';
import { panelOpensByDefault } from './rail/wide-layout.ts';
import { createFollowRequests, FollowContext } from './follow-requests.ts';
import { Thread } from './Thread.tsx';
import { useQuotes } from './quotes/use-quotes.ts';
import { acceptedIds } from './send/saved-send.ts';
import { useChatSend } from './send/use-chat-send.ts';
import { QueueStrip } from './queue/QueueStrip.tsx';
import { sendNowStatus } from './queue/send-choice.ts';
import { useBusyEnter } from './queue/use-busy-enter.ts';
import { queueMode } from './queue/queue-model.ts';
import { useSparkPause } from '../app/pause/use-spark-pause.ts';
import { useChatQueue } from './queue/use-chat-queue.ts';
import { activeRun, latestReplyId } from './turns.ts';
import { useStop } from './use-stop.ts';
import { useEscapeStop } from './use-escape-stop.ts';
import { FileSheetProvider } from './project/file-sheet/FileSheet.tsx';
import { ChatLoading, ChatRefreshError } from './ChatLoading.tsx';
import { useStableCallback } from '../ui/use-stable-callback.ts';
import { NativeTerminalWorkspace } from '../terminal/NativeTerminalWorkspace.tsx';
import { TerminalComposer } from '../terminal/TerminalComposer.tsx';
import { ChatTeammate } from '../teammates/ChatTeammate.tsx';
import { AssistantReadOnly } from '../settings/assistant/AssistantReadOnly.tsx';
import { invalidateChatDetail, useChatDetail } from '../api/chat-detail.ts';
import { useCloudSend } from '../cloud-chats/use-cloud-send.ts';

const NO_REPOS: string[] = [];
const NO_IDS: ReadonlySet<string> = new Set();
const NO_TASKS: TaskOverview[] = [];
const NO_COMMANDS: AgentCommand[] = [];
const NO_RUNS: Run[] = [];

export function ChatContent({
  conversationId,
  onOpenChat,
  attachments,
  draft,
}: ChatViewProps & {
  attachments: ReturnType<typeof useAttachments>;
  draft: ReturnType<typeof useSessionDraft>;
}) {
  const queryClient = useQueryClient();
  const api = useApi();
  const detail = useChatDetail(conversationId);
  const setupApi = usePlaceApi(createSetupApi);
  const setup = useQuery({ queryKey: setupKey, queryFn: setupApi.get });
  const sparkPaused = useSparkPause().paused;
  const connected = setup.data?.providers.filter((provider) => provider.connection) ?? [];
  const refresh = () => {
    invalidateLiveSoon(queryClient, { queryKey: queryKeys.conversations, exact: true });
    return Promise.all([
      invalidateChatDetail(queryClient, conversationId),
      queryClient.invalidateQueries({ queryKey: queryKeys.annotations(conversationId) }),
    ]);
  };

  const savedIds = useMemo(() => (detail.data ? acceptedIds(detail.data) : NO_IDS), [detail.data]);
  const sends = useChatSend(conversationId, savedIds, refresh);
  const latestReply = useMemo(
    () => (detail.data ? latestReplyId(detail.data) : null),
    [detail.data],
  );
  const quotes = useQuotes(conversationId, latestReply);
  const drop = useFileDrop(attachments.add);
  const stop = useStop(conversationId, detail.data, refresh);
  const startFresh = useMutation({
    mutationFn: () => api.startFreshSession(conversationId),
    onSuccess: () =>
      queryClient.invalidateQueries({ queryKey: queryKeys.agentCommands(conversationId) }),
  });
  const running = activeRun(detail.data);
  const commands = useAgentCommands(
    conversationId,
    (detail.data?.runs.length ?? 0) > 0,
    running?.id ?? null,
  );
  const pane = useChatPane();
  const agents = useChatAgents();
  useEscapeStop(!agents.selection && running !== null && pane.focused, stop.stop);
  const waitingOn = running ? (detail.data?.conversation.latestRun?.waitingOn ?? 0) : 0;
  usePreviewDockTab(conversationId);
  const queue = useChatQueue(conversationId, detail.data?.queue);
  const summary = queryClient
    .getQueryData<ConversationSummary[]>(queryKeys.conversations)
    ?.find((chat) => chat.id === conversationId);
  const title = detail.data?.conversation.title ?? summary?.title ?? '';
  const repos = useLinkedProjects(detail.data?.conversation.projectIds ?? NO_REPOS);
  const cloudSend = useCloudSend(conversationId, detail.data?.conversation.projectIds[0] ?? null);
  const settings = detail.data?.settings ?? null;
  const autonomyLevel =
    repos.length > 0 && settings && detail.data?.conversation.sessionType !== 'terminal'
      ? (settings.level ?? DEFAULT_INVOLVEMENT_LEVEL)
      : null;
  const { remote } = usePaneRemote();
  const browserPane = useBrowserPane(conversationId);
  const artifactPane = useArtifactPane(conversationId);
  const artifactPage = detail.data?.artifactPages?.find(
    (page) => page.id === artifactPane?.current.id,
  );
  const hasBrowser = browserPane !== null;
  const mainRef = useRef<HTMLElement>(null);
  const roomy = useRoomy(mainRef);
  const wideLayout = setup.data?.profile.wideWindow ?? DEFAULT_WIDE_WINDOW;
  const terminalChat = detail.data?.conversation.sessionType === 'terminal';
  const hasThreads = (detail.data?.conversation.threadCount ?? 0) > 0;
  const panel = useTaskPanel(
    detail.data?.tasks ?? NO_TASKS,
    autonomyLevel !== null || terminalChat || agents.has || hasThreads,
    panelOpensByDefault(roomy, wideLayout),
    browserPane,
    artifactPane,
  );
  const rail = useChatRail({
    roomy,
    panelOpen: panel.open,
    layout: wideLayout,
    turns: detail.data?.runs.length ?? (summary?.latestRun && !detail.isError ? 1 : 0),
  });
  const crew = conversationCrew(detail.data);
  const openChat = useStableCallback(onOpenChat);
  const task = panel.task;
  const crewRun = storedCrew(detail.data);
  const taskCrew = task && crewRun && belongsTo(task, crewRun) ? crewRun : null;
  const [auditOpen, setAuditOpen] = useState(false);
  const [panelTab, setPanelTab] = useState<WorkTab>('todo');
  const [autonomyRequest, setAutonomyRequest] = useState(0);
  const openAutonomy = () => {
    panel.setView('work');
    setAutonomyRequest((request) => request + 1);
  };
  const diff = useDiffDrawer(conversationId);
  const openDiff = diff.open;
  const taskId = task?.id ?? null;
  const railTask = task && hasTodo(task) ? task : null;
  const viewChanges = useMemo(
    () =>
      taskId ? (target?: string, file?: ChangeEntry) => openDiff(target ?? taskId, file) : null,
    [taskId, openDiff],
  );
  const toggleDiff = () => diff.toggle(taskId);
  const openPanelTab = useStableCallback((tab: WorkTab) => {
    setPanelTab(tab);
    panel.setView('work');
  });
  const openLinks = useStableCallback(() => openPanelTab('links'));
  const openAgents = useStableCallback((runId: string, workerId?: string) =>
    agents.open(panel, setPanelTab, runId, workerId),
  );
  usePullRequestRefresh(conversationId, running !== null);
  const openAutonomyPanel = useStableCallback(openAutonomy);
  const reviewChanges = useStableCallback((repo?: string) => diff.toggle(taskId, repo));
  const workspace = useChatWorkspace(conversationId, Boolean(detail.data?.conversation.branch));
  const chatBranch = workspace.data?.current ?? null;
  const openAudit = detail.data?.runs.length ? () => setAuditOpen(true) : undefined;
  const tickets = useChatTickets(conversationId, (detail.data?.messages.length ?? 0) > 0);
  const [status] = useState(createStatusStore);
  const busyEnter = useBusyEnter(status, setup.data?.profile.busyEnter, waitingOn);
  const [followRequests] = useState(createFollowRequests);
  const browsing = panel.open && panel.view === 'browser';
  const toggleBrowser = useStableCallback(() => {
    if (browsing) panel.closeBrowser();
    else panel.setView('browser');
  });
  const session = useSessionChoice(draft, conversationId, detail.data, remote, refresh);
  const { terminalSession, assistantChat, newSession, terminalDraft, sessionPicker } = session;
  useBrowserInput(conversationId, terminalSession, attachments.addPick, quotes.requestFocus);
  const { roots: panelRoots, home: browserHome } = useChatBrowserHome(
    conversationId,
    chatBranch,
    repos,
    terminalSession,
  );
  const showDraft = !pane.intro && !pane.crewChat && !pane.docked && !sends.pending.length;
  const welcome = session.welcome && (!detail.isError || !!detail.data) && showDraft;
  const tools = (
    <>
      <DiffChip taskId={taskId} open={diff.request !== null} onToggle={toggleDiff} />
      <WorkPanelToggle panel={panel} waiting={(task?.summary.waiting ?? 0) > 0} />
      <ChatHeadTools
        asideSource={assistantChat || !detail.data ? undefined : { detail: detail.data, quotes }}
        compact={welcome}
        conversationId={conversationId}
        agents={tvCrew(detail.data)}
        browser={hasBrowser ? { open: browsing, onToggle: toggleBrowser } : null}
        onAudit={openAudit}
        onStartFresh={() => startFresh.mutate()}
        canStartFresh={!terminalSession}
        terminalDock={!terminalSession && !terminalDraft}
      />
    </>
  );
  const context =
    detail.data && !terminalSession && !terminalDraft
      ? {
          detail: detail.data,
          repos,
          taskId,
          task: railTask,
          autonomy: autonomyLevel,
          collapsed: rail.collapsed,
          overlay: rail.state === 'overlay',
          onCollapse: rail.setCollapsed,
          onTab: openPanelTab,
          onAutonomy: openAutonomyPanel,
          onChanges: reviewChanges,
        }
      : null;
  const { Landmark, landmarkProps } = usePaneLandmark(title);
  return (
    <ChatContexts
      viewChanges={viewChanges}
      openTab={openPanelTab}
      panelTaken={panel.open && panel.view !== 'work'}
      task={task}
      detail={detail.data}
      status={status}
      board={agents.board}
      openAgents={panel.available ? openAgents : null}
      conversationId={conversationId}
    >
      <FileSheetProvider chatId={conversationId}>
        <Landmark
          ref={mainRef}
          {...landmarkProps}
          className={rail.className}
          data-welcome={welcome || undefined}
          data-chat-links={conversationId + pane.idSuffix}
          {...(terminalSession || terminalDraft || agents.selection ? {} : drop.handlers)}
        >
          <header className="head chat-head">
            {!pane.docked && <SidebarToggle />}
            {welcome ? (
              <DraftHeader session={sessionPicker} tools={tools} />
            ) : (
              <>
                <ChatCrumb chat={detail.data?.conversation} onOpenChat={onOpenChat} />
                {detail.data && <ChatTeammate chat={detail.data.conversation} />}
                <ChatTitle
                  chat={detail.data?.conversation}
                  heading={chatHeading(title, terminalSession || terminalDraft)}
                  draft={newSession}
                />
                <ChatHeadStatus chat={detail.data?.conversation} onOpenChat={onOpenChat} />
                <ChatTicketChips key={conversationId} chat={tickets} />
                <div className="head-r">{tools}</div>
              </>
            )}
            {pane.closer}
          </header>
          <ChatTicketBar chat={tickets} />
          <ChatRefreshError error={detail.data && detail.isError ? detail.error : null} />
          {terminalSession && detail.data ? (
            <NativeTerminalWorkspace
              chat={detail.data.conversation}
              detail={detail.data}
              panel={panel}
              browserHome={hasBrowser ? browserHome : null}
            />
          ) : terminalDraft ? (
            <TerminalComposer
              conversationId={conversationId}
              choice={session.sessionChoice}
              onChoice={session.chooseSession}
              sessionPicker={sessionPicker}
              settings={settings}
              connected={connected.some(
                (provider) => provider.id === session.sessionChoice.terminalProvider,
              )}
              projectIds={detail.data?.conversation.projectIds ?? []}
              launch={draft.launch}
              onFailed={(created) => {
                if (created) void refresh();
              }}
            />
          ) : welcome ? (
            <DraftHeading />
          ) : detail.data ? (
            <PanelOpenContext value={panel.open}>
              <FollowContext value={followRequests}>
                <Thread
                  detail={detail.data}
                  repos={repos}
                  sends={sends}
                  taskId={taskId}
                  onOpenChat={openChat}
                  quotes={quotes}
                />
              </FollowContext>
            </PanelOpenContext>
          ) : (
            <ChatLoading
              fetching={detail.isFetching}
              failed={detail.isError}
              onRetry={() => void detail.refetch()}
            />
          )}
          {assistantChat && <AssistantReadOnly />}
          {!terminalSession && !terminalDraft && !assistantChat && (
            <>
              <ComposerTop
                store={status}
                detail={detail.data}
                activeRunId={running?.id ?? null}
                stop={stop}
                queued={queue.items.length}
                onOpenChat={openChat}
              />
              <QueueStrip
                queue={queue}
                mode={queueMode(running ? waitingOn : null, detail.data?.runs, sparkPaused)}
              />
              <Composer
                conversationId={conversationId}
                autoFocus={pane.focused}
                repos={repos}
                settings={settings}
                providers={connected}
                runs={detail.data?.runs ?? []}
                usageTotals={detail.data?.usageTotals ?? EMPTY_CONVERSATION_USAGE}
                busy={running !== null}
                sending={sends.sending || cloudSend.pending}
                ready={Boolean(detail.data)}
                error={stop.error ?? (queue.items.length === 0 ? queue.error : null)}
                notice={sendNowStatus({
                  memberMessages: detail.data?.memberMessages,
                  runs: detail.data?.runs ?? NO_RUNS,
                })}
                stopping={stop.stopping}
                attachments={attachments}
                quotes={quotes}
                onSend={async (content, files, annotations) => {
                  if (await cloudSend.send(content, files)) return;
                  sends.send({ content, attachments: files, annotations });
                }}
                onStop={stop.stop}
                onQueue={(content, files, annotations, fromCommand) => {
                  followRequests.request();
                  return queue.add(content, files, annotations, fromCommand);
                }}
                onSendNow={(content, files, annotations) => {
                  followRequests.request();
                  return queue.sendFirst(content, files, annotations);
                }}
                busyEnter={busyEnter}
                waitingOn={waitingOn}
                waitingBackground={
                  running ? (detail.data?.conversation.latestRun?.background ?? null) : null
                }
                above={
                  <ComposerDock
                    conversationId={conversationId}
                    detail={detail.data}
                    settings={settings}
                    quotes={quotes}
                    onOpenLinks={task ? openLinks : null}
                  />
                }
                {...(openAudit ? { onAudit: openAudit } : {})}
                onStartFresh={() => startFresh.mutate()}
                agentCommands={commands.data?.commands ?? NO_COMMANDS}
                agentName={providerName(
                  commands.data?.provider ?? detail.data?.settings.provider ?? '',
                )}
                welcome={welcome}
                sessionChip={welcome ? null : sessionPicker}
              />
            </>
          )}
          {welcome && <RecentChats onOpenChat={onOpenChat} />}
          {context &&
            (!panel.open || panel.view !== 'work' || !task) &&
            rail.state !== 'hidden' && <ChatRail {...context} />}
          {!remote && !terminalSession && !terminalDraft && (
            <TerminalDock chatId={conversationId} preload={repos.length > 0} />
          )}
          <DropOverlay visible={drop.dragging} />
          <AgentConversation agents={agents} />
        </Landmark>
        {panel.available && (
          <WorkPanel
            sessionContext={context}
            conversationId={conversationId}
            task={task}
            autonomy={
              autonomyLevel ? { level: autonomyLevel, focusRequest: autonomyRequest } : null
            }
            open={panel.open}
            wide={panel.wide}
            tab={panelTab}
            onTab={setPanelTab}
            onClose={() => panel.setOpen(false)}
            orchestration={taskCrew}
            agents={taskCrew ? crew : []}
            roots={panelRoots}
            runs={detail.data?.runs ?? []}
            terminal={terminalSession}
            threads={hasThreads}
            onOpenChat={openChat}
            width={panel.width}
            onWidth={panel.setWidth}
            limits={panel.limits}
            view={panel.view}
            onView={panel.setView}
            browser={
              hasBrowser
                ? ({ views, close, setWidth }) => (
                    <BrowserPane
                      home={browserHome}
                      shown={browsing}
                      lead={views}
                      trail={close}
                      setWidth={setWidth}
                    />
                  )
                : null
            }
            artifact={artifactPane && artifactPage ? artifactTab(artifactPage, artifactPane) : null}
            {...(openAudit ? { onAudit: openAudit } : {})}
          />
        )}
        {hasBrowser && <ChatLinks home={browserHome} />}
        <DiffDrawerHost state={diff} taskId={taskId} onComment={quotes.addFileComment} />
        <AnimatePresence>
          {auditOpen && (
            <AuditDialog
              conversationId={conversationId}
              title={title}
              onClose={() => setAuditOpen(false)}
            />
          )}
        </AnimatePresence>
      </FileSheetProvider>
    </ChatContexts>
  );
}
