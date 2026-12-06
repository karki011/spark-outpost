import { useEffect, useMemo, useState } from 'react';
import type { LineSelection } from '../drawer/line-selection.ts';
import {
  addNote,
  editNote,
  markSent,
  removeNote,
  type DiffNote,
  type NoteFile,
} from './notes-model.ts';
import { loadNotes, saveNotes } from './notes-storage.ts';

export interface DiffNotesState {
  notes: readonly DiffNote[];
  add(file: NoteFile, selection: LineSelection, note: string): void;
  edit(id: string, note: string): void;
  remove(id: string): void;
  markSent(ids: readonly string[]): void;
}

interface Loaded {
  chatId: string;
  notes: readonly DiffNote[];
}

export function useDiffNotes(chatId: string): DiffNotesState {
  const [loaded, setLoaded] = useState<Loaded>(() => ({ chatId, notes: loadNotes(chatId) }));
  if (loaded.chatId !== chatId) setLoaded({ chatId, notes: loadNotes(chatId) });

  useEffect(() => {
    saveNotes(loaded.chatId, loaded.notes);
  }, [loaded]);

  return useMemo(() => {
    const change = (next: (notes: readonly DiffNote[]) => DiffNote[]) =>
      setLoaded((current) => ({ chatId: current.chatId, notes: next(current.notes) }));
    return {
      notes: loaded.notes,
      add: (file, selection, note) =>
        change((current) => addNote(current, crypto.randomUUID(), file, selection, note)),
      edit: (id, note) => change((current) => editNote(current, id, note)),
      remove: (id) => change((current) => removeNote(current, id)),
      markSent: (ids) => change((current) => markSent(current, ids)),
    };
  }, [loaded.notes]);
}
