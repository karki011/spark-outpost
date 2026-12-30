import './memory-note.css';
import { useRef } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import type {
  MemoryCommandResult,
  MemoryDestination,
  MemoryUndoResult,
} from '@spark-outpost/contracts';
import { aboutMeKey } from '../api/about-me.ts';
import { queryKeys } from '../api/client.ts';
import { usePaneRemote } from '../phone/use-pane-remote.ts';
import { usePlaceApi } from '../places/PlaceScope.tsx';
import { BookIcon, WarnIcon } from '../ui/icons.tsx';
import { useMinuteClock } from '../ui/use-minute-clock.ts';
import { campBriefingKey } from '../api/camp-memory.ts';
import { createMemoryApi, sparkMemoryKey } from './memory-api.ts';
import {
  fullWords,
  memoryNameOf,
  memoryPlace,
  rememberedWords,
  updatedWords,
} from './memory-words.ts';
import { canOpenMemory, openMemory } from './open-memory.ts';

export type ReceiptFacts = Pick<
  MemoryCommandResult,
  'operationId' | 'outcome' | 'target' | 'undoUntil' | 'undone'
>;

type UndoOutcome = MemoryUndoResult['outcome'];

const UNDO_WORDS: Record<UndoOutcome, string> = {
  undone: 'Not remembered',
  already_undone: 'Not remembered',
  changed: 'Edited since, not removed',
  expired: 'Too old to undo',
  nothing: 'Nothing to undo',
};

const UPDATE_UNDO_WORDS: Record<UndoOutcome, string> = {
  ...UNDO_WORDS,
  undone: 'Change undone',
  already_undone: 'Change undone',
  changed: 'Edited since, not changed back',
};

const STILL_THERE: ReadonlySet<UndoOutcome> = new Set(['changed', 'expired']);

function saved(receipt: ReceiptFacts): boolean {
  return receipt.outcome === 'added' || receipt.outcome === 'updated';
}

function undoLabel(receipt: ReceiptFacts): string {
  const { target } = receipt;
  if (receipt.outcome === 'updated') {
    return target.kind === 'about_me'
      ? 'Undo the change about you'
      : `Undo the change for ${memoryNameOf(target)}`;
  }
  return target.kind === 'about_me'
    ? 'Undo remembering about you'
    : `Undo remembering for ${memoryNameOf(target)}`;
}

function words(receipt: ReceiptFacts): string {
  if (receipt.outcome === 'added') return rememberedWords(receipt.target);
  if (receipt.outcome === 'updated') return updatedWords(receipt.target);
  return receipt.outcome === 'duplicate' ? 'Already remembered' : fullWords(receipt.target);
}

function viewWords(target: MemoryDestination, full: boolean): { text: string; label: string } {
  const place = memoryPlace(target);
  if (!full) return { text: 'View', label: `View ${place}` };
  return target.kind === 'about_me'
    ? { text: 'Open Memory', label: 'Open Memory' }
    : { text: 'Manage', label: `Manage ${place}` };
}

function useUndo(receipt: ReceiptFacts, conversationId: string | null, onDone: () => void) {
  const queryClient = useQueryClient();
  const memoryApi = usePlaceApi(createMemoryApi);
  return useMutation({
    mutationFn: () => memoryApi.undo(receipt.operationId),
    onSuccess: () => {
      const { target } = receipt;
      const lists = [
        ...(target.kind === 'about_me' ? [aboutMeKey] : []),
        ...(target.kind === 'spark' && target.sparkId ? [sparkMemoryKey(target.sparkId)] : []),
        ...(target.kind === 'camp' && target.campId ? [campBriefingKey(target.campId)] : []),
        ...(conversationId ? [queryKeys.conversation(conversationId)] : []),
      ];
      for (const queryKey of lists) void queryClient.invalidateQueries({ queryKey });
      onDone();
    },
  });
}

interface MemoryReceiptProps {
  receipt: ReceiptFacts;
  conversationId: string | null;
}

export function MemoryReceipt({ receipt, conversationId }: MemoryReceiptProps) {
  const note = useRef<HTMLParagraphElement>(null);
  const { remote, session } = usePaneRemote();
  const now = useMinuteClock();
  const undo = useUndo(receipt, conversationId, () => note.current?.focus());
  const canAct = session !== undefined && !remote;
  const settled: UndoOutcome | null = undo.data?.outcome ?? (receipt.undone ? 'undone' : null);
  const undoable =
    canAct &&
    settled === null &&
    saved(receipt) &&
    receipt.undoUntil !== null &&
    Date.parse(receipt.undoUntil) > now;
  const viewable =
    canAct && canOpenMemory(receipt.target) && (settled === null || STILL_THERE.has(settled));
  const full = receipt.outcome === 'full';
  const view = viewWords(receipt.target, full && settled === null);
  const undoWords = receipt.outcome === 'updated' ? UPDATE_UNDO_WORDS : UNDO_WORDS;
  const told = settled ? undoWords[settled] : words(receipt);
  return (
    <p ref={note} className="memory-note" role="status" tabIndex={-1}>
      {full ? <WarnIcon /> : <BookIcon />}
      {settled === null && saved(receipt) ? <b>{told}</b> : <span>{told}</span>}
      {undoable && (
        <button
          type="button"
          className="btn line xs"
          aria-label={undoLabel(receipt)}
          disabled={undo.isPending}
          onClick={() => undo.mutate()}
        >
          Undo
        </button>
      )}
      {viewable && (
        <button
          type="button"
          className="btn line xs"
          aria-label={view.label}
          onClick={() => openMemory(receipt.target)}
        >
          {view.text}
        </button>
      )}
      {undo.error && (
        <span className="memory-note-error" role="alert">
          {undo.error.message}
        </span>
      )}
    </p>
  );
}
