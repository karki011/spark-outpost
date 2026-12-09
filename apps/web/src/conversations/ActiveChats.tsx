import { SortableContext } from '@dnd-kit/sortable';
import type { ConversationSummary, Project } from '@spark-outpost/contracts';
import { LooseChats, type RenderRows } from './LooseChats.tsx';
import { ProjectGroup } from './ProjectGroup.tsx';
import { busyChats, rollUp } from './row-mark.ts';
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
  subsOf: (chatId: string) => readonly ConversationSummary[];
  openIds: readonly string[];
  renderRows: RenderRows;
  onOpenChat: (id: string) => void;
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
  subsOf,
  openIds,
  renderRows,
  onOpenChat,
  onNewInProject,
  onProjectMenu,
  onProjectRename,
}: ActiveChatsProps) {
  const over = dnd.overGroup;
  const blocks = dnd.projectIds.flatMap((id) => {
    const project = projectById.get(id);
    if (!project) return [];
    const pinned = rowsIn(pinnedIn(id));
    const rest = rowsIn(listIn(id));
    const chats = [...pinned, ...rest].flatMap((chat) => [chat, ...subsOf(chat.id)]);
    return [{ project, pinned, rest, chats, count: chats.length }];
  });
  const shownBlocks = searching ? blocks.filter((block) => block.count > 0) : blocks;
  const loosePinned = rowsIn(pinnedIn(NO_PROJECT));
  const looseRest = rowsIn(LOOSE);
  const looseCount = loosePinned.length + looseRest.length;
  const nothing = searching && shownBlocks.length === 0 && looseCount === 0 && !hasCloudMatches;
  if (nothing) return <p className="pempty wide">No active chats match “{search.trim()}”.</p>;
  return (
    <>
      <SortableContext
        items={shownBlocks.map((block) => projectDragId(block.project.id))}
        strategy={listSorting}
      >
        {shownBlocks.map(({ project, pinned, rest, chats, count }) => {
          const open = searching || folds.isOpen(project.id) || over === project.id;
          return (
            <ProjectGroup
              key={project.id}
              project={project}
              count={count}
              rollUp={rollUp(chats, openIds)}
              busy={open ? [] : busyChats(chats, openIds)}
              open={open}
              over={over === project.id}
              landed={dnd.landed?.group === project.id}
              sortable={canDrag}
              searching={searching}
              renaming={renamingProjectId === project.id}
              onToggle={() => folds.toggle(project.id)}
              onNewChat={() => onNewInProject(project.id)}
              onOpenChat={onOpenChat}
              onMenu={(element) => onProjectMenu(project.id, element)}
              onRename={(name) => onProjectRename(project, name)}
            >
              {renderRows(pinnedIn(project.id), pinned, { sortable: true, enabled: open })}
              {renderRows(listIn(project.id), rest, { sortable: true, enabled: open })}
            </ProjectGroup>
          );
        })}
      </SortableContext>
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
