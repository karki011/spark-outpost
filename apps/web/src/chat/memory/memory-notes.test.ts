import { describe, expect, it } from 'vitest';
import type { MemoryNote } from '@spark-outpost/contracts';
import { uuid } from '../../sparks-page/spark-test-support.ts';
import { notesOfRuns, placeLooseNotes } from './memory-notes.ts';

function note(n: number, at: string, runId: string | null = null): MemoryNote {
  return {
    operationId: uuid(n),
    runId,
    at,
    outcome: 'added',
    target: { kind: 'about_me' },
    lineId: uuid(100 + n),
    undoUntil: null,
    undone: false,
  };
}

const TURNS = [
  { runId: uuid(51), at: '2026-12-13T10:00:00.000Z' },
  { runId: uuid(52), at: '2026-12-13T11:00:00.000Z' },
];

describe('memory notes in a transcript', () => {
  it('gives a turn the notes its own runs saved', () => {
    const notes = [
      note(1, '2026-12-13T10:01:00.000Z', uuid(51)),
      note(2, '2026-12-13T10:30:00.000Z'),
    ];
    expect(notesOfRuns(notes, [uuid(51)])).toEqual([notes[0]]);
    expect(notesOfRuns(notes, [uuid(52)])).toEqual([]);
    expect(notesOfRuns(undefined, [uuid(51)])).toEqual([]);
  });

  it('places a note saved without a turn before the next turn, by time', () => {
    const early = note(1, '2026-12-13T09:00:00.000Z');
    const between = note(2, '2026-12-13T10:30:00.000Z');
    const late = note(3, '2026-12-13T12:00:00.000Z');
    const placed = placeLooseNotes([late, between, early], TURNS);
    expect(placed.before.get(uuid(51))).toEqual([early]);
    expect(placed.before.get(uuid(52))).toEqual([between]);
    expect(placed.after).toEqual([late]);
  });

  it('leaves a turn’s own notes to the turn and keeps notes of an unknown run', () => {
    const own = note(1, '2026-12-13T10:01:00.000Z', uuid(51));
    const orphan = note(2, '2026-12-13T10:02:00.000Z', uuid(99));
    const placed = placeLooseNotes([own, orphan], TURNS);
    expect(placed.before.get(uuid(52))).toEqual([orphan]);
    expect(placed.after).toEqual([]);
    expect(placeLooseNotes(undefined, TURNS).after).toEqual([]);
  });
});
