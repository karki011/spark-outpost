// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ChatHeadTools } from './ChatHeadTools.tsx';
import { useChatFindRequest } from './find/find-request.ts';

const CHAT = '00000000-0000-4000-8000-000000000001';

beforeEach(() => {
  vi.stubGlobal('fetch', () => new Promise(() => undefined));
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function Finder({ chatId, onRequest }: { chatId: string; onRequest: () => void }) {
  useChatFindRequest(chatId, onRequest);
  return null;
}

function openMenu(head: { runs: boolean; terminal: boolean }, onRequest = () => undefined) {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <ChatHeadTools
        conversationId={CHAT}
        agents={[]}
        browser={null}
        onAudit={head.runs ? () => undefined : undefined}
        onStartFresh={() => undefined}
        terminalDock={!head.terminal}
      />
      <Finder chatId={CHAT} onRequest={onRequest} />
    </QueryClientProvider>,
  );
  fireEvent.click(screen.getByRole('button', { name: /^Chat actions/ }));
}

const findItem = () => screen.queryByRole('menuitem', { name: 'Find in chat' });

describe('Find in chat in the chat menu', () => {
  it('asks its own chat to open find and names the shortcut', () => {
    const onRequest = vi.fn();
    openMenu({ runs: true, terminal: false }, onRequest);
    expect(findItem()?.getAttribute('aria-keyshortcuts')).toMatch(/^(Meta|Control)\+F$/);
    fireEvent.click(findItem()!);
    expect(onRequest).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('menu', { name: 'Chat actions' })).toBeNull();
  });

  it('is not offered for a Terminal session', () => {
    openMenu({ runs: true, terminal: true });
    expect(screen.getByRole('menuitem', { name: 'Copy chat link' })).toBeTruthy();
    expect(findItem()).toBeNull();
  });

  it('is not offered before the chat has a turn', () => {
    openMenu({ runs: false, terminal: false });
    expect(findItem()).toBeNull();
  });
});
