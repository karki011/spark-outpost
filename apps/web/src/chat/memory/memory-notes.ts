import type { MemoryNote } from '@spark-outpost/contracts';
import type { TimedTurn } from '../compaction/topic-model.ts';

const NONE: readonly MemoryNote[] = [];

export function notesOfRuns(
  notes: readonly MemoryNote[] | undefined,
  runIds: readonly string[],
): readonly MemoryNote[] {
  if (!notes) return NONE;
  return notes.filter((note) => note.runId !== null && runIds.includes(note.runId));
}

export interface LooseNotes {
  before: Map<string, MemoryNote[]>;
  after: MemoryNote[];
}

export function placeLooseNotes(
  notes: readonly MemoryNote[] | undefined,
  turns: readonly TimedTurn[],
): LooseNotes {
  const before = new Map<string, MemoryNote[]>();
  const after: MemoryNote[] = [];
  const owned = new Set(turns.map((turn) => turn.runId));
  const loose = (notes ?? NONE).filter((note) => note.runId === null || !owned.has(note.runId));
  for (const note of loose.toSorted((a, b) => Date.parse(a.at) - Date.parse(b.at))) {
    const at = Date.parse(note.at);
    const next = turns.find((turn) => Date.parse(turn.at) > at);
    if (next) before.set(next.runId, [...(before.get(next.runId) ?? []), note]);
    else after.push(note);
  }
  return { before, after };
}
