import { useEffect, useRef, type ReactNode } from 'react';
import { act, cleanup } from '@testing-library/react';
import { afterEach, beforeEach, expect, vi } from 'vitest';
import { FindingContext } from './finding-context.ts';
import { useChatFind, type ChatFind } from './use-chat-find.ts';

export const CHAT = '00000000-0000-4000-8000-000000000002';
export const painted = new Map<string, Set<Range>>();
export const release = vi.fn();
export const hold = vi.fn();
export const scrolled = vi.fn();
let latest: ChatFind;

export const find = (): ChatFind => latest;

export function installFindStubs(): void {
  beforeEach(() => {
    vi.stubGlobal('CSS', { highlights: painted, escape: (text: string) => text });
    vi.stubGlobal(
      'Highlight',
      class extends Set<Range> {
        constructor(...ranges: Range[]) {
          super(ranges);
        }
      },
    );
    vi.stubGlobal(
      'EventSource',
      class {
        onmessage = null;
        close() {}
      },
    );
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('{}', { status: 404 })),
    );
    Range.prototype.getBoundingClientRect = () => new DOMRect();
    Element.prototype.scrollIntoView = scrolled;
  });

  afterEach(() => {
    cleanup();
    painted.clear();
    vi.clearAllMocks();
    vi.unstubAllGlobals();
  });
}

interface ChatProps {
  children: ReactNode;
  conversationId?: string;
  enabled?: boolean;
  hidden?: boolean;
}

export function Chat({
  children,
  conversationId = CHAT,
  enabled = true,
  hidden = false,
}: ChatProps) {
  const scroller = useRef<HTMLDivElement>(null);
  const state = useChatFind({ conversationId, scroller, release, hold, enabled });
  useEffect(() => {
    latest = state;
  });
  return (
    <div hidden={hidden}>
      <FindingContext value={state.open && state.text.trim() !== ''}>
        <div ref={scroller}>{children}</div>
      </FindingContext>
    </div>
  );
}

export async function frames() {
  await act(async () => {
    for (let count = 0; count < 4; count += 1) await new Promise(requestAnimationFrame);
  });
}

export function press(init: KeyboardEventInit, target: EventTarget = document.body): KeyboardEvent {
  const event = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init });
  act(() => {
    target.dispatchEvent(event);
  });
  return event;
}

export const FIND_KEY = { code: 'KeyF', key: 'f', ctrlKey: true };

export async function search(text: string) {
  press(FIND_KEY);
  act(() => find().setText(text));
  await frames();
}

export async function next() {
  act(() => find().step(1));
  await frames();
}

const currentRange = () => [...(painted.get('spark-find-current') ?? [])][0];

export async function stops(): Promise<Range[]> {
  const seen: Range[] = [];
  for (let count = find().found!.matches; count > 0; count -= 1) {
    const range = currentRange()!;
    expect(range.startContainer.isConnected).toBe(true);
    expect(range.startContainer.parentElement!.closest('[hidden], details:not([open])')).toBeNull();
    const again = seen.some(
      (other) =>
        other.startContainer === range.startContainer && other.startOffset === range.startOffset,
    );
    expect(again).toBe(false);
    seen.push(range);
    await next();
  }
  expect(find().found!.active).toBe(1);
  return seen;
}
