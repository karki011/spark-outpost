import { useEffect, useRef, useState } from 'react';
import { BROWSER_FIND_MAX, type BrowserCommand } from '@spark-outpost/contracts';
import { CloseIcon } from '../tasks/TaskIcons.tsx';
import { ArrowDownIcon, ArrowUpIcon } from '../ui/icons.tsx';

export interface FoundCount {
  active: number;
  matches: number;
}

export interface PageFinder {
  send(command: Extract<BrowserCommand, { command: 'find' | 'stop_find' }>): void;
  onFound(tabId: string, listener: (found: FoundCount) => void): (() => void) | undefined;
}

interface FindBarProps {
  finder: PageFinder;
  tabId: string;
  request: number;
  onClose(): void;
}

function useFound(finder: PageFinder, tabId: string): FoundCount | null {
  const [found, setFound] = useState<FoundCount | null>(null);
  useEffect(() => finder.onFound(tabId, setFound), [finder, tabId]);
  return found;
}

function countLabel(text: string, found: FoundCount | null): string {
  if (text === '' || found === null) return '';
  if (found.matches === 0) return 'No matches';
  return `${found.active} of ${found.matches}`;
}

export function FindBar({ finder, tabId, request, onClose }: FindBarProps) {
  const [text, setText] = useState('');
  const input = useRef<HTMLInputElement>(null);
  const found = useFound(finder, tabId);

  useEffect(() => {
    input.current?.focus();
    input.current?.select();
  }, [request]);

  useEffect(() => () => finder.send({ command: 'stop_find', tabId }), [finder, tabId]);

  const find = (value: string, forward: boolean, next: boolean) => {
    if (value === '') finder.send({ command: 'stop_find', tabId });
    else finder.send({ command: 'find', tabId, text: value, forward, next });
  };

  return (
    <div className="bp-find" role="search" aria-label="Find in page">
      <input
        ref={input}
        className="inp bp-find-input"
        type="search"
        aria-label="Find in page"
        placeholder="Find in page"
        maxLength={BROWSER_FIND_MAX}
        spellCheck={false}
        value={text}
        onChange={(event) => {
          setText(event.target.value);
          find(event.target.value, true, false);
        }}
        onKeyDown={(event) => {
          if (event.key === 'Escape') {
            event.preventDefault();
            onClose();
          } else if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
            event.preventDefault();
            find(text, !event.shiftKey, true);
          }
        }}
      />
      <span className="bp-find-count" role="status">
        {countLabel(text, found)}
      </span>
      <button
        type="button"
        className="icon-btn bp-tool"
        aria-label="Previous match"
        disabled={text === ''}
        onClick={() => find(text, false, true)}
      >
        <ArrowUpIcon />
      </button>
      <button
        type="button"
        className="icon-btn bp-tool"
        aria-label="Next match"
        disabled={text === ''}
        onClick={() => find(text, true, true)}
      >
        <ArrowDownIcon />
      </button>
      <button type="button" className="icon-btn bp-tool" aria-label="Close find" onClick={onClose}>
        <CloseIcon />
      </button>
    </div>
  );
}
