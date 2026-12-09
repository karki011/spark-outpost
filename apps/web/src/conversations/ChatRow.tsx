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
import { useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import {
  archivedInactiveLine,
  categoryLabel,
  shownChatTitle,
  type ConversationSummary,
} from '@spark-outpost/contracts';
import { DotsIcon, GripIcon, MergedIcon, PinIcon } from '../ui/icons.tsx';
import { Keys } from '../ui/Keys.tsx';
import { MAC } from '../ui/shortcuts.ts';
import { StatusMark } from '../ui/status-marks.tsx';
import { useTooltip } from '../ui/Tooltip.tsx';
import { useClockText } from '../ui/use-clock-text.ts';
import { ChatNumbers } from './chat-number-keys.ts';
import { reveal } from '../ui/transitions.tsx';
import { HistoryActions } from './HistoryActions.tsx';
import { MatchSnippet } from './MatchSnippet.tsx';
import { recencyLabel } from './recency.ts';
import { RenameInput } from './RenameInput.tsx';
import { rowFaceState, rowState } from './row-state.ts';
import { rowMark, rowStatusText } from './row-mark.ts';
import { BLOB_LABELS, chatBlob } from './chat-blob.ts';
import { useChatOnScreen } from './on-screen.ts';
import { RowTitle, useMarquee } from './RowTitle.tsx';
import { useSortableMotion } from './use-sortable-motion.ts';
import { RowFace } from './RowFace.tsx';
import { pointerStart } from './sidebar-dnd-geometry.ts';
import { ParentMark } from './ParentMark.tsx';
import { SubChatCount, SubChatRows, treeKeyDown, type SubChatSlot } from './SubChatRows.tsx';
import { parentMarkText } from './sub-chat-tree.ts';

interface ChatRowProps {
  chat: ConversationSummary;
  selected: boolean;
  renaming: boolean;
  sortable: boolean;
  settling: boolean;
  flash: boolean;
  index: number;
  nested?: boolean;
  tree?: SubChatSlot | undefined;
  onOpen: (id: string) => void;
  onOpenBeside?: ((id: string) => void) | undefined;
  onPrepare?: (id: string) => void;
  onMenu: (id: string, element: HTMLElement, point: { x: number; y: number } | null) => void;
  onRename: (chat: ConversationSummary, title: string | null) => void;
  onRestore: (chat: ConversationSummary) => void;
  onDelete: (chat: ConversationSummary) => void;
}

const MERGED_LABEL = 'Pull request merged';

function MergedMark() {
  const tip = useTooltip(MERGED_LABEL);
  return (
    <>
      <span
        className="row-merged"
        role="img"
        aria-label={MERGED_LABEL}
        title=""
        {...tip.triggerProps}
      >
        <MergedIcon />
      </span>
      {tip.tooltip}
    </>
  );
}

function useRowStatus(chat: ConversationSummary, open: boolean): string {
  return useClockText(useCallback((now: number) => rowStatusText(chat, open, now), [chat, open]));
}

export const ChatRow = memo(function ChatRow(props: ChatRowProps) {
  const { chat, selected, renaming, sortable, settling, flash } = props;
  const { nested = false, tree } = props;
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
  const blob = chat.subChat ? null : chatBlob(chat, onScreen);
  const unseen = blob === 'working' ? null : blob;
  const describedId = useId();
  const markKind = rowMark(chat, state);
  const mark = <StatusMark kind={markKind} />;
  const face = chat.teammate && (
    <span className="st">
      <RowFace chat={chat} state={rowFaceState(chat, state.tone)} />
    </span>
  );
  const classes = [
    'row',
    `st-${state.tone}`,
    selected ? 'active' : '',
    history ? 'archived' : '',
    isDragging ? 'placeholder' : '',
    flash ? 'flash' : '',
    chat.pinnedAt ? 'pinned' : '',
    tree ? 'has-subs' : '',
    markKind === 'needs' && !tree ? 'needs' : '',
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
  const described = unseen ? `New: ${BLOB_LABELS[unseen]}` : null;
  const tooltip = [
    title,
    terminal ? 'Terminal session' : null,
    nested ? null : parentMarkText(chat),
    chat.teammate ? `with ${chat.teammate.name}` : null,
    chat.titleSource === 'auto' ? 'Renamed by Spark' : null,
    chat.category ? categoryLabel(chat.category) : null,
    status,
    tree?.rollUp,
    chat.pullRequestMerged ? MERGED_LABEL : null,
    unseen ? `New: ${BLOB_LABELS[unseen]}` : null,
    recencyLabel(chat.updatedAt),
    autoArchived,
  ].filter(Boolean);
  const text = (
    <span className="rt">
      <span className="row-title-line">
        <RowTitle
          text={title}
          overflow={marquee.overflow}
          running={marquee.running}
          titleRef={marquee.ref}
        />
        {chat.pullRequestMerged && <MergedMark />}
        {!nested && <ParentMark chat={chat} />}
      </span>
      {terminal && <span className="sr-only">, Terminal session</span>}
      {status && <span className="sr-only">, {status}</span>}
      {chat.match && <MatchSnippet match={chat.match} />}
      {tree?.rollUp && (
        <span className="row-roll">
          <span className="sr-only">, sub-chats: </span>
          {tree.rollUp}
        </span>
      )}
      {chat.teammate && <span className="sr-only">with {chat.teammate.name}</span>}
      {autoArchived && <span className="sr-only">, {autoArchived}</span>}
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
          {tree && <SubChatCount count={tree.subs.length} />}
          {number !== undefined && (
            <Keys keys={[MAC ? '⌘' : 'Ctrl', String(number)]} className="key-hint row-number" />
          )}
        </button>
      )}
      {described && !renaming && (
        <span id={describedId} className="sr-only">
          {described}
        </span>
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
      {...(tree
        ? {
            className: `row-tree${isDragging ? ' placeholder' : ''}`,
            onKeyDown: treeKeyDown,
          }
        : rowProps)}
    >
      {tree ? (
        <>
          <div {...rowProps}>{content}</div>
          <SubChatRows parent={chat} slot={tree} />
        </>
      ) : (
        content
      )}
    </motion.li>
  );
});
