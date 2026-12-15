import type { ReactNode } from 'react';
import { useDroppable } from '@dnd-kit/core';
import type { ConversationSummary } from '@spark-outpost/contracts';
import { FoldSection } from './FoldSection.tsx';
import { looseBuckets } from './sidebar-groups.ts';
import { LOOSE_DROP_ID } from './sidebar-dnd-geometry.ts';
import { LOOSE, pinnedIn, NO_PROJECT } from './sidebar-order.ts';
import type { SidebarFolds } from './use-sidebar-folds.ts';

export interface RowsOptions {
  sortable: boolean;
  enabled: boolean;
  nested?: ReadonlySet<string>;
  leads?: ReadonlySet<string>;
}

export type RenderRows = (
  id: string,
  rows: readonly ConversationSummary[],
  options: RowsOptions,
) => ReactNode;

interface LooseChatsProps {
  pinned: readonly ConversationSummary[];
  unpinned: readonly ConversationSummary[];
  empty: string | null;
  divided: boolean;
  dropHint: boolean;
  draggedId: string | null;
  searching: boolean;
  over: boolean;
  folds: SidebarFolds;
  renderRows: RenderRows;
}

const DROP_HINT = 'Drag a chat here to take it out of its camp.';

export function LooseChats({
  pinned,
  unpinned,
  empty,
  divided,
  dropHint,
  draggedId,
  searching,
  over,
  folds,
  renderRows,
}: LooseChatsProps) {
  const count = pinned.length + unpinned.length;
  const leaving =
    draggedId !== null && ![...pinned, ...unpinned].some((chat) => chat.id === draggedId);
  const { setNodeRef } = useDroppable({ id: LOOSE_DROP_ID, data: { type: 'loose' } });
  return (
    <div
      ref={setNodeRef}
      role="group"
      aria-label="Chats"
      className={`cblock${over ? ' over' : ''}`}
    >
      {divided && count > 0 && <hr className="chats-rule" />}
      {count === 0 && empty !== null && <p className="pempty wide">{empty}</p>}
      {count === 0 && dropHint && (
        <p className={leaving ? 'drop-hint on' : 'drop-hint'}>{DROP_HINT}</p>
      )}
      {renderRows(pinnedIn(NO_PROJECT), pinned, { sortable: true, enabled: true })}
      {looseBuckets(unpinned).map((bucket) => {
        const key = `section:chats:${bucket.label}`;
        const open = searching || folds.isOpen(key);
        return (
          <FoldSection
            key={bucket.label}
            label={bucket.label}
            bucket
            open={open}
            onToggle={() => folds.toggle(key)}
          >
            {renderRows(`${LOOSE}:${bucket.label}`, bucket.chats, {
              sortable: false,
              enabled: open,
            })}
          </FoldSection>
        );
      })}
      {count > 0 && dropHint && leaving && <p className="drop-hint on">{DROP_HINT}</p>}
    </div>
  );
}
