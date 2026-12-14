import type { MemoryNote } from '@spark-outpost/contracts';
import { MemoryReceipt } from '../../memory/MemoryReceipt.tsx';

interface MemoryNoteLinesProps {
  notes: readonly MemoryNote[] | undefined;
  conversationId: string;
}

export function MemoryNoteLines({ notes, conversationId }: MemoryNoteLinesProps) {
  return notes?.map((note) => (
    <MemoryReceipt key={note.operationId} receipt={note} conversationId={conversationId} />
  ));
}
