import { OnScreenChat } from './on-screen.ts';
import { useContext } from 'react';
import { SortableContext } from '@dnd-kit/sortable';
import type { ConversationSummary, Project, TeammateView } from '@spark-outpost/contracts';
import type { Camp } from './camp-groups.ts';
import { nestCamp } from './camp-nesting.ts';
import { CampDoneFold } from './CampRows.tsx';
import { LooseChats, type RenderRows } from './LooseChats.tsx';
import { ProjectGroup } from './ProjectGroup.tsx';
import { busyChats, keepInSummary, rollUp } from './row-mark.ts';
import { NO_PROJECT, listIn, pinnedIn, LOOSE } from './sidebar-order.ts';
import type { SidebarDnd } from './use-sidebar-dnd.ts';
import type { SidebarFolds } from './use-sidebar-folds.ts';
import { listSorting, projectDragId } from './sidebar-dnd-geometry.ts';

interface ActiveChatsProps {
  search: string;
  searching: boolean;
  canDrag: boolean;
  hasChats: boolean;
  hasCloudChats: boolean;
  hasCloudMatches: boolean;
  projectById: ReadonlyMap<string, Project>;
  dnd: SidebarDnd;
  folds: SidebarFolds;
  renamingProjectId: string | null;
  rowsIn: (container: string) => ConversationSummary[];
  camps: ReadonlyMap<string, Camp>;
  leaders: ReadonlyMap<string, TeammateView>;
  openIds: readonly string[];
  renderRows: RenderRows;
  onOpenChat: (id: string) => void;
  onToggleDone: (projectId: string) => void;
  onNewInProject: (projectId: string) => void;
  onProjectMenu: (projectId: string, element: HTMLElement) => void;
  onProjectRename: (project: Project, name: string | null) => void;
}

export function ActiveChats({
  search,
  searching,
  canDrag,
  hasChats,
  hasCloudChats,
  hasCloudMatches,
  projectById,
  dnd,
  folds,
  renamingProjectId,
  rowsIn,
  camps,
  leaders,
  openIds,
  renderRows,
  onOpenChat,
  onToggleDone,
  onNewInProject,
  onProjectMenu,
  onProjectRename,
}: ActiveChatsProps) {
  const onScreen = useContext(OnScreenChat);
  const expanded = !folds.isOpen('expand:camps');
  const over = dnd.overGroup;
  const blocks = dnd.projectIds.flatMap((id) => {
    const project = projectById.get(id);
    if (!project) return [];
    const camp = camps.get(id) ?? {
      conversation: null,
      threads: [],
      leads: new Set<string>(),
      tucked: 0,
      doneShown: true,
    };
    const { pinned, rest } = nestCamp(
      rowsIn(pinnedIn(id)),
      rowsIn(listIn(id)),
      project.campConversationId,
    );
    const chats = camp.conversation ? [camp.conversation, ...camp.threads] : camp.threads;
    return [{ project, camp, pinned, rest, chats, count: camp.threads.length }];
  });
  const shownBlocks = searching ? blocks.filter((block) => block.chats.length > 0) : blocks;
  const limit = 4;
  const visibleBlocks =
    expanded || searching || dnd.active
      ? shownBlocks
      : shownBlocks.filter(
          (block, i) =>
            i < limit ||
            block.chats.some((chat) => keepInSummary(chat, openIds)) ||
            block.project.id === renamingProjectId,
        );
  const remaining = shownBlocks.length - visibleBlocks.length;
  const loosePinned = rowsIn(pinnedIn(NO_PROJECT));
  const looseRest = rowsIn(LOOSE);
  const looseCount = loosePinned.length + looseRest.length;
  const nothing = searching && shownBlocks.length === 0 && looseCount === 0 && !hasCloudMatches;
  if (nothing) return <p className="pempty wide">No active chats match “{search.trim()}”.</p>;
  return (
    <>
      <SortableContext
        items={visibleBlocks.map((block) => projectDragId(block.project.id))}
        strategy={listSorting}
      >
        {visibleBlocks.map(({ project, camp, pinned, rest, chats, count }) => {
          const open = searching || folds.isOpen(project.id) || over === project.id;
          return (
            <ProjectGroup
              key={project.id}
              project={project}
              count={count}
              leader={leaders.get(project.id) ?? null}
              rollUp={rollUp(camp.threads, onScreen)}
              busy={open ? [] : busyChats(chats, onScreen)}
              open={open}
              over={over === project.id}
              landed={dnd.landed?.group === project.id}
              sortable={canDrag}
              renaming={renamingProjectId === project.id}
              onToggle={() => folds.toggle(project.id)}
              onNewThread={() => onNewInProject(project.id)}
              onOpenChat={onOpenChat}
              onMenu={(element) => onProjectMenu(project.id, element)}
              onRename={(name) => onProjectRename(project, name)}
            >
              {camp.conversation &&
                renderRows(`camp:${project.id}`, [camp.conversation], {
                  sortable: false,
                  enabled: false,
                })}
              {renderRows(pinnedIn(project.id), pinned.rows, {
                sortable: pinned.nested.size === 0,
                enabled: open,
                nested: pinned.nested,
              })}
              {renderRows(listIn(project.id), rest.rows, {
                sortable: rest.nested.size === 0,
                enabled: open,
                nested: rest.nested,
              })}
              {camp.tucked > 0 && (
                <CampDoneFold
                  count={camp.tucked}
                  shown={camp.doneShown}
                  onToggle={() => onToggleDone(project.id)}
                />
              )}
            </ProjectGroup>
          );
        })}
      </SortableContext>
      {!dnd.active && !searching && (remaining > 0 || (expanded && shownBlocks.length > limit)) && (
        <button
          type="button"
          className="btn sm ghost"
          onClick={() => folds.toggle('expand:camps')}
          aria-expanded={expanded}
        >
          {expanded
            ? 'Show fewer camps'
            : remaining === 1
              ? 'Show 1 more camp'
              : 'Show ' + remaining + ' more camps'}
        </button>
      )}
      {(!searching || looseCount > 0) && (
        <LooseChats
          pinned={loosePinned}
          unpinned={looseRest}
          empty={
            blocks.length > 0 || hasCloudChats
              ? null
              : hasChats
                ? 'No active chats. Start one with New chat.'
                : 'No chats yet. Start one with New chat.'
          }
          divided={shownBlocks.length > 0}
          dropHint={blocks.length > 0}
          draggedId={dnd.active?.type === 'chat' ? dnd.active.chatId : null}
          searching={searching}
          over={over === NO_PROJECT}
          folds={folds}
          renderRows={renderRows}
        />
      )}
    </>
  );
}
