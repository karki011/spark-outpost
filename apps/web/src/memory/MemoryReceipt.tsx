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
import { useRemoteClient } from '../phone/use-remote-client.ts';
import { BookIcon, WarnIcon } from '../ui/icons.tsx';
import { useMinuteClock } from '../ui/use-minute-clock.ts';
import { memoryApi, sparkMemoryKey } from './memory-api.ts';
import { fullWords, rememberedWords, sparkNameOf } from './memory-words.ts';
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

const STILL_THERE: ReadonlySet<UndoOutcome> = new Set(['changed', 'expired']);

function words(receipt: ReceiptFacts): string {
  if (receipt.outcome === 'added') return rememberedWords(receipt.target);
  return receipt.outcome === 'duplicate' ? 'Already remembered' : fullWords(receipt.target);
}

function viewWords(target: MemoryDestination, full: boolean): { text: string; label: string } {
  const place = target.kind === 'about_me' ? 'About me' : `${sparkNameOf(target)}’s memory`;
  if (!full) return { text: 'View', label: `View ${place}` };
  return target.kind === 'about_me'
    ? { text: 'Open Memory', label: 'Open Memory' }
    : { text: 'Manage', label: `Manage ${place}` };
}

function useUndo(receipt: ReceiptFacts, conversationId: string | null, onDone: () => void) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => memoryApi.undo(receipt.operationId),
    onSuccess: () => {
      const { target } = receipt;
      const lists = [
        ...(target.kind === 'about_me' ? [aboutMeKey] : []),
        ...(target.kind === 'spark' && target.sparkId ? [sparkMemoryKey(target.sparkId)] : []),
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
  const { remote, session } = useRemoteClient();
  const now = useMinuteClock();
  const undo = useUndo(receipt, conversationId, () => note.current?.focus());
  const canAct = session !== undefined && !remote;
  const settled: UndoOutcome | null = undo.data?.outcome ?? (receipt.undone ? 'undone' : null);
  const undoable =
    canAct &&
    settled === null &&
    receipt.outcome === 'added' &&
    receipt.undoUntil !== null &&
    Date.parse(receipt.undoUntil) > now;
  const viewable =
    canAct && canOpenMemory(receipt.target) && (settled === null || STILL_THERE.has(settled));
  const full = receipt.outcome === 'full';
  const view = viewWords(receipt.target, full && settled === null);
  const told = settled ? UNDO_WORDS[settled] : words(receipt);
  return (
    <p ref={note} className="memory-note" role="status" tabIndex={-1}>
      {full ? <WarnIcon /> : <BookIcon />}
      {settled === null && receipt.outcome === 'added' ? <b>{told}</b> : <span>{told}</span>}
      {undoable && (
        <button
          type="button"
          className="btn line xs"
          aria-label={
            receipt.target.kind === 'about_me'
              ? 'Undo remembering about you'
              : `Undo remembering for ${sparkNameOf(receipt.target)}`
          }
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
