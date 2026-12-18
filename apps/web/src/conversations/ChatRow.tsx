import {
  memo,
  useCallback,
  useContext,
  useEffect,
  useId,
  useRef,
  type MouseEvent,
  type PointerEvent,
} from 'react';
import { motion } from 'motion/react';
import { createPortal } from 'react-dom';
import { useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import {
  archivedInactiveLine,
  categoryLabel,
  shownChatTitle,
  type ConversationSummary,
  type TeammateTag,
} from '@spark-outpost/contracts';
import { ledByText } from '../projects/camp-leaders.ts';
import { DotsIcon, GripIcon, PinIcon } from '../ui/icons.tsx';
import { Keys } from '../ui/Keys.tsx';
import { MAC } from '../ui/shortcuts.ts';
import { StatusMark } from '../ui/status-marks.tsx';
import { useClockText } from '../ui/use-clock-text.ts';
import { ChatNumbers } from './chat-number-keys.ts';
import { reveal } from '../ui/transitions.tsx';
import { HistoryActions } from './HistoryActions.tsx';
import { MatchSnippet } from './MatchSnippet.tsx';
import { recencyLabel } from './recency.ts';
import { RenameInput } from './RenameInput.tsx';
import { rowFaceState, rowState } from './row-state.ts';
import { campHomeMark, newNote, rowMark, rowStatusText, showsFinishTime } from './row-mark.ts';
import { BLOB_LABELS, chatBlob } from './chat-blob.ts';
import { useChatOnScreen } from './on-screen.ts';
import { RowTitle, useMarquee } from './RowTitle.tsx';
import { useSortableMotion } from './use-sortable-motion.ts';
import { ChatFace } from '../brand/ChatFace.tsx';
import { RowFace } from './RowFace.tsx';
import { pointerStart } from './sidebar-dnd-geometry.ts';
import { spokenName } from './spoken-name.ts';
import { ParentMark } from './ParentMark.tsx';
import { PULL_REQUEST_LABELS, PullRequestMark } from './PullRequestMark.tsx';
import { parentMarkText } from './thread-tree.ts';

interface ChatRowProps {
  chat: ConversationSummary;
  selected: boolean;
  renaming: boolean;
  sortable: boolean;
  settling: boolean;
  flash: boolean;
  index: number;
  nested?: boolean;
  place?: string | undefined;
  parentShown?: boolean;
  campHome?: boolean;
  leader?: TeammateTag | null;
  onOpen: (id: string) => void;
  onOpenBeside?: ((id: string) => void) | undefined;
  onPrepare?: (id: string) => void;
  onMenu: (id: string, element: HTMLElement, point: { x: number; y: number } | null) => void;
  onRename: (chat: ConversationSummary, title: string | null) => void;
  onRestore: (chat: ConversationSummary) => void;
  onPin?: (chat: ConversationSummary) => void;
  onDelete: (chat: ConversationSummary) => void;
}

function useRowStatus(chat: ConversationSummary, open: boolean): string {
  return useClockText(useCallback((now: number) => rowStatusText(chat, open, now), [chat, open]));
}

export const ChatRow = memo(function ChatRow(props: ChatRowProps) {
  const { chat, selected, renaming, sortable, settling, flash } = props;
  const { parentShown = true, campHome = false, nested = false } = props;
  const parentNamed = parentShown || nested;
  const { onOpen, onMenu, onRename } = props;
  const history = chat.archivedAt !== null;
  const draggable = sortable && !renaming && !history;
  const slide = useSortableMotion();
  const {
    setNodeRef,
    setActivatorNodeRef,
    attributes,
    listeners,
    transform,
    transition,
    isDragging,
  } = useSortable({
    id: chat.id,
    data: { type: 'chat', chatId: chat.id, pinned: chat.pinnedAt !== null },
    disabled: !draggable,
    ...slide,
  });
  const marquee = useMarquee(chat.title);
  const number = useContext(ChatNumbers)?.get(chat.id);
  const state = rowState(chat, selected);
  const status = useRowStatus(chat, selected);
  const onScreen = useChatOnScreen(chat.id);
  const blob = chat.parent ? null : chatBlob(chat, onScreen);
  const unseen = blob === 'working' ? null : blob;
  const describedId = useId();
  const markKind = campHome ? campHomeMark(rowMark(chat, state)) : rowMark(chat, state);
  const mark = <StatusMark kind={markKind} />;
  const leader = campHome || !chat.teammate ? (props.leader ?? null) : null;
  const linked = leader ? null : chat.teammate;
  const face =
    (linked ?? leader) ? (
      <span className="st">
        <RowFace chat={chat} leader={leader} state={rowFaceState(chat, state.tone)} />
      </span>
    ) : (
      <ChatFace chatId={chat.id} size="row" />
    );
  const classes = [
    'row',
    `st-${state.tone}`,
    selected ? 'active' : '',
    history ? 'archived' : '',
    isDragging ? 'placeholder' : '',
    flash ? 'flash' : '',
    chat.pinnedAt ? 'pinned' : '',
    nested ? 'nested' : '',
    markKind === 'needs' ? 'needs' : '',
  ].filter(Boolean);
  const pointerListeners = pointerStart(listeners, draggable);
  const prepareTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cancelPrepare = () => {
    if (prepareTimer.current !== null) clearTimeout(prepareTimer.current);
    prepareTimer.current = null;
  };
  const prepare = () => {
    cancelPrepare();
    if (!selected && !renaming && !isDragging && props.onPrepare) {
      prepareTimer.current = setTimeout(() => props.onPrepare?.(chat.id), 150);
    }
  };
  useEffect(() => cancelPrepare, []);

  const openMenuAt = (event: MouseEvent<HTMLElement>) => {
    event.preventDefault();
    if ((event.nativeEvent as globalThis.PointerEvent).pointerType === 'touch') return;
    onMenu(chat.id, event.currentTarget, { x: event.clientX, y: event.clientY });
  };

  const sortProps = {
    ref: setNodeRef,
    style: { transform: CSS.Translate.toString(transform), transition: transition },
  };
  const rowProps = {
    className: classes.join(' '),
    'data-chat': chat.id,
    onContextMenu: renaming ? undefined : openMenuAt,
    onPointerEnter: (event: PointerEvent<HTMLElement>) => {
      if (event.pointerType === 'mouse') {
        marquee.start();
        prepare();
      }
    },
    onPointerLeave: () => {
      marquee.stop();
      cancelPrepare();
    },
  };
  const terminal = chat.sessionType === 'terminal';
  const autoArchived =
    history && chat.autoArchivedDays ? archivedInactiveLine(chat.autoArchivedDays) : null;
  const title = shownChatTitle(chat.title);
  const note = newNote(status, unseen ? BLOB_LABELS[unseen] : null);
  const described = [status, note].filter(Boolean).join('. ') || null;
  const tooltip = [
    title,
    terminal ? 'Terminal session' : null,
    parentShown ? parentMarkText(chat) : null,
    linked ? `with ${linked.name}` : null,
    leader ? ledByText(leader.name) : null,
    chat.titleSource === 'auto' ? 'Renamed by Spark' : null,
    chat.category ? categoryLabel(chat.category) : null,
    status,
    chat.pullRequest ? PULL_REQUEST_LABELS[chat.pullRequest] : null,
    note,
    showsFinishTime(chat, selected) ? null : recencyLabel(chat.updatedAt),
    autoArchived,
  ].filter(Boolean);
  const spoken = spokenName([
    title,
    chat.pullRequest && PULL_REQUEST_LABELS[chat.pullRequest],
    parentNamed && chat.parent ? `thread of ${chat.parent.title}` : null,
    parentNamed && chat.formerParent ? `was part of ${chat.formerParent.title}` : null,
    terminal && 'Terminal session',
    chat.match?.parts.map((part) => part.text).join(''),
    linked && `with ${linked.name}`,
    leader && ledByText(leader.name),
    autoArchived,
  ]);
  const text = (
    <span className="rt">
      <span className="row-title-line">
        <RowTitle
          text={title}
          overflow={marquee.overflow}
          running={marquee.running}
          titleRef={marquee.ref}
        />
        {chat.pullRequest && <PullRequestMark state={chat.pullRequest} />}
      </span>
      {props.place && <small className="session-place">{props.place}</small>}
      {parentShown && <ParentMark chat={chat} />}
      {chat.match && <MatchSnippet match={chat.match} />}
    </span>
  );
  const content = (
    <>
      {renaming ? (
        <div className="row-open">
          {mark}
          {face}
          <span className="rt">
            <RenameInput
              title={chat.title}
              label="Chat name"
              onDone={(title) => onRename(chat, title)}
            />
          </span>
        </div>
      ) : (
        <button
          type="button"
          className="row-open"
          aria-label={spoken}
          aria-current={selected ? 'page' : undefined}
          aria-describedby={described ? describedId : undefined}
          title={tooltip.join(' · ')}
          aria-keyshortcuts={props.onOpenBeside ? 'Alt+Enter' : undefined}
          onClick={(event) => {
            if (event.altKey && props.onOpenBeside) props.onOpenBeside(chat.id);
            else onOpen(chat.id);
          }}
          onKeyDown={(event) => {
            if (event.key !== 'Enter' || !event.altKey || !props.onOpenBeside) return;
            event.preventDefault();
            props.onOpenBeside(chat.id);
          }}
          onFocus={(event) => {
            if (event.currentTarget.matches(':focus-visible')) {
              marquee.start();
              prepare();
            }
          }}
          onBlur={() => {
            marquee.stop();
            cancelPrepare();
          }}
          {...pointerListeners}
        >
          {mark}
          {face}
          {text}
          {number !== undefined && (
            <Keys keys={[MAC ? '⌘' : 'Ctrl', String(number)]} className="key-hint row-number" />
          )}
        </button>
      )}
      {described &&
        !renaming &&
        createPortal(
          <span id={describedId} className="sr-only">
            {described}
          </span>,
          document.body,
        )}
      {history ? (
        <HistoryActions
          title={chat.title}
          onRestore={() => props.onRestore(chat)}
          onDelete={() => props.onDelete(chat)}
        />
      ) : (
        !renaming && (
          <>
            {chat.pinnedAt && (
              <span className="rpin" role="img" aria-label="Pinned">
                <PinIcon />
              </span>
            )}
            {props.onPin && (
              <button
                className="icon-btn quick-pin"
                type="button"
                title={chat.pinnedAt ? 'Unpin' : 'Pin to sidebar'}
                aria-label={(chat.pinnedAt ? 'Unpin ' : 'Pin ') + title}
                onClick={() => props.onPin?.(chat)}
              >
                <PinIcon />
              </button>
            )}
            {draggable && (
              <button
                type="button"
                ref={setActivatorNodeRef}
                className="icon-btn rgrip"
                title="Drag to move"
                {...attributes}
                {...listeners}
                aria-label={`Move ${chat.title}`}
              >
                <GripIcon />
              </button>
            )}
            <button
              type="button"
              className="icon-btn rmenu"
              aria-label={`Options for ${chat.title}`}
              aria-haspopup="menu"
              onClick={(event) => onMenu(chat.id, event.currentTarget, null)}
            >
              <DotsIcon />
            </button>
          </>
        )
      )}
    </>
  );

  return (
    <motion.li
      layout={settling ? false : 'position'}
      layoutDependency={props.index}
      initial={false}
      transition={reveal}
      {...sortProps}
      {...rowProps}
    >
      {content}
    </motion.li>
  );
});
