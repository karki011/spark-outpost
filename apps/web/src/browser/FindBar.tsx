import { useEffect, useState } from 'react';
import { BROWSER_FIND_MAX, type BrowserCommand } from '@spark-outpost/contracts';
import { FindBar as SharedFindBar } from '../ui/FindBar.tsx';
import type { FoundCount } from '../ui/find-count.ts';
import type { FindRequest } from '../ui/find-request.ts';
import { useStableCallback } from '../ui/use-stable-callback.ts';

export interface PageFinder {
  send(command: Extract<BrowserCommand, { command: 'find' | 'stop_find' }>): void;
  onFound(tabId: string, listener: (found: FoundCount) => void): (() => void) | undefined;
}

interface FindBarProps {
  finder: PageFinder;
  tabId: string;
  request: FindRequest;
  onClose(): void;
}

function useFound(finder: PageFinder, tabId: string): FoundCount | null {
  const [found, setFound] = useState<FoundCount | null>(null);
  useEffect(() => finder.onFound(tabId, setFound), [finder, tabId]);
  return found;
}

function requestedText(request: FindRequest, text: string): string {
  return request.kind === 'selection' ? (request.text ?? '').slice(0, BROWSER_FIND_MAX) : text;
}

export function FindBar({ finder, tabId, request, onClose }: FindBarProps) {
  const [text, setText] = useState('');
  const [taken, setTaken] = useState<FindRequest | null>(null);
  const [focusRequest, setFocusRequest] = useState(0);
  const found = useFound(finder, tabId);

  if (taken !== request) {
    setTaken(request);
    setText(requestedText(request, text));
    const steps = request.kind === 'next' || request.kind === 'previous';
    if (request.kind === 'open' || (steps && text === '')) setFocusRequest(focusRequest + 1);
  }

  const find = (value: string, forward: boolean, next: boolean) => {
    if (value === '') finder.send({ command: 'stop_find', tabId });
    else finder.send({ command: 'find', tabId, text: value, forward, next });
  };
  const answer = useStableCallback(({ kind }: FindRequest) => {
    if (kind === 'open' || text === '') return;
    find(text, kind !== 'previous', kind !== 'selection');
  });

  useEffect(() => () => finder.send({ command: 'stop_find', tabId }), [finder, tabId]);
  useEffect(() => answer(request), [answer, request]);

  return (
    <SharedFindBar
      label="Find in page"
      text={text}
      found={found}
      maxLength={BROWSER_FIND_MAX}
      focusRequest={focusRequest}
      onText={(value) => {
        setText(value);
        find(value, true, false);
      }}
      onStep={(direction) => find(text, direction === 1, true)}
      onClose={onClose}
    />
  );
}
