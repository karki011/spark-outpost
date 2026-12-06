import { z } from 'zod';
import { diffNoteSchema, type DiffNote } from './notes-model.ts';

const storedNotesSchema = z.array(diffNoteSchema);

function notesKey(chatId: string): string {
  return `spark-outpost.diff-notes.${chatId}`;
}

export function loadNotes(chatId: string): DiffNote[] {
  try {
    const raw = localStorage.getItem(notesKey(chatId));
    if (!raw) return [];
    const parsed = storedNotesSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : [];
  } catch {
    return [];
  }
}

export function saveNotes(chatId: string, notes: readonly DiffNote[]): void {
  try {
    if (notes.length === 0) localStorage.removeItem(notesKey(chatId));
    else localStorage.setItem(notesKey(chatId), JSON.stringify(notes));
  } catch {
    return;
  }
}
