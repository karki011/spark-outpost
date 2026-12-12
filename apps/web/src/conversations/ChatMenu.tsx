import { useState, type KeyboardEvent, type ReactNode } from 'react';
import type { ConversationSummary, Project } from '@spark-outpost/contracts';
import {
  ArchiveIcon,
  ArrowDownIcon,
  ArrowUpIcon,
  BackIcon,
  ChevronIcon,
  CopyIcon,
  MoveIcon,
  PenIcon,
  PinIcon,
  RestoreIcon,
  SparkleIcon,
  TrashIcon,
  UnpinIcon,
} from '../ui/icons.tsx';
import { SplitViewIcon } from '../browser/BrowserIcons.tsx';
import type { PickerAction } from '../ui/ChoicePicker.tsx';
import { CampMoveItems, MOVE_TO_CAMP } from './CampMoveItems.tsx';
import { MenuItem as Item, MenuShell, type MenuAnchor } from './MenuShell.tsx';

type Page = 'main' | 'move';

export interface ChatMenuActions {
  onRename: () => void;
  onAutoTitle: (on: boolean) => void;
  onPin: () => void;
  onCopyLink: () => void;
  onMove: (projectId: string | null) => void;
  onArchive: (archived: boolean) => void;
  onDelete: () => void;
}

interface ChatMenuProps extends ChatMenuActions {
  onMoveUp?: (() => void) | null;
  onMoveDown?: (() => void) | null;
  onOpenBeside?: (() => void) | null;
  chat: ConversationSummary;
  anchor: MenuAnchor;
  projects: readonly Project[];
  folderActions?: readonly PickerAction[];
  onClose: () => void;
}

export function ChatMenu({
  chat,
  anchor,
  projects,
  folderActions = [],
  onClose,
  onMoveUp,
  onMoveDown,
  onOpenBeside = null,
  ...actions
}: ChatMenuProps) {
  const [page, setPage] = useState<Page>('main');
  const [confirming, setConfirming] = useState(false);
  const archived = chat.archivedAt !== null;
  const primary = chat.projectIds[0] ?? null;
  const autoTitles = chat.titleSource !== 'user';

  const run = (action: () => void) => () => {
    onClose();
    action();
  };

  const onKey = (event: KeyboardEvent<HTMLDivElement>) => {
    if (page !== 'main' && (event.key === 'Escape' || event.key === 'ArrowLeft')) {
      event.preventDefault();
      event.stopPropagation();
      setPage('main');
      return true;
    }
    const submenu = (document.activeElement as HTMLElement | null)?.dataset.submenu;
    if (event.key === 'ArrowRight' && page === 'main' && submenu !== undefined) {
      event.preventDefault();
      setPage('move');
      return true;
    }
    return false;
  };

  const mainItems = (
    <>
      {onOpenBeside && (
        <Item icon={<SplitViewIcon />} label="Open in split" onSelect={run(onOpenBeside)} />
      )}
      <Item icon={<PenIcon />} label="Rename" onSelect={run(actions.onRename)} />
      <Item
        icon={<SparkleIcon />}
        label={autoTitles ? 'Stop auto-renaming this chat' : 'Resume auto titles'}
        onSelect={run(() => actions.onAutoTitle(!autoTitles))}
      />
      <Item
        icon={chat.pinnedAt ? <UnpinIcon /> : <PinIcon />}
        label={chat.pinnedAt ? 'Unpin' : 'Pin'}
        onSelect={run(actions.onPin)}
      />
      {onMoveUp !== undefined && (
        <>
          <Item
            icon={<ArrowUpIcon />}
            label="Move up"
            disabled={!onMoveUp}
            onSelect={run(() => onMoveUp?.())}
          />
          <Item
            icon={<ArrowDownIcon />}
            label="Move down"
            disabled={!onMoveDown}
            onSelect={run(() => onMoveDown?.())}
          />
        </>
      )}
      {!archived && (
        <button
          type="button"
          role="menuitem"
          aria-haspopup="menu"
          data-submenu=""
          onClick={() => setPage('move')}
        >
          <MoveIcon />
          <span>{MOVE_TO_CAMP}</span>
          <span className="sub-chev">
            <ChevronIcon />
          </span>
        </button>
      )}
      <Item icon={<CopyIcon />} label="Copy chat link" onSelect={run(actions.onCopyLink)} />
      <hr />
      {archived ? (
        <Item
          icon={<RestoreIcon />}
          label="Unarchive"
          onSelect={run(() => actions.onArchive(false))}
        />
      ) : (
        <Item
          icon={<ArchiveIcon />}
          label="Archive"
          onSelect={run(() => actions.onArchive(true))}
        />
      )}
      <Item
        icon={<TrashIcon />}
        label={confirming ? 'Confirm delete' : 'Delete'}
        danger
        onSelect={confirming ? run(actions.onDelete) : () => setConfirming(true)}
      />
    </>
  );

  const moveItems = (
    <>
      <button type="button" role="menuitem" className="back" onClick={() => setPage('main')}>
        <BackIcon />
        <span>{MOVE_TO_CAMP}</span>
      </button>
      <hr />
      <CampMoveItems
        projects={projects}
        current={primary}
        newCamp={folderActions.map((action) => ({ ...action, onSelect: run(action.onSelect) }))}
        onMove={(projectId) => run(() => actions.onMove(projectId))()}
      />
    </>
  );

  const labels: Record<Page, string> = {
    main: `Options for ${chat.title}`,
    move: MOVE_TO_CAMP,
  };
  const pages: Record<Page, ReactNode> = {
    main: mainItems,
    move: moveItems,
  };

  return (
    <MenuShell anchor={anchor} label={labels[page]} page={page} onClose={onClose} onKey={onKey}>
      {pages[page]}
    </MenuShell>
  );
}
