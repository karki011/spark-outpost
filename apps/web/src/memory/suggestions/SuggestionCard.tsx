import { useId, useRef, useState, type FormEvent } from 'react';
import { MEMORY_LINE_MAX_LENGTH, type MemorySuggestion } from '@spark-outpost/contracts';
import { ApiError } from '../../api/client.ts';
import { createMemorySuggestionsApi } from '../../api/memory-suggestions.ts';
import { usePlaceApi } from '../../places/PlaceScope.tsx';
import type { ReceiptFacts } from '../MemoryReceipt.tsx';
import { RefreshIcon, WarnIcon } from '../../ui/icons.tsx';
import { targetName } from '../history/history-words.ts';
import { conflictWords, notSavedWords, offeredUntil, replacesWords } from './suggestion-words.ts';
import { useAcceptSuggestion, useSuggestionsChange } from './use-memory-suggestions.ts';

interface SuggestionCardProps {
  suggestion: MemorySuggestion;
  onOpenChat: (conversationId: string) => void;
  onSaved: (receipt: ReceiptFacts) => void;
  onGone: () => void;
}

export function SuggestionCard({ suggestion, onOpenChat, onSaved, onGone }: SuggestionCardProps) {
  const textId = useId();
  const editId = useId();
  const problemId = useId();
  const [draft, setDraft] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const attempt = useRef<{ text: string; operationId: string } | null>(null);
  const accept = useAcceptSuggestion();
  const dismiss = useSuggestionsChange(usePlaceApi(createMemorySuggestionsApi).dismiss);
  const busy = accept.isPending || dismiss.isPending;
  const conflict = conflictWords(suggestion);
  const replaces = replacesWords(suggestion);
  const where = targetName(suggestion.target);
  const acceptText = replaces ? 'Update' : 'Accept';

  const save = (text: string) => {
    if (attempt.current?.text !== text) {
      attempt.current = { text, operationId: crypto.randomUUID() };
    }
    const edited = text === suggestion.text ? null : text;
    accept.mutate(
      { suggestion, operationId: attempt.current.operationId, text: edited },
      {
        onSuccess: ({ result }) => {
          attempt.current = null;
          const why = notSavedWords(result);
          setProblem(why);
          if (!why) onSaved(result);
        },
        onError: (error) => {
          if (error instanceof ApiError && error.status === 409) attempt.current = null;
          setProblem(error.message);
        },
      },
    );
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (draft?.trim() && !busy) save(draft.trim());
  };
  const setAside = () =>
    dismiss.mutate(suggestion.id, {
      onSuccess: onGone,
      onError: (error) => setProblem(error.message),
    });

  return (
    <li className="mh-candidate" aria-labelledby={textId}>
      <div className="mh-candidate-head">
        <span className="mh-chip">{where}</span>
        <span className="mh-muted">{offeredUntil(suggestion)}</span>
      </div>
      <p id={textId} className="mh-candidate-text">
        {suggestion.text}
      </p>
      {replaces && (
        <p className="mh-saved">
          <RefreshIcon />
          <span>{replaces}</span>
        </p>
      )}
      {conflict && (
        <p className="mh-warn">
          <WarnIcon />
          <span>{conflict}</span>
        </p>
      )}
      <ul className="mh-evidence" aria-label="What you typed">
        {suggestion.evidence.map((evidence) => (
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
          <button
            type="button"
            className="btn primary sm"
            aria-label={`${acceptText} for ${where}: ${suggestion.text}`}
            disabled={busy}
            onClick={() => save(suggestion.text)}
          >
            {acceptText}
          </button>
          <button
            type="button"
            className="btn sm"
            aria-label={`Edit: ${suggestion.text}`}
            disabled={busy}
            onClick={() => setDraft(suggestion.text)}
          >
            Edit
          </button>
          <button
            type="button"
            className="btn sm"
            aria-label={`Dismiss: ${suggestion.text}`}
            disabled={busy}
            onClick={setAside}
          >
            Dismiss
          </button>
        </div>
      ) : (
        <form className="ms-edit" onSubmit={submit}>
          <label className="mh-sub" htmlFor={editId}>
            {replaces ? `New words for the line in ${where}` : `Line to save for ${where}`}
          </label>
          <input
            id={editId}
            className="inp"
            autoFocus
            value={draft}
            maxLength={MEMORY_LINE_MAX_LENGTH}
            aria-invalid={problem ? true : undefined}
            aria-describedby={problem ? problemId : undefined}
            onChange={(event) => setDraft(event.target.value)}
          />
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
