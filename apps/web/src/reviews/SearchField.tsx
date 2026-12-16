import { useEffect, useId, type KeyboardEvent, type RefObject } from 'react';
import { parsePullLink } from '@spark-outpost/contracts';
import { XIcon } from '../ui/icons.tsx';
import { ReviewIcon } from './review-icons.tsx';

export const SEARCH_LABEL = 'Search pull requests or paste a link';

interface SearchFieldProps {
  query: string;
  inputRef: RefObject<HTMLInputElement | null>;
  linkMode: string | null;
  busy: boolean;
  error: string | null;
  onQuery: (query: string) => void;
  onReviewLink: (link: string) => void;
}

export function useFindShortcut(inputRef: RefObject<HTMLInputElement | null>): void {
  useEffect(() => {
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.key.toLowerCase() !== 'f' || !(event.metaKey || event.ctrlKey)) return;
      if (event.altKey || event.shiftKey) return;
      const panel = document.querySelector('.rv-insp');
      const input = panel
        ? panel.querySelector<HTMLInputElement>('[role=tabpanel]:not([hidden]) input[type=search]')
        : inputRef.current;
      if (!input) return;
      if (document.querySelector('[aria-modal="true"]')) return;
      event.preventDefault();
      input.closest('.rv-search')?.setAttribute('data-open', '');
      input.focus();
      input.select();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [inputRef]);
}

export function SearchField({
  query,
  inputRef,
  linkMode,
  busy,
  error,
  onQuery,
  onReviewLink,
}: SearchFieldProps) {
  const popId = useId();
  const errorId = useId();
  const link = parsePullLink(query);
  const start = () => {
    if (link && !busy) onReviewLink(query.trim());
  };
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter' && link) {
      event.preventDefault();
      start();
    }
    if (event.key === 'Escape' && query !== '') {
      event.preventDefault();
      event.stopPropagation();
      onQuery('');
    }
  };
  return (
    <div className="rv-search" role="search">
      <button
        type="button"
        className="icon-btn rv-search-open"
        aria-label={SEARCH_LABEL}
        title={SEARCH_LABEL}
        onClick={(event) => {
          event.currentTarget.parentElement?.setAttribute('data-open', '');
          inputRef.current?.focus();
        }}
      >
        <ReviewIcon name="search" size={16} />
      </button>
      <label className="rv-search-box" data-full={query ? '' : undefined}>
        <ReviewIcon name="search" />
        <input
          ref={inputRef}
          type="text"
          value={query}
          placeholder={SEARCH_LABEL}
          aria-label={SEARCH_LABEL}
          aria-describedby={error ? errorId : link ? popId : undefined}
          autoComplete="off"
          spellCheck={false}
          onChange={(event) => onQuery(event.target.value)}
          onKeyDown={onKeyDown}
        />
        {query ? (
          <button
            type="button"
            className="rv-search-clear"
            aria-label="Clear search"
            onClick={() => {
              onQuery('');
              inputRef.current?.focus();
            }}
          >
            <XIcon />
          </button>
        ) : (
          <kbd className="rv-kbd">⌘F</kbd>
        )}
      </label>
      {link && (
        <div className="rv-pop">
          <button type="button" className="rv-pop-item" disabled={busy} onClick={start}>
            <ReviewIcon name="link" size={16} />
            <span id={popId} className="rv-pop-text">
              <b>{busy ? 'Starting the review…' : 'Review this pull request'}</b>
              <small>
                {link.repo} #{link.number}
                {linkMode && ` · ${linkMode}`}
              </small>
            </span>
            <kbd className="rv-kbd">Return</kbd>
          </button>
        </div>
      )}
      {error && (
        <p id={errorId} className="rv-pop rv-error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
