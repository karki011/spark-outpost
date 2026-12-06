import './diff-notes.css';
import '../../chat/checkpoints/checkpoint-card.css';
import { useRef, useState, type KeyboardEvent } from 'react';
import { NoteForm } from '../../chat/checkpoints/card-parts.tsx';
import { CheckIcon } from '../../ui/icons.tsx';
import { noteWhere, notesLabel, unsentNotes, type DiffNote } from './notes-model.ts';

interface NotesPanelProps {
  id: string;
  notes: readonly DiffNote[];
  onEdit(id: string, note: string): void;
  onRemove(id: string): void;
  onSend(notes: readonly DiffNote[]): void;
}

interface NoteRowProps {
  note: DiffNote;
  editing: boolean;
  editRef(button: HTMLButtonElement | null): void;
  onStart(): void;
  onCancel(): void;
  onSave(text: string): void;
  onRemove(): void;
}

function NoteRow({ note, editing, editRef, onStart, onCancel, onSave, onRemove }: NoteRowProps) {
  const where = noteWhere(note);
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== 'Escape') return;
    event.preventDefault();
    event.stopPropagation();
    onCancel();
  };
  return (
    <li className="dn-note">
      <p className="dn-top">
        <span className="dn-where">{where}</span>
        {note.sent && (
          <span className="dn-sent">
            <CheckIcon />
            In message
          </span>
        )}
      </p>
      {editing ? (
        <div onKeyDown={onKeyDown}>
          <NoteForm
            label="What should change here?"
            initial={note.note}
            submit="Save note"
            busy={false}
            onCancel={onCancel}
            onSubmit={onSave}
          />
        </div>
      ) : (
        <>
          <p className="dn-text">{note.note}</p>
          <div className="dn-acts">
            <button
              ref={editRef}
              type="button"
              className="btn xs line"
              aria-label={`Edit note on ${where}`}
              onClick={onStart}
            >
              Edit
            </button>
            <button
              type="button"
              className="btn xs line"
              aria-label={`${note.sent ? 'Resolve' : 'Delete'} note on ${where}`}
              onClick={onRemove}
            >
              {note.sent ? 'Resolve' : 'Delete'}
            </button>
          </div>
        </>
      )}
    </li>
  );
}

export function NotesPanel({ id, notes, onEdit, onRemove, onSend }: NotesPanelProps) {
  const section = useRef<HTMLElement>(null);
  const refocus = useRef<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [status, setStatus] = useState('');
  const unsent = unsentNotes(notes);

  const stopEditing = (noteId: string) => {
    setEditing(null);
    refocus.current = noteId;
  };
  return (
    <section ref={section} id={id} className="dn" aria-label="Notes" tabIndex={-1}>
      <div className="dn-head">
        <p className="dn-status" role="status">
          {status}
        </p>
        {unsent.length > 0 && (
          <button
            type="button"
            className="btn primary sm"
            onClick={() => {
              section.current?.focus();
              setStatus(`Added ${notesLabel(unsent.length)} to your message. Not sent yet.`);
              onSend(unsent);
            }}
          >
            Add {notesLabel(unsent.length)} to message
          </button>
        )}
      </div>
      <ul className="dn-list">
        {notes.map((note) => (
          <NoteRow
            key={note.id}
            note={note}
            editing={editing === note.id}
            editRef={(button) => {
              if (!button || refocus.current !== note.id) return;
              refocus.current = null;
              button.focus();
            }}
            onStart={() => {
              setStatus('');
              setEditing(note.id);
            }}
            onCancel={() => stopEditing(note.id)}
            onSave={(text) => {
              onEdit(note.id, text);
              stopEditing(note.id);
            }}
            onRemove={() => {
              section.current?.focus();
              setStatus(note.sent ? 'Note resolved.' : 'Note deleted.');
              onRemove(note.id);
            }}
          />
        ))}
      </ul>
    </section>
  );
}
