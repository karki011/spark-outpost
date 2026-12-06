import { z } from 'zod';
import { whereLabel, type LineComment, type LineSelection } from '../drawer/line-selection.ts';

export const diffNoteSchema = z.object({
  id: z.string().min(1),
  repo: z.string().nullable(),
  path: z.string().min(1),
  side: z.enum(['old', 'new']),
  from: z.number().int().positive(),
  to: z.number().int().positive(),
  code: z.string(),
  note: z.string().min(1),
  sent: z.boolean(),
});

export type DiffNote = z.infer<typeof diffNoteSchema>;

export interface NoteFile {
  repo: string | null;
  path: string;
}

export function fileNoteKey(file: { repo?: string | null | undefined; path: string }): string {
  return `${file.repo ?? ''}:${file.path}`;
}

export function addNote(
  notes: readonly DiffNote[],
  id: string,
  file: NoteFile,
  selection: LineSelection,
  note: string,
): DiffNote[] {
  const { side, from, to, text } = selection;
  return [
    ...notes,
    { id, repo: file.repo, path: file.path, side, from, to, code: text, note, sent: false },
  ];
}

export function editNote(notes: readonly DiffNote[], id: string, note: string): DiffNote[] {
  return notes.map((existing) => {
    if (existing.id !== id || existing.note === note) return existing;
    return { ...existing, note, sent: false };
  });
}

export function removeNote(notes: readonly DiffNote[], id: string): DiffNote[] {
  return notes.filter((existing) => existing.id !== id);
}

export function markSent(notes: readonly DiffNote[], ids: readonly string[]): DiffNote[] {
  const sent = new Set(ids);
  return notes.map((existing) =>
    sent.has(existing.id) && !existing.sent ? { ...existing, sent: true } : existing,
  );
}

export function unsentNotes(notes: readonly DiffNote[]): DiffNote[] {
  return notes.filter((existing) => !existing.sent);
}

export function noteWhere(note: DiffNote): string {
  return whereLabel(note.path, note);
}

export function noteComment(note: DiffNote): LineComment {
  return { where: noteWhere(note), text: note.code, note: note.note };
}

export function noteCounts(notes: readonly DiffNote[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const note of notes) {
    const key = fileNoteKey(note);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return counts;
}

export function notesLabel(count: number): string {
  return count === 1 ? '1 note' : `${count} notes`;
}
