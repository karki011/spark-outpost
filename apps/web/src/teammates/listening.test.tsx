// @vitest-environment jsdom
import { useRef, useState } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render as renderBare, screen } from '@testing-library/react';
import type { ReactElement, ReactNode } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import type { ConversationSummary } from '@spark-outpost/contracts';
import { ChatTeammate } from './ChatTeammate.tsx';
import { useTypingTo } from './listening.ts';

const FACE = { shape: 'round', color: 'teal' } as const;

function render(ui: ReactElement) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, enabled: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  return renderBare(ui, { wrapper });
}

function chat(id: string, extra: Partial<ConversationSummary> = {}): ConversationSummary {
  return {
    id,
    title: 'Release notes',
    needsInput: false,
    latestRun: null,
    teammate: { id: 'spark-1', name: 'Pip', role: 'Reviewer', face: FACE },
    ...extra,
  } as ConversationSummary;
}

function Box({ conversationId }: { conversationId: string }) {
  const [draft, setDraft] = useState('');
  const input = useRef<HTMLTextAreaElement>(null);
  useTypingTo(conversationId, draft, input);
  return (
    <textarea
      ref={input}
      aria-label={`Message ${conversationId}`}
      value={draft}
      onChange={(event) => setDraft(event.target.value)}
    />
  );
}

function Pane({ summary, box = true }: { summary: ConversationSummary; box?: boolean }) {
  return (
    <div data-testid={summary.id}>
      <ChatTeammate chat={summary} />
      {box && <Box conversationId={summary.id} />}
    </div>
  );
}

const look = (id: string) =>
  screen.getByTestId(id).querySelector<HTMLElement>('.tm-face')?.dataset.look;
const box = (id: string) => screen.getByRole('textbox', { name: `Message ${id}` });

function type(id: string, text: string) {
  act(() => box(id).focus());
  fireEvent.change(box(id), { target: { value: text } });
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it('the chat’s Spark listens while the user types to it, and stops when the box is left or emptied', () => {
  render(<Pane summary={chat('a')} />);
  expect(look('a')).toBe('idle');

  act(() => box('a').focus());
  expect(look('a')).toBe('idle');

  type('a', 'Can you look at this?');
  expect(look('a')).toBe('listening');

  fireEvent.change(box('a'), { target: { value: '   ' } });
  expect(look('a')).toBe('idle');

  type('a', 'Again');
  act(() => box('a').blur());
  expect(look('a')).toBe('idle');
});

it('only the chat being typed in listens', () => {
  render(
    <>
      <Pane summary={chat('a')} />
      <Pane summary={chat('b')} />
    </>,
  );

  type('b', 'Hello');

  expect(look('a')).toBe('idle');
  expect(look('b')).toBe('listening');
});

it('Needs you, Working and Failed keep their own look while the user types', () => {
  const working = { status: 'running' } as ConversationSummary['latestRun'];
  const failed = { status: 'failed' } as ConversationSummary['latestRun'];
  render(
    <>
      <Pane summary={chat('a', { needsInput: true })} />
      <Pane summary={chat('b', { latestRun: working })} />
      <Pane summary={chat('c', { latestRun: failed })} />
    </>,
  );

  type('a', 'Yes');
  type('b', 'Also');
  type('c', 'Try again');

  expect(look('a')).toBe('needs_you');
  expect(look('b')).toBe('working');
  expect(look('c')).toBe('failed');
});

it('a message box that goes away stops the listening look', () => {
  const { rerender } = render(<Pane summary={chat('a')} />);
  type('a', 'Hello');
  expect(look('a')).toBe('listening');

  rerender(<Pane summary={chat('a')} box={false} />);

  expect(look('a')).toBe('idle');
});

it('a chat with no Spark shows no face', () => {
  render(<Pane summary={chat('a', { teammate: null })} />);
  type('a', 'Hello');

  expect(screen.getByTestId('a').querySelector('.tm-face')).toBeNull();
});
