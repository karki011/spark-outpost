import { useEffect, useId, useRef, type FormEvent } from 'react';
import { useMutation } from '@tanstack/react-query';
import type { EditSparkMemoryResponse, SparkMemoryLine } from '@spark-outpost/contracts';
import { requestChat } from '../app/chat-request.ts';
import { usePlaceApi } from '../places/PlaceScope.tsx';
import { createMemoryApi } from '../memory/memory-api.ts';
import { SECRET_LINE, lineProblemWords } from '../memory/memory-words.ts';
import { useKeptDraft } from '../memory/use-kept-draft.ts';
import { WarnIcon } from '../ui/icons.tsx';

interface SparkMemoryRowProps {
  sparkId: string;
  sparkName: string;
  line: SparkMemoryLine;
  editId: string;
  maxLength: number;
  onChanged: (answer: EditSparkMemoryResponse) => void;
  onRemove: () => void;
  removing: boolean;
}

interface LineEdit {
  text: string;
  revision: SparkMemoryLine['revision'];
}

interface LineSave extends LineEdit {
  saveId: string;
}

interface LineDraft extends LineEdit {
  saveId: string | null;
  problem: string | null;
  conflicted: boolean;
}

function editProblem(answer: EditSparkMemoryResponse, lineId: string): string | null {
  if (answer.outcome === 'saved') return null;
  if (answer.outcome === 'conflict') {
    const newer = answer.view.lines.find((entry) => entry.id === lineId)?.text ?? '';
    return `This line changed while you were editing. It now says “${newer}”. Save again to replace it with your text.`;
  }
  if (answer.outcome === 'duplicate') return 'Another line already says this.';
  if (answer.outcome === 'full') return 'That would pass the character limit. Shorten it.';
  return answer.outcome === 'secret' ? SECRET_LINE : lineProblemWords(answer.reason);
}

function Source({ line }: { line: SparkMemoryLine }) {
  if (line.source === 'user') return <small>You added this</small>;
  if (!line.conversationId) return <small>Chat unavailable</small>;
  const title = line.conversationTitle ?? 'Untitled chat';
  const chatId = line.conversationId;
  return (
    <small className="spk-memory-from">
      From{' '}
      <button
        type="button"
        className="btn ghost xs"
        aria-label={`Open the chat ‘${title}’`}
        onClick={() => requestChat(chatId)}
      >
        ‘{title}’
      </button>
    </small>
  );
}

export function SparkMemoryRow(props: SparkMemoryRowProps) {
  const { sparkId, sparkName, line, editId, maxLength, onChanged } = props;
  const fieldId = useId();
  const problemId = useId();
  const field = useRef<HTMLInputElement>(null);
  const [kept, keep] = useKeptDraft<LineDraft>(`spark-memory-line:${line.id}`);
  const draft = kept?.text ?? null;
  const problem = kept?.problem ?? null;
  const editing = draft !== null;
  const opened = useRef(editing);
  useEffect(() => {
    if (editing && !opened.current) field.current?.focus();
    else if (!editing && opened.current) document.getElementById(editId)?.focus();
    opened.current = editing;
  }, [editing, editId]);

  const close = () => keep(() => null);
  const memoryApi = usePlaceApi(createMemoryApi);
  const save = useMutation({
    mutationFn: ({ text, revision }: LineSave) =>
      memoryApi.edit(sparkId, line.id, { text, revision }),
    onSuccess: (answer, sent) => {
      onChanged(answer);
      const newer = answer.view.lines.find((entry) => entry.id === line.id);
      const conflicted = answer.outcome === 'conflict';
      const revision = conflicted ? newer?.revision : answer.revision;
      keep((now) => {
        if (now?.saveId !== sent.saveId) return now;
        if (answer.outcome === 'saved' && now.text === sent.text) return null;
        return {
          ...now,
          revision: revision ?? now.revision,
          problem: editProblem(answer, line.id),
          conflicted,
        };
      });
    },
    onError: (error, sent) =>
      keep((now) =>
        now?.saveId === sent.saveId ? { ...now, problem: error.message, conflicted: false } : now,
      ),
  });
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!kept || save.isPending) return;
    const saveId = crypto.randomUUID();
    keep(() => ({ ...kept, saveId }));
    save.mutate({ text: kept.text, revision: kept.revision, saveId });
  };

  if (!editing) {
    return (
      <li className="spk-memory-row">
        <span className="spk-row-text">
          <span className="spk-memory-text">{line.text}</span>
          <Source line={line} />
          {line.held && (
            <small className="spk-memory-held">
              <WarnIcon /> Looks like a secret, so it is not sent to {sparkName}.
            </small>
          )}
        </span>
        <button
          type="button"
          id={editId}
          className="btn ghost xs"
          aria-label={`Edit: ${line.text}`}
          onClick={() => {
            keep(() => ({
              text: line.text,
              revision: line.revision,
              saveId: null,
              problem: null,
              conflicted: false,
            }));
          }}
        >
          Edit
        </button>
        <button
          type="button"
          className="btn ghost xs"
          aria-label={`Remove: ${line.text}`}
          disabled={props.removing}
          onClick={props.onRemove}
        >
          Remove
        </button>
      </li>
    );
  }
  return (
    <li className="spk-memory-row">
      <form className="spk-memory-edit" onSubmit={submit}>
        <label className="sr-only" htmlFor={fieldId}>
          Edit line
        </label>
        <input
          ref={field}
          id={fieldId}
          className="inp"
          value={draft}
          aria-invalid={problem !== null}
          aria-describedby={problem ? problemId : undefined}
          onChange={(event) => {
            const typed = event.target.value;
            keep(
              (now) => now && { ...now, text: typed, problem: now.conflicted ? now.problem : null },
            );
          }}
          onKeyDown={(event) => {
            if (event.key === 'Escape') close();
          }}
        />
        <span className="spk-memory-count" data-over={draft.trim().length > maxLength || undefined}>
          {draft.trim().length} of {maxLength}
        </span>
        <button type="submit" className="btn line xs" disabled={save.isPending}>
          Save
        </button>
        <button type="button" className="btn ghost xs" onClick={close}>
          Cancel
        </button>
        {problem && (
          <p id={problemId} className="spk-problem" role="alert">
            {problem}
          </p>
        )}
      </form>
    </li>
  );
}
