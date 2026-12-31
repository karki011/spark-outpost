import './history/history.css';
import './learned.css';
import { useId, useRef, useState, type FormEvent } from 'react';
import { MEMORY_LINE_MAX_LENGTH, type MemoryLearnedEntry } from '@spark-outpost/contracts';
import { ApiError } from '../api/client.ts';
import { createMemoryLearningApi } from '../api/memory-learning.ts';
import { usePlaceApi } from '../places/PlaceScope.tsx';
import { notSavedWords } from './suggestions/suggestion-words.ts';
import { PauseIcon, SparkleIcon } from '../ui/icons.tsx';
import { useMinuteClock } from '../ui/use-minute-clock.ts';
import { KEEP_HINT, NOT_SENT_WHILE_OFF, pausedWords, undoProblem } from './learned-words.ts';
import { useKeepLearned, useLearningChange, useUndoLearned } from './use-memory-learning.ts';

interface LearnedLineProps {
  entry: MemoryLearnedEntry;
  sending: boolean;
  onOpenChat: (conversationId: string) => void;
  onGone: (said: string) => void;
}

function Badge({ paused }: { paused: boolean }) {
  return (
    <span className="ml-badge" data-paused={paused || undefined}>
      {paused ? <PauseIcon /> : <SparkleIcon />}
      {paused ? 'Paused' : 'Learned'}
    </span>
  );
}

export function LearnedLine({ entry, sending, onOpenChat, onGone }: LearnedLineProps) {
  const textId = useId();
  const editId = useId();
  const hintId = useId();
  const problemId = useId();
  const [draft, setDraft] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const attempt = useRef<{ text: string; operationId: string } | null>(null);
  const now = useMinuteClock();
  const keep = useKeepLearned();
  const undo = useUndoLearned();
  const remove = useLearningChange(usePlaceApi(createMemoryLearningApi).remove);
  const busy = keep.isPending || undo.isPending || remove.isPending;
  const where = entry.target.kind === 'spark' ? entry.target.name : 'About me';
  const paused = pausedWords(entry);
  const undoable =
    entry.operationId !== null && entry.undoUntil !== null && Date.parse(entry.undoUntil) > now;
  const failed = (error: Error) => setProblem(error.message);

  const save = (text: string) => {
    if (attempt.current?.text !== text) {
      attempt.current = { text, operationId: crypto.randomUUID() };
    }
    const edited = text === entry.text ? null : text;
    keep.mutate(
      { entry, operationId: attempt.current.operationId, text: edited },
      {
        onSuccess: ({ result }) => {
          attempt.current = null;
          const why = notSavedWords(result);
          setProblem(why);
          if (!why) onGone('Saved as your line');
        },
        onError: (error) => {
          if (error instanceof ApiError && error.status === 409) attempt.current = null;
          failed(error);
        },
      },
    );
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (draft?.trim() && !busy) save(draft.trim());
  };
  const takeBack = () => {
    if (!entry.operationId) return;
    undo.mutate(entry.operationId, {
      onSuccess: (result) => {
        const why = undoProblem(result);
        setProblem(why);
        if (!why) onGone('Not remembered');
      },
      onError: failed,
    });
  };

  return (
    <li className="mh-candidate" aria-labelledby={textId}>
      <div className="mh-candidate-head">
        <span className="mh-chip">{where}</span>
        <Badge paused={entry.paused !== null} />
      </div>
      <p id={textId} className="mh-candidate-text">
        {entry.text}
      </p>
      {paused && <p className="mh-line mh-muted">{paused}</p>}
      {!paused && !sending && <p className="mh-line mh-muted">{NOT_SENT_WHILE_OFF}</p>}
      <ul className="mh-evidence" aria-label="What you typed">
        {entry.evidence.map((evidence) => (
          <li key={evidence.messageId}>
            <blockquote>{evidence.quote}</blockquote>
            <button
              type="button"
              className="btn xs line"
              aria-label={`Open chat: ${evidence.title || 'Untitled chat'}`}
              onClick={() => onOpenChat(evidence.conversationId)}
            >
              {evidence.title || 'Untitled chat'}
            </button>
          </li>
        ))}
      </ul>
      {draft === null ? (
        <div className="mh-acts">
          {undoable && (
            <button
              type="button"
              className="btn sm"
              aria-label={`Undo learning: ${entry.text}`}
              disabled={busy}
              onClick={takeBack}
            >
              Undo
            </button>
          )}
          <button
            type="button"
            className="btn sm"
            aria-label={`Edit: ${entry.text}`}
            disabled={busy}
            onClick={() => setDraft(entry.text)}
          >
            Edit
          </button>
          <button
            type="button"
            className="btn sm"
            aria-label={`Remove: ${entry.text}`}
            disabled={busy}
            onClick={() =>
              remove.mutate(entry.id, { onSuccess: () => onGone('Removed'), onError: failed })
            }
          >
            Remove
          </button>
        </div>
      ) : (
        <form className="ml-edit" onSubmit={submit}>
          <label className="mh-sub" htmlFor={editId}>
            Line to save for {where}
          </label>
          <input
            id={editId}
            className="inp"
            autoFocus
            value={draft}
            maxLength={MEMORY_LINE_MAX_LENGTH}
            aria-invalid={problem ? true : undefined}
            aria-describedby={problem ? `${hintId} ${problemId}` : hintId}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Escape') setDraft(null);
            }}
          />
          <p id={hintId} className="mh-line mh-muted">
            {KEEP_HINT}
          </p>
          <div className="mh-acts">
            <button type="submit" className="btn primary sm" disabled={busy || !draft.trim()}>
              Save
            </button>
            <button type="button" className="btn sm" disabled={busy} onClick={() => setDraft(null)}>
              Cancel
            </button>
          </div>
        </form>
      )}
      {problem && (
        <p id={problemId} className="mh-error" role="alert">
          {problem}
        </p>
      )}
    </li>
  );
}
