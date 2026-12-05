import { useId, type KeyboardEvent, type ReactNode, type Ref } from 'react';
import { ABOUT_ME_LINE_MAX_LENGTH } from '@spark-outpost/contracts';

interface AboutMeLineFieldProps {
  label: string;
  value: string;
  onChange: (value: string) => void;
  onSubmit: () => void;
  onEscape?: () => void;
  error: string | null;
  placeholder?: string;
  inputRef?: Ref<HTMLInputElement>;
  children: ReactNode;
}

export function AboutMeLineField({
  label,
  value,
  onChange,
  onSubmit,
  onEscape,
  error,
  placeholder,
  inputRef,
  children,
}: AboutMeLineFieldProps) {
  const countId = useId();
  const errorId = useId();
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key !== 'Escape' || !onEscape) return;
    event.preventDefault();
    onEscape();
  };
  return (
    <form
      className="about-me-field"
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit();
      }}
    >
      <input
        ref={inputRef}
        type="text"
        className="inp"
        value={value}
        maxLength={ABOUT_ME_LINE_MAX_LENGTH}
        placeholder={placeholder}
        aria-label={label}
        aria-describedby={error ? `${countId} ${errorId}` : countId}
        aria-invalid={error ? true : undefined}
        autoComplete="off"
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={onKeyDown}
      />
      <span id={countId} className="about-me-count">
        {value.length} of {ABOUT_ME_LINE_MAX_LENGTH}
      </span>
      <div className="about-me-acts">{children}</div>
      {error && (
        <p id={errorId} className="about-me-error" role="alert">
          {error}
        </p>
      )}
    </form>
  );
}
