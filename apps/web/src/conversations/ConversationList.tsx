import '../ui/panel-motion.css';
import './sidebar.css';
import './sidebar-chrome.css';
import './chat-row.css';
import './project-tree.css';
import './chat-menu.css';
import './sidebar-layout.css';
import { memo, useCallback, useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { ConversationDetail, ConversationSummary, Project } from '@spark-outpost/contracts';
import { activeRuns } from '../chat/turns.ts';
import { warmRunStreams } from '../chat/use-run-stream.ts';
import { api, queryKeys } from '../api/client.ts';
import { projectKeys } from '../api/projects.ts';
import { isConnectionLoss } from '../app/connection/connection-failure.ts';
import { useProjects } from '../chat/project/use-chat-repos.ts';
import { isFiltering, matchesFilter, matchesTeammate } from '../categories/category-filter.ts';
import { scrollToChatApproval } from '../crew/scroll-to-anchor.ts';
import { AttentionCard } from './AttentionCard.tsx';
import { ActiveChats } from './ActiveChats.tsx';
import { ChatRowMenu } from './ChatRowMenu.tsx';
import { anchorFor, type OpenMenu, type OpenProjectMenu } from './menu-anchor.ts';
import { ChatRow } from './ChatRow.tsx';
import { ChatRows } from './ChatRows.tsx';
import { SidebarDndContext } from './SidebarDnd.tsx';
import { HistoryChats } from './HistoryChats.tsx';
import { CloudChatRows, useHasCloudChats } from '../cloud-chats/CloudChatRows.tsx';
import { OlderChatsMore } from './OlderChatsMore.tsx';
import { inChatLists } from './run-chats.ts';
import { useOlderChats } from './use-older-chats.ts';
import { ProjectMenu } from './ProjectMenu.tsx';
import { attention } from './row-state.ts';
import { useAlertingChats } from '../attention/use-attention.ts';
import { activeGroups, mergedOrder, projectsWithChats } from './sidebar-groups.ts';
import { NO_PROJECT, chatLayout, groupOf, listIn, pinnedIn } from './sidebar-order.ts';
import {
  AddProjectButton,
  LIST_PANEL_ID,
  NewThreadButton,
  SearchBox,
  SessionsButton,
  SidebarTabs,
  type SidebarTab,
} from './SidebarHeader.tsx';
import { SidebarCollapseButton, useSidebarLayout } from './sidebar-layout.tsx';
import { SidebarResizer } from './SidebarResizer.tsx';
import { TeammateFilter } from './TeammateFilter.tsx';
import { ToastHost } from './Toast.tsx';
import { useChatActions } from './use-chat-actions.ts';
import { useNewCampMove } from './use-new-camp-move.ts';
import { useChatSearch } from './use-chat-search.ts';
import { useProjectActions } from './use-project-actions.ts';
import { useFocusedChat } from './use-focused-chat.ts';
import { useRowFocus } from './use-row-focus.ts';
import { useSidebarDnd, type Point } from './use-sidebar-dnd.ts';
import { useSidebarFolds } from './use-sidebar-folds.ts';
import { useSidebarShortcuts } from './use-sidebar-shortcuts.ts';
import { leavingDeletedParents } from './thread-tree.ts';
import { campDoneKey, campRows, campView } from './camp-groups.ts';
import { ChatNumbers, useChatNumberKeys, useHeldChatNumbers } from './chat-number-keys.ts';
import { useToast } from './use-toast.ts';
import { useStableCallback } from '../ui/use-stable-callback.ts';
import { requestMessageJump } from '../chat/message-jump.ts';
import { LookoutRow } from './LookoutRow.tsx';
import { leaderOfChat, useCampLeaders } from '../projects/camp-leaders.ts';
import { useTeammates } from '../teammates/use-teammates.ts';
import { useRemoteClient } from '../phone/use-remote-client.ts';

const HOVER_OPEN_MS = 550;
const PANEL_LABELS: Record<'active' | 'history', string> = {
  active: 'Active chats',
  history: 'Archived chats',
};

interface ConversationListProps {
  selectedIds: readonly string[];
  onSelect: (id: string) => void;
  onOpenByNumber: (id: string) => void;
  onOpenBeside: ((id: string) => void) | null;
  onLeave: (id: string) => boolean;
  onNew: () => string;
  onNewInProject: (projectId: string) => void;
  onNewThread: (campId: string | null) => void;
  allThreads: boolean;
  onAllThreads: (open: boolean) => void;
}

export const ConversationList = memo(function ConversationList({
  selectedIds,
  onSelect,
  onOpenByNumber,
  onOpenBeside,
  onLeave,
  onNew,
  onNewInProject,
  onNewThread,
  allThreads,
  onAllThreads,
}: ConversationListProps) {
  const client = useQueryClient();
  const selectedId = selectedIds[0] ?? null;
  const layout = useSidebarLayout();
  const conversations = useQuery({
    queryKey: queryKeys.conversations,
    queryFn: api.listConversations,
  });
  const projects = useProjects();
  const projectList = projects.data ?? [];
  const leaders = useCampLeaders();
  const { teammates: sparks, state: sparksState } = useTeammates();
  const { remote } = useRemoteClient();
  const [listTab, setTab] = useState<SidebarTab>('active');
  const tab = allThreads ? 'threads' : listTab;
  const { search, setSearch, filter, query, results } = useChatSearch();
  const toaster = useToast();
  const folds = useSidebarFolds();
  const [menu, setMenu] = useState<OpenMenu | null>(null);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [projectMenu, setProjectMenu] = useState<OpenProjectMenu | null>(null);
  const [renamingProjectId, setRenamingProjectId] = useState<string | null>(null);
  const projectActions = useProjectActions(toaster, folds.open, onSelect);
  const listRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  const older = useOlderChats(conversations.data);
  const all = older.chats;
  const alerting = useAlertingChats();
  const actions = useChatActions({
    toaster,
    projects: projectList,
    selectedId,
    nextChatId: (excluding) =>
      all.find(
        (chat) =>
          chat.id !== excluding &&
          !chat.archivedAt &&
          !actions.deleting.has(chat.id) &&
          inChatLists(chat),
      )?.id ?? null,
    onSelect,
    onNew,
    onLeave,
  });
  const everyChat = leavingDeletedParents(all, actions.deleting);
  const chats = everyChat.filter(inChatLists);
  const searching = query !== '' || isFiltering(filter);
  const hasCloudChats = useHasCloudChats(false);
  const hasCloudMatches = useHasCloudChats(tab !== 'active', searching ? search : '');
  const hits = (results.data ?? []).filter(inChatLists);
  const found = query !== '' ? leavingDeletedParents(hits, actions.deleting) : chats;
  const visible = found.filter(
    (chat) => matchesFilter(filter, chat.category) && matchesTeammate(filter, chat.teammate),
  );
  const byId = new Map([...chats, ...visible].map((chat) => [chat.id, chat]));
  const activeCount = chats.filter((chat) => !chat.archivedAt).length;
  const waiting = attention(everyChat, selectedIds, alerting);

  const projectAdded = async (project: Project) => {
    folds.open(project.id);
    toaster.show({ text: `Added camp ${project.name}. Start a chat in it.` });
    onNewInProject(project.id);
    await client.invalidateQueries({ queryKey: projectKeys.all });
  };
  const { adder, newCampFor, addProject } = useNewCampMove(actions.move, (project) => {
    void projectAdded(project);
  });

  const openChat = (id: string) => {
    onSelect(id);
    layout?.closeDrawer();
  };

  const focusedChat = useFocusedChat(listRef);
  const keptOpen = focusedChat ? [...selectedIds, focusedChat] : selectedIds;
  const { groups: grouped, camps } = campView(activeGroups(visible, projectList), {
    openIds: keptOpen,
    doneShown: (projectId) => searching || !folds.isOpen(campDoneKey(projectId)),
  });
  const shownById = campRows(camps);
  useRowFocus(listRef, visible.map((chat) => `${chat.id}:${chat.projectIds[0] ?? ''}`).join());
  const projectById = new Map(projectList.map((project) => [project.id, project]));
  const allProjectIds = projectList.map((project) => project.id);
  const withChats = projectsWithChats(activeGroups(chats, projectList).groups);
  const dnd = useSidebarDnd({
    layout: chatLayout(grouped),
    projectIds: allProjectIds.filter((id) => withChats.has(id)),
    chatTitle: (id) => byId.get(id)?.title ?? 'Chat',
    updatedAt: (id) => byId.get(id)?.updatedAt ?? '',
    projectName: (id) => projectById.get(id)?.name ?? 'the camp',
    onChatDrop: (drop) => {
      const chat = byId.get(drop.chatId);
      const group = groupOf(drop.to);
      if (chat) actions.drop(chat, group === NO_PROJECT ? null : group, drop.order);
    },
    onProjectsDrop: (shown) => projectActions.reorder(mergedOrder(allProjectIds, shown)),
    onHold: (chatId, point) => {
      const row = listRef.current?.querySelector<HTMLElement>(`[data-chat="${chatId}"]`);
      if (row) setMenu({ chatId, anchor: anchorFor(row, point) });
    },
  });
  const over = dnd.overGroup;
  const overFolded = over !== null && over !== NO_PROJECT && !folds.isOpen(over);
  const openFold = folds.open;
  const canDrag = tab === 'active' && !searching;

  useEffect(() => {
    if (!over || !overFolded) return;
    const timer = setTimeout(() => openFold(over), HOVER_OPEN_MS);
    return () => clearTimeout(timer);
  }, [over, overFolded, openFold]);

  const reveal = layout?.reveal;
  const closeDrawer = layout?.closeDrawer;
  const selectedCamp = selectedId
    ? (byId.get(selectedId)?.projectIds[0] ??
      projectList.find((project) => project.campConversationId === selectedId)?.id)
    : undefined;
  const newCamp = selectedCamp && projectById.has(selectedCamp) ? selectedCamp : null;
  const startNew = useStableCallback(() => {
    onNewThread(newCamp);
    closeDrawer?.();
  });
  useSidebarShortcuts({ reveal, startNew, searchRef });
  useChatNumberKeys(listRef, onOpenByNumber);
  const heldNumbers = useHeldChatNumbers(listRef);

  const focusBack = menu?.anchor.focusBack ?? null;
  const closeMenu = useCallback(() => {
    setMenu(null);
    focusBack?.focus();
  }, [focusBack]);

  const projectFocusBack = projectMenu?.anchor.focusBack ?? null;
  const closeProjectMenu = useCallback(() => {
    setProjectMenu(null);
    projectFocusBack?.focus();
  }, [projectFocusBack]);

  const changeTab = (next: SidebarTab) => {
    onAllThreads(next === 'threads');
    if (next !== 'threads') setTab(next);
    setRenamingId(null);
  };

  const handleOpen = useStableCallback((id: string) => {
    const chat = byId.get(id);
    if (query !== '' && chat?.match && chat.sessionType !== 'terminal') {
      requestMessageJump(id, chat.match);
    }
    openChat(id);
  });
  const handleOpenBeside = useStableCallback((id: string) => {
    onOpenBeside?.(id);
    layout?.closeDrawer();
  });
  const handleMenu = useStableCallback(
    (chatId: string, element: HTMLElement, point: Point | null) =>
      setMenu({ chatId, anchor: anchorFor(element, point) }),
  );
  const handleRename = useStableCallback((chat: ConversationSummary, title: string | null) => {
    setRenamingId(null);
    if (title) actions.rename(chat, title);
  });
  const prepareChat = useStableCallback((id: string) => {
    const key = queryKeys.conversation(id);
    void client
      .prefetchQuery({ queryKey: key, queryFn: () => api.getConversation(id), staleTime: 5_000 })
      .then(() => {
        const running = activeRuns(client.getQueryData<ConversationDetail>(key));
        warmRunStreams(
          client,
          id,
          running.map((run) => run.id),
        );
      });
  });
  const handleRestore = useStableCallback((chat: ConversationSummary) =>
    actions.archive(chat, false),
  );
  const handleDelete = useStableCallback((chat: ConversationSummary) => actions.remove(chat));

  const campHomeIds = new Set(
    projectList.flatMap((project) =>
      project.campConversationId ? [project.campConversationId] : [],
    ),
  );
  const renderRow = (
    chat: ConversationSummary,
    sortable: boolean,
    index: number,
    nested = false,
  ) => (
    <ChatRow
      key={chat.id}
      chat={chat}
      selected={selectedIds.includes(chat.id)}
      renaming={chat.id === renamingId}
      sortable={sortable}
      settling={dnd.busy}
      flash={chat.id === actions.flashId}
      index={index}
      nested={nested}
      parentShown={searching || tab !== 'active'}
      campHome={campHomeIds.has(chat.id)}
      leader={leaderOfChat(leaders, chat)}
      onOpen={handleOpen}
      onOpenBeside={onOpenBeside ? handleOpenBeside : undefined}
      onPrepare={prepareChat}
      onMenu={handleMenu}
      onRename={handleRename}
      onRestore={handleRestore}
      onDelete={handleDelete}
    />
  );

  const rowsIn = (container: string) =>
    (dnd.layout[container] ?? []).flatMap((id) => {
      const chat = shownById.get(id) ?? byId.get(id);
      return chat ? [chat] : [];
    });

  const renderRows = (
    id: string,
    rows: readonly ConversationSummary[],
    {
      sortable,
      enabled,
      nested,
    }: { sortable: boolean; enabled: boolean; nested?: ReadonlySet<string> },
  ) => (
    <ChatRows
      key={id}
      id={id}
      chats={rows}
      sortable={sortable}
      renderRow={(chat, index) =>
        renderRow(chat, canDrag && enabled, index, nested?.has(chat.id) ?? false)
      }
    />
  );

  const activeChat = dnd.active?.type === 'chat' ? (byId.get(dnd.active.chatId) ?? null) : null;
  const draggedProject =
    dnd.active?.type === 'project' ? projectById.get(dnd.active.projectId) : undefined;
  const activeProject = draggedProject
    ? {
        project: draggedProject,
        count:
          rowsIn(pinnedIn(draggedProject.id)).length + rowsIn(listIn(draggedProject.id)).length,
      }
    : null;
  const menuChat = menu ? byId.get(menu.chatId) : undefined;
  const menuProject = projectList.find((project) => project.id === projectMenu?.projectId);

  return (
    <nav className="side" aria-label="Camps" inert={layout?.hidden}>
      <div className="side-in">
        <div className="side-top">
          <b>Camps</b>
          <AddProjectButton allowed={adder.allowed} onAdd={addProject} />
          <SessionsButton />
          <SidebarCollapseButton />
        </div>
        <NewThreadButton onNew={startNew} />
        <SearchBox value={search} inputRef={searchRef} onChange={setSearch} />
        <TeammateFilter search={search} onSearch={setSearch} />
        <SidebarTabs
          tab={tab === 'threads' ? 'active' : tab}
          activeCount={activeCount}
          historyCount={chats.length - activeCount}
          activeNeedsInput={waiting.count > 0}
          onTab={changeTab}
        />
        <AttentionCard
          waiting={waiting}
          onJump={(chat) => {
            changeTab('active');
            openChat(chat.id);
            scrollToChatApproval(chat);
          }}
        />
        {conversations.isError && !isConnectionLoss(conversations.error) && (
          <p className="side-note" role="alert">
            {conversations.error.message}
          </p>
        )}
        <SidebarDndContext dnd={dnd} chat={activeChat} project={activeProject}>
          <ChatNumbers.Provider value={heldNumbers}>
            <div
              ref={listRef}
              id={LIST_PANEL_ID}
              role="tabpanel"
              aria-label={PANEL_LABELS[tab === 'threads' ? 'active' : tab]}
              className={`list${dnd.active ? ' dragging' : ''}`}
              data-projection={dnd.shift ?? undefined}
              aria-busy={searching && results.isFetching}
            >
              <div key={tab} className="list-in">
                {(tab === 'active' || tab === 'threads') && !searching && (
                  <LookoutRow
                    open={tab === 'threads'}
                    onOpen={() => onAllThreads(tab !== 'threads')}
                  />
                )}
                {tab !== 'threads' && (
                  <CloudChatRows
                    archived={tab !== 'active'}
                    search={searching ? search : ''}
                    folds={folds}
                  />
                )}
                {tab === 'threads' || tab === 'active' ? (
                  <ActiveChats
                    search={search}
                    searching={searching}
                    canDrag={canDrag}
                    hasChats={chats.length > 0}
                    hasCloudChats={hasCloudChats}
                    hasCloudMatches={hasCloudMatches}
                    projectById={projectById}
                    dnd={dnd}
                    folds={folds}
                    renamingProjectId={renamingProjectId}
                    rowsIn={rowsIn}
                    camps={camps}
                    leaders={leaders.byCamp}
                    openIds={selectedIds}
                    onToggleDone={(projectId) => folds.toggle(campDoneKey(projectId))}
                    onOpenCamp={(project) => projectActions.openCamp(project)}
                    onOpenChat={openChat}
                    renderRows={renderRows}
                    onNewInProject={onNewInProject}
                    onProjectMenu={(projectId, element) =>
                      setProjectMenu({ projectId, anchor: anchorFor(element, null) })
                    }
                    onProjectRename={(project, name) => {
                      setRenamingProjectId(null);
                      if (name) projectActions.rename(project, name);
                    }}
                  />
                ) : (
                  <HistoryChats
                    chats={visible}
                    search={searching ? search.trim() : null}
                    hasCloudMatches={hasCloudMatches}
                    folds={folds}
                    renderRow={renderRow}
                  />
                )}
                {older.hasMore && !searching && tab !== 'threads' && (
                  <OlderChatsMore
                    loading={older.loading}
                    failed={older.failed}
                    onMore={older.more}
                  />
                )}
              </div>
            </div>
          </ChatNumbers.Provider>
        </SidebarDndContext>
        <ToastHost toaster={toaster} />
      </div>
      <SidebarResizer />
      {menu && menuChat && (
        <ChatRowMenu
          chat={menuChat}
          anchor={menu.anchor}
          chats={chats}
          projects={projectList}
          actions={actions}
          folderActions={newCampFor(menuChat)}
          onClose={closeMenu}
          onRename={() => setRenamingId(menuChat.id)}
          onOpenBeside={
            onOpenBeside && !menuChat.archivedAt && !selectedIds.includes(menuChat.id)
              ? () => handleOpenBeside(menuChat.id)
              : null
          }
        />
      )}
      {projectMenu && menuProject && (
        <ProjectMenu
          project={menuProject}
          anchor={projectMenu.anchor}
          onClose={closeProjectMenu}
          onNewThread={() => onNewInProject(menuProject.id)}
          onOpenCamp={() => projectActions.openCamp(menuProject)}
          leader={leaders.byCamp.get(menuProject.id) ?? null}
          sparks={sparks}
          sparksState={sparksState}
          remote={remote}
          onLead={(teammateId) => projectActions.lead(menuProject, teammateId)}
          onRename={() => setRenamingProjectId(menuProject.id)}
          onRemove={() => projectActions.remove(menuProject)}
        />
      )}
      {adder.flow}
    </nav>
  );
});
