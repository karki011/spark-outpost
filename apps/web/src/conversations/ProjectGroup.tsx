import { useContext, type ReactNode } from 'react';
import { useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { shownChatTitle, type Project, type TeammateTag } from '@spark-outpost/contracts';
import { ledByText } from '../projects/camp-leaders.ts';
import { TeammateFace } from '../teammates/TeammateFace.tsx';
import { ChevronIcon, FolderIcon, DotsIcon, GripIcon, PlusIcon } from '../ui/icons.tsx';
import { Keys } from '../ui/Keys.tsx';
import { MAC } from '../ui/shortcuts.ts';
import { StatusMark } from '../ui/status-marks.tsx';
import { RenameInput } from './RenameInput.tsx';
import { ChatNumbers } from './chat-number-keys.ts';
import type { BusyChat } from './row-mark.ts';
import { liveThreadsText } from './thread-parents.ts';
import { useBusyFocus } from './use-busy-focus.ts';
import { useSortableMotion } from './use-sortable-motion.ts';
import { chatCountLabel } from './thread-tree.ts';
import { pointerStart, projectDragId } from './sidebar-dnd-geometry.ts';
import { spokenName } from './spoken-name.ts';

interface ProjectGroupProps {
  project: Project;
  count: number;
  leader?: TeammateTag | null;
  rollUp: string;
  busy: readonly BusyChat[];
  open: boolean;
  over: boolean;
  landed: boolean;
  sortable: boolean;
  renaming: boolean;
  onToggle: () => void;
  onNewThread: () => void;
  onOpenChat: (id: string) => void;
  onMenu: (element: HTMLElement) => void;
  onRename: (name: string | null) => void;
  children: ReactNode;
}

const BUSY_WORDS = { needs: 'Needs you', working: 'Working' };

function busyWords({ mark, threads }: BusyChat): string {
  const counts = threads ? liveThreadsText(threads) : null;
  if (counts === null) return BUSY_WORDS[mark];
  return threads?.working === 0 ? counts : `${BUSY_WORDS[mark]} · ${counts}`;
}

export function ProjectGroup({
  project,
  count,
  leader = null,
  rollUp,
  busy,
  open,
  over,
  landed,
  sortable,
  renaming,
  onToggle,
  onNewThread,
  onOpenChat,
  onMenu,
  onRename,
  children,
}: ProjectGroupProps) {
  const bodyId = `pbody-${project.id}`;
  const ledBy = leader ? ledByText(leader.name) : '';
  const facts = [ledBy, rollUp].filter(Boolean);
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
            <FolderIcon />
            <span className="nm">
              <RenameInput title={project.name} label="Camp name" onDone={onRename} />
            </span>
          </div>
        ) : (
          <button
            ref={headRef}
            type="button"
            className="proj-head"
            aria-label={spokenName([project.name, ledBy, rollUp, chatCountLabel(count)])}
            aria-expanded={open}
            aria-controls={bodyId}
            title={[project.displayPath, ...facts].join('\n')}
            onClick={onToggle}
            {...pointerListeners}
          >
            <ChevronIcon />
            <FolderIcon />
            <span className="proj-text">
              <span className="nm">{project.name}</span>
              {facts.length > 0 && (
                <span className="proj-roll" title={facts.join(' · ')}>
                  {leader && (
                    <span className="proj-lead">
                      <TeammateFace face={leader.face} size={14} />
                      {ledBy}
                    </span>
                  )}
                  {leader && rollUp && ' · '}
                  {rollUp}
                </span>
              )}
            </span>
            <span className="c" aria-hidden="true">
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
                aria-label={`Move camp ${project.name}`}
              >
                <GripIcon />
              </button>
            )}
            <button
              type="button"
              className="icon-btn"
              aria-label={`New chat in ${project.name}`}
              title={`New chat in ${project.name}`}
              onClick={onNewThread}
            >
              <PlusIcon />
            </button>
            <button
              type="button"
              className="icon-btn"
              aria-label={`Options for camp ${project.name}`}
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
          aria-label={`Busy threads in ${project.name}`}
          onFocus={onFocus}
          onBlur={onBlur}
        >
          {busy.map((entry) => (
            <li key={entry.chat.id}>
              <button
                type="button"
                className={entry.mark === 'needs' ? 'pbusy-row needs' : 'pbusy-row'}
                data-busy-chat={entry.chat.id}
                title={`${shownChatTitle(entry.chat.title)} · ${busyWords(entry)}`}
                onClick={() => onOpenChat(entry.chat.id)}
              >
                <StatusMark kind={entry.mark} />
                <span className="tt">{shownChatTitle(entry.chat.title)}</span>
                <span className="sr-only">, {busyWords(entry)}</span>
                <BusyNumber number={numbers?.get(entry.chat.id)} />
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="pbody" id={bodyId} inert={!open}>
        <div>
          <ChatNumbers.Provider value={open ? numbers : null}>{children}</ChatNumbers.Provider>
        </div>
      </div>
    </div>
  );
}

function BusyNumber({ number }: { number: number | undefined }) {
  if (number === undefined) return null;
  return <Keys keys={[MAC ? '⌘' : 'Ctrl', String(number)]} className="key-hint row-number" />;
}
