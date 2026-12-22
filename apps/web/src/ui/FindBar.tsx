import './controls.css';
import './find-bar.css';
import { useEffect, useRef } from 'react';
import { CloseIcon } from '../tasks/TaskIcons.tsx';
import { foundLabel, type FoundCount } from './find-count.ts';
import { ArrowDownIcon, ArrowUpIcon } from './icons.tsx';

export interface FindBarProps {
  label: string;
  text: string;
  found: FoundCount | null;
  searching?: boolean;
  maxLength: number;
  focusRequest: number;
  className?: string;
  onText(text: string): void;
  onStep(direction: 1 | -1): void;
  onClose(): void;
}

function countLabel(text: string, found: FoundCount | null, searching: boolean): string {
  const label = foundLabel(text, found);
  if (!searching || text.trim() === '') return label;
  return found && found.matches > 0 ? `${label}+` : 'Searching…';
}

export function FindBar({
  label,
  text,
  found,
  searching = false,
  maxLength,
  focusRequest,
  className,
  onText,
  onStep,
  onClose,
}: FindBarProps) {
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (focusRequest <= 0) return;
    input.current?.focus({ preventScroll: true });
    input.current?.select();
  }, [focusRequest]);

  return (
    <div
      className={className ? `find-bar ${className}` : 'find-bar'}
      role="search"
      aria-label={label}
      onKeyDown={(event) => {
        if (event.key !== 'Escape') return;
        event.stopPropagation();
        if (event.nativeEvent.isComposing) return;
        event.preventDefault();
        onClose();
      }}
    >
      <input
        ref={input}
        className="inp find-bar-input"
        type="search"
        aria-label={label}
        placeholder={label}
        maxLength={maxLength}
        spellCheck={false}
        value={text}
        onChange={(event) => onText(event.target.value)}
        onKeyDown={(event) => {
          if (event.key !== 'Enter' || event.nativeEvent.isComposing) return;
          event.preventDefault();
          onStep(event.shiftKey ? -1 : 1);
        }}
      />
      <span className="find-bar-count" role="status">
        {countLabel(text, found, searching)}
      </span>
      <button
        type="button"
        className="icon-btn"
        aria-label="Previous match"
        disabled={text === ''}
        onClick={() => onStep(-1)}
      >
        <ArrowUpIcon />
      </button>
      <button
        type="button"
        className="icon-btn"
        aria-label="Next match"
        disabled={text === ''}
        onClick={() => onStep(1)}
      >
        <ArrowDownIcon />
      </button>
      <button type="button" className="icon-btn" aria-label="Close find" onClick={onClose}>
        <CloseIcon />
      </button>
    </div>
  );
}
