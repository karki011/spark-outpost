import { useContext, type ReactNode } from 'react';
import { useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { shownChatTitle, type Project } from '@spark-outpost/contracts';
import { ChevronIcon, DotsIcon, GripIcon, PlusIcon } from '../ui/icons.tsx';
import { Keys } from '../ui/Keys.tsx';
import { MAC } from '../ui/shortcuts.ts';
import { StatusMark } from '../ui/status-marks.tsx';
import { RenameInput } from './RenameInput.tsx';
import { ChatNumbers } from './chat-number-keys.ts';
import type { BusyChat } from './row-mark.ts';
import { useBusyFocus } from './use-busy-focus.ts';
import { useSortableMotion } from './use-sortable-motion.ts';
import { pointerStart, projectDragId } from './sidebar-dnd-geometry.ts';

interface ProjectGroupProps {
  project: Project;
  count: number;
  rollUp: string;
  busy: readonly BusyChat[];
  open: boolean;
  over: boolean;
  landed: boolean;
  sortable: boolean;
  searching: boolean;
  renaming: boolean;
  onToggle: () => void;
  onNewChat: () => void;
  onOpenChat: (id: string) => void;
  onMenu: (element: HTMLElement) => void;
  onRename: (name: string | null) => void;
  children: ReactNode;
}

const BUSY_WORDS = { needs: 'Needs you', working: 'Working' };

export function ProjectGroup({
  project,
  count,
  rollUp,
  busy,
  open,
  over,
  landed,
  sortable,
  searching,
  renaming,
  onToggle,
  onNewChat,
  onOpenChat,
  onMenu,
  onRename,
  children,
}: ProjectGroupProps) {
  const bodyId = `pbody-${project.id}`;
  const slide = useSortableMotion();
  const numbers = useContext(ChatNumbers);
  const { listRef, headRef, onFocus, onBlur } = useBusyFocus(busy.map(({ chat }) => chat.id));
  const {
    setNodeRef,
    setActivatorNodeRef,
    attributes,
    listeners,
    transform,
    transition,
    isDragging,
  } = useSortable({
    id: projectDragId(project.id),
    data: { type: 'project', projectId: project.id },
    disabled: { draggable: !sortable || renaming, droppable: false },
    ...slide,
  });
  const draggable = sortable && !renaming;
  const classes = [
    'pblock',
    open ? 'open' : '',
    over ? 'over' : '',
    landed ? 'landed' : '',
    isDragging ? 'placeholder' : '',
  ].filter(Boolean);
  const pointerListeners = pointerStart(listeners, draggable);
  return (
    <div
      ref={setNodeRef}
      className={classes.join(' ')}
      style={{ transform: CSS.Translate.toString(transform), transition: transition }}
      data-project={project.id}
    >
      <div className={`proj${renaming ? ' renaming' : ''}`}>
        {renaming ? (
          <div className="proj-head">
            <ChevronIcon />
            <span className="nm">
              <RenameInput title={project.name} label="Project name" onDone={onRename} />
            </span>
          </div>
        ) : (
          <button
            ref={headRef}
            type="button"
            className="proj-head"
            aria-expanded={open}
            aria-controls={bodyId}
            title={rollUp ? `${project.displayPath}\n${rollUp}` : project.displayPath}
            onClick={onToggle}
            {...pointerListeners}
          >
            <ChevronIcon />
            <span className="proj-text">
              <span className="nm">{project.name}</span>
              {rollUp && (
                <span className="proj-roll">
                  <span className="sr-only">, </span>
                  {rollUp}
                </span>
              )}
            </span>
            <span className="c" aria-label={`${count} ${count === 1 ? 'chat' : 'chats'}`}>
              {count || ''}
            </span>
          </button>
        )}
        {!renaming && (
          <span className="pa">
            {draggable && (
              <button
                type="button"
                ref={setActivatorNodeRef}
                className="icon-btn pgrip"
                title="Drag to reorder"
                {...attributes}
                {...listeners}
                aria-label={`Move project ${project.name}`}
              >
                <GripIcon />
              </button>
            )}
            <button
              type="button"
              className="icon-btn"
              aria-label={`New chat in ${project.name}`}
              title={`New chat in ${project.name}`}
              onClick={onNewChat}
            >
              <PlusIcon />
            </button>
            <button
              type="button"
              className="icon-btn"
              aria-label={`Options for project ${project.name}`}
              aria-haspopup="menu"
              onClick={(event) => onMenu(event.currentTarget)}
            >
              <DotsIcon />
            </button>
          </span>
        )}
      </div>
      {!open && busy.length > 0 && (
        <ul
          ref={listRef}
          className="pbusy"
          aria-label={`Busy chats in ${project.name}`}
          onFocus={onFocus}
          onBlur={onBlur}
        >
          {busy.map(({ chat, mark }) => (
            <li key={chat.id}>
              <button
                type="button"
                className={mark === 'needs' ? 'pbusy-row needs' : 'pbusy-row'}
                data-busy-chat={chat.id}
                title={`${shownChatTitle(chat.title)} · ${BUSY_WORDS[mark]}`}
                onClick={() => onOpenChat(chat.id)}
              >
                <StatusMark kind={mark} />
                <span className="tt">{shownChatTitle(chat.title)}</span>
                <span className="sr-only">, {BUSY_WORDS[mark]}</span>
                <BusyNumber number={numbers?.get(chat.id)} />
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="pbody" id={bodyId} inert={!open}>
        <div>
          {count > 0 ? (
            <ChatNumbers.Provider value={open ? numbers : null}>{children}</ChatNumbers.Provider>
          ) : (
            !searching && (
              <p className="pempty">
                <button type="button" className="pnew" onClick={onNewChat}>
                  <PlusIcon />
                  New chat
                </button>
              </p>
            )
          )}
        </div>
      </div>
    </div>
  );
}

function BusyNumber({ number }: { number: number | undefined }) {
  if (number === undefined) return null;
  return <Keys keys={[MAC ? '⌘' : 'Ctrl', String(number)]} className="key-hint row-number" />;
}
