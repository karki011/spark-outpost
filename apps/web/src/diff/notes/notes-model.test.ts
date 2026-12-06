// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { LineSelection } from '../drawer/line-selection.ts';
import {
  addNote,
  editNote,
  markSent,
  noteComment,
  noteCounts,
  removeNote,
  unsentNotes,
  type DiffNote,
} from './notes-model.ts';
import { loadNotes, saveNotes } from './notes-storage.ts';
import { useDiffNotes } from './use-diff-notes.ts';

const lines: LineSelection = { side: 'new', from: 43, to: 45, text: 'a\nb\nc' };
const before: LineSelection = { side: 'old', from: 7, to: 7, text: 'old' };
const app = { repo: null, path: 'src/app.ts' };
const cache = { repo: 'r1', path: 'src/cache.go' };

function two(): DiffNote[] {
  return addNote(addNote([], 'n1', app, lines, 'Group these.'), 'n2', cache, before, 'Keep this.');
}

beforeEach(() => localStorage.clear());
afterEach(cleanup);

describe('diff notes', () => {
  it('adds an unsent note with its file, lines and code', () => {
    expect(addNote([], 'n1', app, lines, 'Group these.')).toEqual([
      {
        id: 'n1',
        repo: null,
        path: 'src/app.ts',
        side: 'new',
        from: 43,
        to: 45,
        code: 'a\nb\nc',
        note: 'Group these.',
        sent: false,
      },
    ]);
  });

  it('turns a note into the comment a single line comment produced', () => {
    const [first, second] = two();
    expect(noteComment(first!)).toEqual({
      where: 'src/app.ts, lines 43–45',
      text: 'a\nb\nc',
      note: 'Group these.',
    });
    expect(noteComment(second!).where).toBe('src/cache.go, line 7 before the change');
  });

  it('marks notes sent and lists only the unsent ones', () => {
    const notes = markSent(two(), ['n1']);
    expect(notes.map((note) => note.sent)).toEqual([true, false]);
    expect(unsentNotes(notes).map((note) => note.id)).toEqual(['n2']);
  });

  it('makes a sent note unsent again when its text changes', () => {
    const sent = markSent(two(), ['n1', 'n2']);
    const edited = editNote(sent, 'n1', 'Group only when two share it.');
    expect(edited[0]).toMatchObject({ note: 'Group only when two share it.', sent: false });
    expect(edited[1]?.sent).toBe(true);
    expect(editNote(sent, 'n2', 'Keep this.')[1]?.sent).toBe(true);
  });

  it('deletes an unsent note and resolves a sent one', () => {
    const notes = markSent(two(), ['n2']);
    expect(removeNote(notes, 'n1').map((note) => note.id)).toEqual(['n2']);
    expect(removeNote(notes, 'n2').map((note) => note.id)).toEqual(['n1']);
  });

  it('counts notes per file and repo', () => {
    const notes = addNote(two(), 'n3', app, before, 'And this.');
    expect([...noteCounts(notes)]).toEqual([
      [':src/app.ts', 2],
      ['r1:src/cache.go', 1],
    ]);
  });

  it('keeps notes per chat across a reload', () => {
    saveNotes('chat-a', markSent(two(), ['n1']));
    expect(loadNotes('chat-a')).toEqual(markSent(two(), ['n1']));
    expect(loadNotes('chat-b')).toEqual([]);
    saveNotes('chat-a', []);
    expect(localStorage.length).toBe(0);
  });

  it('ignores stored notes it cannot read', () => {
    localStorage.setItem('spark-outpost.diff-notes.chat-a', '[{"id":"n1"}]');
    expect(loadNotes('chat-a')).toEqual([]);
    localStorage.setItem('spark-outpost.diff-notes.chat-a', 'not json');
    expect(loadNotes('chat-a')).toEqual([]);
  });
});

describe('useDiffNotes', () => {
  it('saves each change and shows them again when the drawer reopens', () => {
    const first = renderHook(() => useDiffNotes('chat-a'));
    act(() => first.result.current.add(app, lines, 'Group these.'));
    act(() => first.result.current.add(cache, before, 'Keep this.'));
    const [kept, dropped] = first.result.current.notes;
    act(() => first.result.current.markSent([kept!.id]));
    act(() => first.result.current.remove(dropped!.id));
    first.unmount();

    const again = renderHook(() => useDiffNotes('chat-a'));
    expect(again.result.current.notes).toEqual([{ ...kept, sent: true }]);
    act(() => again.result.current.edit(kept!.id, 'Group only these.'));
    expect(loadNotes('chat-a')).toEqual([{ ...kept, note: 'Group only these.', sent: false }]);
  });

  it('keeps each chat to its own notes', () => {
    const hook = renderHook(({ chat }) => useDiffNotes(chat), { initialProps: { chat: 'chat-a' } });
    act(() => hook.result.current.add(app, lines, 'Group these.'));
    hook.rerender({ chat: 'chat-b' });
    expect(hook.result.current.notes).toEqual([]);
    hook.rerender({ chat: 'chat-a' });
    expect(hook.result.current.notes).toHaveLength(1);
  });
});
