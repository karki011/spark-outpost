// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ProviderCapabilities } from '@spark-outpost/contracts';

const capabilities = {
  provider: 'claude',
  models: [
    { id: 'default', label: 'Default (recommended)', description: 'Fable 5.2 · Most capable' },
    { id: 'fable', label: 'Fable 5.2', description: null },
    { id: 'opus', label: 'Opus 5.5', description: null },
    { id: 'sonnet', label: 'Sonnet 5.5', description: null, availability: 'unusable' },
    { id: 'haiku', label: 'Haiku 5.5', description: null },
  ],
  efforts: [],
  defaultModel: 'default',
  agentDefaultModel: 'default',
  modes: [],
  defaultMode: null,
  options: [],
  capturedAt: '2026-11-30T00:00:00.000Z',
} as unknown as ProviderCapabilities;

const calls = vi.hoisted(() => ({ order: [] as string[] }));
vi.mock('../api/client.ts', () => {
  const api = {
    updateChatSettings: async (_id: string, change: { model: string }) => {
      calls.order.push(`model ${change.model}`);
    },
    sendMessage: async (_id: string, _key: string, content: string) => {
      calls.order.push(`send ${content}`);
    },
  };
  return {
    CAPABILITIES_STALE_MS: 60_000,
    capabilitiesQuery: (provider: string) => ({
      queryKey: ['capabilities', provider],
      queryFn: async () => capabilities,
    }),
    queryKeys: { conversations: ['conversations'] },
    useApi: () => api,
  };
});
vi.mock('../api/chat-detail.ts', () => ({ invalidateChatDetail: async () => undefined }));
const { LimitSwitch } = await import('./LimitSwitch.tsx');

afterEach(() => {
  cleanup();
  calls.order = [];
});

function mount(error: string, chatProvider = 'claude') {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <LimitSwitch
        conversationId="c1"
        provider="claude"
        chatProvider={chatProvider}
        chatModel={null}
        error={error}
        details="You've hit your Fable limit · resets 11am."
        retryContent="Fix the build"
      />
    </QueryClientProvider>,
  );
}

describe('LimitSwitch', () => {
  it('switches the chat model, then sends the message again', async () => {
    mount("Claude has reached this account's usage limit. Wait for it to reset.");
    const button = await screen.findByRole('button', { name: 'Switch to Opus 5.5 and try again' });
    expect(screen.queryByRole('button', { name: /Fable/ })).toBeNull();
    fireEvent.click(button);
    await waitFor(() => expect(calls.order).toEqual(['model opus', 'send Fix the build']));
    expect(button).toHaveProperty('disabled', true);
  });

  it('shows nothing once the chat has moved to another provider', () => {
    mount("Claude has reached this account's usage limit. Wait for it to reset.", 'codex');
    expect(screen.queryByRole('group')).toBeNull();
  });

  it('shows nothing for a failure that is not a limit', () => {
    mount('Claude stopped unexpectedly (exit code 1). Try again.');
    expect(screen.queryByRole('group')).toBeNull();
  });
});
