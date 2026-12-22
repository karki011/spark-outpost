// @vitest-environment jsdom
import { useState } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { usePaneLandmark } from './chat-pane.ts';
import { ChatPanes } from './ChatPanes.tsx';
import { useChatSplit } from './use-chat-split.ts';

vi.mock('../ChatView.tsx', () => ({ ChatView: FakeChat }));

function FakeChat({ conversationId }: { conversationId: string }) {
  const { Landmark, landmarkProps } = usePaneLandmark(conversationId);
  const [text, setText] = useState('');
  return (
    <Landmark {...landmarkProps}>
      <input
        aria-label={`Note in ${conversationId}`}
        value={text}
        onChange={(event) => setText(event.target.value)}
      />
    </Landmark>
  );
}

function Panes() {
  const split = useChatSplit(undefined);
  return (
    <>
      <button type="button" onClick={() => split.openThread('thread', 'camp')}>
        Open thread
      </button>
      <button type="button" onClick={() => split.openBeside('camp', 'other')}>
        Open camp beside
      </button>
      <button type="button" onClick={() => split.expand('secondary')}>
        Expand
      </button>
      {split.primary && (
        <ChatPanes
          suspended={false}
          primary={split.primary}
          control={split}
          onOpenChat={split.show}
        />
      )}
    </>
  );
}

const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
const note = (id: string) =>
  screen.getByRole<HTMLInputElement>('textbox', { name: `Note in ${id}` });

beforeEach(() => {
  localStorage.clear();
  vi.stubGlobal('matchMedia', () => ({
    matches: false,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it('keeps a thread mounted when it opens full width', () => {
  render(<Panes />);
  press('Open thread');
  const thread = note('thread');
  expect(screen.getByRole('region', { name: /^Right chat: thread/ }).contains(thread)).toBe(true);
  fireEvent.change(thread, { target: { value: 'unsent' } });
  press('Expand');
  expect(note('thread')).toBe(thread);
  expect(thread.value).toBe('unsent');
  expect(screen.getByRole('main').contains(thread)).toBe(true);
  expect(screen.queryByRole('region')).toBeNull();
});

it('keeps the camp conversation mounted when its thread opens and it moves to the left', () => {
  render(<Panes />);
  press('Open camp beside');
  const camp = note('camp');
  press('Open thread');
  expect(note('camp')).toBe(camp);
  expect(screen.getByRole('main').contains(camp)).toBe(true);
  expect(screen.queryByRole('textbox', { name: 'Note in other' })).toBeNull();
});
