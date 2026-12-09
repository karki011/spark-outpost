import './sub-chat-rows.css';
import type { KeyboardEvent, ReactNode } from 'react';
import { shownChatTitle, type ConversationSummary } from '@spark-outpost/contracts';
import { StatusMark } from '../ui/status-marks.tsx';
import { ChatRows } from './ChatRows.tsx';
import { subChatCountLabel, subChatRowsId } from './sub-chat-tree.ts';

export interface SubChatSlot {
  subs: readonly ConversationSummary[];
  shown: readonly ConversationSummary[];
  done: number;
  doneShown: boolean;
  rollUp: string;
  onToggleDone: () => void;
  renderRow: (chat: ConversationSummary, index: number) => ReactNode;
}

interface BranchProps {
  parent: ConversationSummary;
  slot: SubChatSlot;
}

export function SubChatCount({ count }: { count: number }) {
  return (
    <span className="sub-count">
      <span aria-hidden="true">{count}</span>
      <span className="sr-only">, {subChatCountLabel(count)}</span>
    </span>
  );
}

export function SubChatRows({ parent, slot }: BranchProps) {
  return (
    <div className="sub-tray">
      <ChatRows
        id={subChatRowsId(parent.id)}
        chats={slot.shown}
        sortable={false}
        nestedLabel={`Sub-chats of ${shownChatTitle(parent.title)}`}
        renderRow={slot.renderRow}
      />
      {slot.done > 0 && (
        <button
          type="button"
          className="sub-done"
          aria-expanded={slot.doneShown}
          onClick={slot.onToggleDone}
        >
          <StatusMark kind="done" />
          <span className="sub-done-count">{slot.done} done</span>
          <span className="sub-done-toggle">{slot.doneShown ? 'Hide' : 'Show'}</span>
        </button>
      )}
    </div>
  );
}

const rowButton = (root: HTMLElement, selector: string): HTMLElement | null =>
  root.querySelector<HTMLElement>(selector);

export function treeKeyDown(event: KeyboardEvent<HTMLElement>): void {
  const left = event.key === 'ArrowLeft';
  if (!left && event.key !== 'ArrowRight') return;
  if (event.altKey || event.metaKey || event.ctrlKey || event.shiftKey) return;
  const target = event.target;
  if (!(target instanceof HTMLElement) || !target.matches('button.row-open')) return;
  const root = event.currentTarget;
  const own = rowButton(root, ':scope > .row > .row-open');
  const onLead = target === own;
  if (onLead === left) return;
  const next = onLead ? rowButton(root, '.sub-rows .row-open') : own;
  if (!next) return;
  event.preventDefault();
  next.focus();
}
