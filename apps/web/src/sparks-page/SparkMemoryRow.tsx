import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { useMutation } from '@tanstack/react-query';
import type { EditSparkMemoryResponse, SparkMemoryLine } from '@spark-outpost/contracts';
import { requestChat } from '../app/chat-request.ts';
import { memoryApi } from '../memory/memory-api.ts';
import { SECRET_LINE, lineProblemWords } from '../memory/memory-words.ts';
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
  const [draft, setDraft] = useState<string | null>(null);
  const [base, setBase] = useState(line.revision);
  const [problem, setProblem] = useState<string | null>(null);
  const editing = draft !== null;
  const opened = useRef(false);
  useEffect(() => {
    if (editing) field.current?.focus();
    else if (opened.current) document.getElementById(editId)?.focus();
    opened.current = editing;
  }, [editing, editId]);

  const close = () => {
    setDraft(null);
    setProblem(null);
  };
  const save = useMutation({
    mutationFn: (text: string) => memoryApi.edit(sparkId, line.id, { text, revision: base }),
    onSuccess: (answer) => {
      onChanged(answer);
      const newer = answer.view.lines.find((entry) => entry.id === line.id);
      if (answer.outcome === 'conflict' && newer) setBase(newer.revision);
      setProblem(editProblem(answer, line.id));
      if (answer.outcome === 'saved') close();
    },
    onError: (error) => setProblem(error.message),
  });
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (draft !== null && !save.isPending) save.mutate(draft);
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
            setBase(line.revision);
            setDraft(line.text);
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
            setDraft(event.target.value);
            if (save.data?.outcome !== 'conflict') setProblem(null);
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
