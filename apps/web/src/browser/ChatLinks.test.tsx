// @vitest-environment jsdom
import type { ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ChatPaneContext, SINGLE_PANE, usePaneId, type ChatPane } from '../chat/split/chat-pane.ts';
import { ChatLinks } from './ChatLinks.tsx';
import type * as chatLinks from './chat-links.ts';
import type { BrowserHome } from './use-view-placement.ts';

const opened = vi.hoisted(() => vi.fn());

vi.mock('../browser-view/links-in.ts', () => ({ useLinksIn: () => 'spark' }));
vi.mock('./chat-links.ts', async (original) => ({
  ...(await original<typeof chatLinks>()),
  openInPane: (home: BrowserHome, url: string) => {
    opened(home.chatId, url);
    return Promise.resolve();
  },
}));

afterEach(() => {
  cleanup();
  opened.mockClear();
});

const home = (chatId: string): BrowserHome => ({
  chatId,
  projectId: null,
  roots: [],
  sendsTo: 'chat',
});

const docked: ChatPane = { ...SINGLE_PANE, split: true, idSuffix: '-builder', landmark: 'section' };

function Surface({ chatId, link }: { chatId: string; link: string }) {
  return (
    <main data-chat-links={usePaneId(chatId)}>
      <a href="https://example.com/page">{link}</a>
    </main>
  );
}

function Chat({ chatId, pane, link }: { chatId: string; pane: ChatPane; link: string }) {
  return (
    <ChatPaneContext value={pane}>
      <Surface chatId={chatId} link={link} />
      <ChatLinks home={home(chatId)} />
    </ChatPaneContext>
  );
}

function show(children: ReactNode) {
  render(<QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider>);
}

describe('a link clicked in a chat', () => {
  it('opens in that chat while another chat stays mounted and focused', () => {
    show(
      <>
        <div hidden>
          <Chat chatId="main-chat" pane={SINGLE_PANE} link="main link" />
        </div>
        <Chat chatId="builder-chat" pane={docked} link="builder link" />
      </>,
    );
    fireEvent.click(screen.getByText('builder link'));
    expect(opened.mock.calls).toEqual([['builder-chat', 'https://example.com/page']]);
  });

  it('opens in its own chat when its pane is not the focused one', () => {
    show(
      <>
        <Chat chatId="left" pane={SINGLE_PANE} link="left link" />
        <Chat chatId="right" pane={{ ...docked, focused: false }} link="right link" />
      </>,
    );
    fireEvent.click(screen.getByText('right link'));
    fireEvent.click(screen.getByText('left link'));
    expect(opened.mock.calls).toEqual([
      ['right', 'https://example.com/page'],
      ['left', 'https://example.com/page'],
    ]);
  });

  it('opens once when the same chat is mounted in two panes', () => {
    show(
      <>
        <div hidden>
          <Chat chatId="same" pane={SINGLE_PANE} link="hidden link" />
        </div>
        <Chat chatId="same" pane={docked} link="docked link" />
      </>,
    );
    fireEvent.click(screen.getByText('docked link'));
    expect(opened.mock.calls).toEqual([['same', 'https://example.com/page']]);
  });

  it('is left alone outside every chat', () => {
    show(
      <>
        <a href="https://example.com/page">outside link</a>
        <Chat chatId="main-chat" pane={SINGLE_PANE} link="main link" />
      </>,
    );
    fireEvent.click(screen.getByText('outside link'));
    expect(opened).not.toHaveBeenCalled();
  });
});
