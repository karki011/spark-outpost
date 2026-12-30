import { Skeleton } from '../ui/loading/Skeleton.tsx';
import '../ui/panel-motion.css';
import './sidebar.css';
import './sidebar-chrome.css';
import './chat-row.css';
import './project-tree.css';
import './chat-menu.css';
import './sidebar-layout.css';
import './workspace-sidebar.css';
import { firstListedChat } from '../app/use-active-chat.ts';
import { useNavigation } from '../app/navigation/navigation-context.ts';
import { FlatSessions, GroupSessions, PinnedChats } from './SidebarSections.tsx';
import { OnScreenChat } from './on-screen.ts';
import { memo, useContext, useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { ConversationSummary } from '@spark-outpost/contracts';
import { usePrepareChat } from './use-prepare-chat.ts';
import { queryKeys, useApi } from '../api/client.ts';
import { QueryWait } from '../ui/loading/QueryWait.tsx';
import { useProjects } from '../chat/project/use-chat-repos.ts';
import { isFiltering, matchesFilter, matchesTeammate } from '../categories/category-filter.ts';
import { scrollToChatApproval } from '../crew/scroll-to-anchor.ts';
import type { RowsOptions } from './LooseChats.tsx';
import { ActiveChats } from './ActiveChats.tsx';
import { ChatRowMenu } from './ChatRowMenu.tsx';
import { anchorFor } from './menu-anchor.ts';
import { useRowMenus } from './use-row-menus.ts';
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
import { activeGroups, pinnedFirst, mergedOrder, projectsWithChats } from './sidebar-groups.ts';
import { NO_PROJECT, PINNED, chatLayout, groupOf, listIn, pinnedIn } from './sidebar-order.ts';
import {
  HistoryButton,
  LIST_PANEL_ID,
  SidebarNavigation,
  type SidebarTab,
} from './SidebarHeader.tsx';
import { useSidebarLayout } from './sidebar-layout.tsx';
import { SidebarResizer } from './SidebarResizer.tsx';
import { ToastHost } from './Toast.tsx';
import { useChatActions } from './use-chat-actions.ts';
import { useNewCampMove } from './use-new-camp-move.ts';
import { useChatSearch } from './use-chat-search.ts';
import { useProjectActions } from './use-project-actions.ts';
import { useFocusedChat } from './use-focused-chat.ts';
import { useRowFocus } from './use-row-focus.ts';
import { useSidebarDnd, type Point } from './use-sidebar-dnd.ts';
import { useSidebarFolds, useSessionGrouping } from './use-sidebar-folds.ts';
import { useSidebarShortcuts } from './use-sidebar-shortcuts.ts';
import { currentRowIds, hiddenThreadIds, threadsNeedingYou } from './thread-parents.ts';
import { leavingDeletedParents } from './thread-tree.ts';
import { asCampThread } from './row-mark.ts';
import { campDoneKey, campFamilyIds, campRows, campView } from './camp-groups.ts';
import { ChatNumbers, useChatNumberKeys, useHeldChatNumbers } from './chat-number-keys.ts';
import { useToast } from './use-toast.ts';
import { useStableCallback } from '../ui/use-stable-callback.ts';
import { requestMessageJump } from '../chat/message-jump.ts';
import { leaderOfChat, useCampLeaders } from '../projects/camp-leaders.ts';
import { useTeammates } from '../teammates/use-teammates.ts';
import { usePaneRemote } from '../phone/use-pane-remote.ts';

const HOVER_OPEN_MS = 550;
const NO_THREADS: ReadonlySet<string> = new Set();
const PANEL_LABELS: Record<'active' | 'history', string> = {
  active: 'Active chats',
  history: 'Archived chats',
};

interface ConversationListProps {
  openIds: readonly string[];
  onSelect: (id: string) => void;
  onOpenByNumber: (id: string) => void;
  onOpenBeside: ((id: string) => void) | null;
  onLeave: (id: string) => boolean | string;
  onNew: () => string;
  onNewInProject: (projectId: string) => void;
  allThreads: boolean;
  onAllThreads: (open: boolean) => void;
}

export const ConversationList = memo(function ConversationList({
  openIds,
  onSelect,
  onOpenByNumber,
  onOpenBeside,
  onLeave,
  onNew,
  onNewInProject,
  allThreads,
  onAllThreads,
}: ConversationListProps) {
  const api = useApi();
  const { search: openCommands, waiting: count } = useNavigation();
  const selectedIds = useContext(OnScreenChat);
  const [group, setGroup] = useSessionGrouping();
  const [filters, setFilters] = useState(false);
  const layout = useSidebarLayout();
  const conversations = useQuery({
    queryKey: queryKeys.conversations,
    queryFn: api.listConversations,
  });
  const projects = useProjects();
  const projectList = projects.data ?? [];
  const leaders = useCampLeaders();
  const { teammates: sparks, state: sparksState } = useTeammates();
  const { remote } = usePaneRemote();
  const [listing, setTab] = useState<SidebarTab>('active');
  const { search, setSearch, filter, query, results } = useChatSearch();
  const toaster = useToast();
  const folds = useSidebarFolds();
  const { menu, setMenu, closeMenu, projectMenu, setProjectMenu, closeProjectMenu } = useRowMenus();
  const [renamingId, setRenamingId] = useState<string | null>(null);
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
    selectedId: openIds[0] ?? null,
    nextChatId: (excluding) =>
      firstListedChat(
        all.filter((chat) => chat.id !== excluding && !actions.deleting.has(chat.id)),
      ),
    onSelect,
    onNew,
    onLeave,
  });
  const everyChat = leavingDeletedParents(all, actions.deleting);
  const chats = everyChat.filter(inChatLists);
  const listQuery = projects.isPending ? projects : query ? results : conversations;
  const searching = query !== '' || isFiltering(filter);
  const everyRow = searching || listing === 'history';
  const hiddenThreads = everyRow ? NO_THREADS : hiddenThreadIds(chats);
  const waitingThreads = threadsNeedingYou(chats);
  const currentIds = everyRow ? selectedIds : currentRowIds(chats, selectedIds);
  const hasCloudChats = useHasCloudChats(false);
  const hasCloudMatches = useHasCloudChats(listing !== 'active', searching ? search : '');
  const hits = (results.data ?? []).filter(inChatLists);
  const found = query !== '' ? leavingDeletedParents(hits, actions.deleting) : chats;
  const visible = found.filter(
    (chat) => matchesFilter(filter, chat.category) && matchesTeammate(filter, chat.teammate),
  );
  const byId = new Map([...chats, ...visible].map((chat) => [chat.id, chat]));
  const family = campFamilyIds(chats, projectList);
  const pinGroup = (chat: ConversationSummary) =>
    family.has(chat.id) ? chat.projectIds[0] : PINNED;
  const globalPin = (chat: ConversationSummary) => !!chat.pinnedAt && pinGroup(chat) === PINNED;
  const pinned = !listQuery.data
    ? []
    : pinnedFirst(visible.filter((chat) => globalPin(chat) && !chat.archivedAt));
  const remaining = visible.filter((chat) => !globalPin(chat));
  const waiting = attention(everyChat, selectedIds, alerting);

  const { adder, newCampFor } = useNewCampMove((chat, id) => {
    folds.open(id);
    actions.move(chat, id);
  });

  const focusedChat = useFocusedChat(listRef);
  const keptOpen = [
    ...currentRowIds(chats, openIds),
    ...waitingThreads.keys(),
    ...(focusedChat ? [focusedChat] : []),
  ];
  const { groups: grouped, camps } = campView(activeGroups(remaining, projectList), {
    openIds: keptOpen,
    hidden: hiddenThreads,
    doneShown: (projectId) => searching || !folds.isOpen(campDoneKey(projectId)),
  });
  const shownById = campRows(camps);
  useRowFocus(
    listRef,
    visible.map((chat) => `${chat.id}:${chat.projectIds[0] ?? ''}:${chat.pinnedAt ?? ''}`).join(),
  );
  const projectById = new Map(projectList.map((project) => [project.id, project]));
  const allProjectIds = projectList.map((project) => project.id);
  const withChats = projectsWithChats(activeGroups(chats, projectList).groups);
  const dnd = useSidebarDnd({
    layout: { ...chatLayout(grouped), [PINNED]: pinned.map((chat) => chat.id) },
    projectIds: allProjectIds.filter((id) => withChats.has(id)),
    chatTitle: (id) => byId.get(id)?.title ?? 'Chat',
    updatedAt: (id) => byId.get(id)?.updatedAt ?? '',
    projectName: (id) => projectById.get(id)?.name ?? 'the camp',
    onChatDrop: (drop) => {
      if (drop.to === PINNED && drop.order) return actions.reorderPinned(drop.order);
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
  const canDrag = listing === 'active' && !searching;

  useEffect(() => {
    if (!over || !overFolded) return;
    const timer = setTimeout(() => openFold(over), HOVER_OPEN_MS);
    return () => clearTimeout(timer);
  }, [over, overFolded, openFold]);

  const closeDrawer = layout?.closeDrawer;
  const startNew = useStableCallback(() => {
    setTab('active');
    setSearch('');
    onNew();
  });
  useSidebarShortcuts(startNew, openCommands);
  useChatNumberKeys(listRef, onOpenByNumber);
  const heldNumbers = useHeldChatNumbers(listRef);

  const changeTab = (next: SidebarTab) => {
    setTab(next);
    if (!filters) setSearch('');
    setRenamingId(null);
  };

  const handleOpen = useStableCallback((id: string) => {
    const chat = byId.get(id);
    if (query !== '' && chat?.match && chat.sessionType !== 'terminal') {
      requestMessageJump(id, chat.match);
    }
    onSelect(id);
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
  const prepareChat = usePrepareChat();
  const handleRestore = useStableCallback((chat: ConversationSummary) =>
    actions.archive(chat, false),
  );
  const handleDelete = useStableCallback((chat: ConversationSummary) => actions.remove(chat));

  const renderRow = (chat: ConversationSummary, sortable: boolean, index: number) => (
    <ChatRow
      key={chat.id}
      chat={chat.projectIds.length && !chat.archivedAt ? asCampThread(chat, index) : chat}
      selected={currentIds.includes(chat.id)}
      viewed={selectedIds.includes(chat.id)}
      threadsNeedYou={waitingThreads.get(chat.id) ?? 0}
      renaming={chat.id === renamingId}
      sortable={sortable}
      settling={dnd.busy}
      flash={chat.id === actions.flashId}
      index={index}
      parentShown={Boolean(chat.parent) || globalPin(chat) || group !== 'camp' || everyRow}
      place={
        group !== 'camp' || globalPin(chat)
          ? projectById.get(chat.projectIds[0] ?? '')?.name
          : undefined
      }
      campHome={projectById.get(chat.projectIds[0] ?? '')?.campConversationId === chat.id}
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
    { sortable, enabled }: RowsOptions,
  ) => (
    <ChatRows
      key={id}
      id={id}
      chats={rows}
      sortable={sortable}
      renderRow={(chat, index) => renderRow(chat, canDrag && enabled, index)}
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
    <nav
      hidden={layout?.available === false}
      className={layout?.peek ? 'side peek' : 'side'}
      aria-label="Camps"
      aria-hidden={layout?.hidden && !layout.peek}
      inert={layout?.hidden && !layout.peek}
    >
      <div className="side-in">
        <SidebarNavigation
          startNew={startNew}
          commands={openCommands}
          allThreads={allThreads}
          count={count}
          onLookout={() => {
            setTab('active');
            setSearch('');
            onAllThreads(true);
            closeDrawer?.();
          }}
          showFilters={filters || listing === 'history'}
          search={search}
          searchRef={searchRef}
          setSearch={setSearch}
          waiting={waiting}
          onJump={(chat) => {
            changeTab('active');
            onSelect(chat.id);
            scrollToChatApproval(chat);
          }}
        />
        <SidebarDndContext dnd={dnd} chat={activeChat} project={activeProject}>
          <ChatNumbers.Provider value={heldNumbers}>
            <div
              ref={listRef}
              id={LIST_PANEL_ID}
              role="region"
              aria-label={PANEL_LABELS[listing]}
              className={`list${dnd.active ? ' dragging' : ''}`}
              data-projection={dnd.shift ?? undefined}
              aria-busy={listQuery.isPending || (searching && results.isFetching)}
            >
              <div key={listing} className="list-in">
                {listing === 'active' && (
                  <>
                    <PinnedChats chats={pinned} enabled={canDrag} renderRow={renderRow} />
                    <GroupSessions
                      value={group}
                      onGroup={setGroup}
                      filtering={filters}
                      onFilter={() => {
                        setFilters(!filters);
                        setSearch('');
                        if (!filters) requestAnimationFrame(() => searchRef.current?.focus());
                      }}
                    />
                  </>
                )}
                <CloudChatRows
                  archived={listing !== 'active'}
                  search={searching ? search : ''}
                  folds={folds}
                />
                {!listQuery.data ? (
                  <QueryWait query={listQuery} what="chat list">
                    <Skeleton label="Loading chat list" shape="list" rows={6} />
                  </QueryWait>
                ) : listing === 'active' ? (
                  group !== 'camp' ? (
                    <FlatSessions
                      keep={keptOpen}
                      searching={searching}
                      group={group}
                      projects={projectById}
                      chats={remaining.filter((chat) => !hiddenThreads.has(chat.id))}
                      search={search}
                      hasOtherRows={
                        pinned.length > 0 || (searching ? hasCloudMatches : hasCloudChats)
                      }
                      folds={folds}
                      renderRow={renderRow}
                    />
                  ) : (
                    <ActiveChats
                      search={search}
                      searching={searching}
                      canDrag={canDrag}
                      hasChats={chats.length > 0}
                      hasCloudChats={hasCloudChats || pinned.length > 0}
                      hasCloudMatches={hasCloudMatches || pinned.length > 0}
                      projectById={projectById}
                      dnd={dnd}
                      folds={folds}
                      renamingProjectId={renamingProjectId}
                      rowsIn={rowsIn}
                      camps={camps}
                      leaders={leaders.byCamp}
                      openIds={keptOpen}
                      waitingThreads={waitingThreads}
                      onToggleDone={(projectId) => folds.toggle(campDoneKey(projectId))}
                      onOpenChat={onSelect}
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
                  )
                ) : (
                  <HistoryChats
                    chats={visible}
                    search={searching ? search.trim() : null}
                    hasCloudMatches={hasCloudMatches}
                    folds={folds}
                    renderRow={renderRow}
                  />
                )}
                {older.hasMore && !searching && (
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
        <HistoryButton
          listing={listing}
          onToggle={() => changeTab(listing === 'history' ? 'active' : 'history')}
        />

        <ToastHost toaster={toaster} />
      </div>
      <SidebarResizer />
      {menu && menuChat && (
        <ChatRowMenu
          chat={menuChat}
          anchor={menu.anchor}
          chats={chats.filter((chat) => pinGroup(chat) === pinGroup(menuChat))}
          projects={projectList}
          actions={actions}
          folderActions={newCampFor(menuChat)}
          onClose={closeMenu}
          onRename={() => setRenamingId(menuChat.id)}
          onOpenBeside={
            onOpenBeside && !menuChat.archivedAt && !openIds.includes(menuChat.id)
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
