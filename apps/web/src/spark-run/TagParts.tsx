import { useId, useState, type FormEvent } from 'react';
import type { SparkRunTag } from '@spark-outpost/contracts';
import { XIcon } from '../ui/icons.tsx';

export function TagChip({
  tag,
  disabled = false,
  onRemove,
}: {
  tag: Pick<SparkRunTag, 'key' | 'value'> & { derived?: boolean };
  disabled?: boolean;
  onRemove?: () => void;
}) {
  const text = `${tag.key}:${tag.value}`;
  return (
    <span className="sr-tag" data-derived={tag.derived || undefined}>
      <span>{text}</span>
      {onRemove && (
        <button
          type="button"
          className="sr-tag-x"
          aria-label={`Remove tag ${text}`}
          title={`Remove tag ${text}`}
          disabled={disabled}
          onClick={onRemove}
        >
          <XIcon />
        </button>
      )}
    </span>
  );
}

interface TagInputProps {
  label: string;
  action: string;
  disabled?: boolean;
  onSubmit: (text: string) => string | null;
}

export function TagInput({ label, action, disabled = false, onSubmit }: TagInputProps) {
  const [text, setText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const errorId = useId();
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (text.trim() === '') return;
    const problem = onSubmit(text);
    setError(problem);
    if (problem === null) setText('');
  };
  return (
    <form className="sr-tag-form" onSubmit={submit}>
      <div className="sr-tag-row">
        <input
          className="inp"
          type="text"
          value={text}
          placeholder="key:value"
          aria-label={label}
          aria-invalid={error !== null || undefined}
          aria-describedby={error ? errorId : undefined}
          autoComplete="off"
          spellCheck={false}
          disabled={disabled}
          onChange={(event) => {
            setText(event.target.value);
            setError(null);
          }}
        />
        <button type="submit" className="btn line sm" disabled={disabled}>
          {action}
        </button>
      </div>
      {error && (
        <p id={errorId} className="sr-error" role="alert">
          {error}
        </p>
      )}
    </form>
  );
}
