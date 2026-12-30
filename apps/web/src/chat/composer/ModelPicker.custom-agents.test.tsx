// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ChatSettings, ProviderCapabilities, ProviderSetup } from '@spark-outpost/contracts';
import { ModelPicker } from './ModelPicker.tsx';
import { GEMINI, GEMINI_ID, OPENCODE_SIGNED_OUT } from './custom-agent-fixtures.ts';

const SETTLE = { timeout: 3000 };
const CHAT_ID = '00000000-0000-4000-8000-000000000c01';

const PROVIDERS = [
  { id: 'claude', name: 'Claude' },
  { id: 'codex', name: 'Codex' },
] as unknown as ProviderSetup[];

const CLAUDE_CAPABILITIES: ProviderCapabilities = {
  provider: 'claude',
  models: [{ id: 'opus', label: 'Opus', description: null }],
  efforts: [{ id: 'high', label: 'High', description: null }],
  defaultModel: 'opus',
  modes: [{ id: 'default', label: 'Manual', description: null, kind: null }],
  defaultMode: 'default',
  options: [],
  capturedAt: '2026-12-11T00:00:00.000Z',
};

const BASE: ChatSettings = {
  provider: 'claude',
  model: null,
  effort: null,
  permission: 'do',
  agentMode: null,
  level: 'hands-off',
  options: {},
};

const ACP_SETTINGS: ChatSettings = {
  ...BASE,
  provider: 'acp',
  acpAgentId: GEMINI_ID,
  agentMode: 'default',
};

const NO_RULES = { rows: [], ghAllowed: [], unused: [], problems: [], malformed: false };

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function json(body: unknown) {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
}

function server(agents = [GEMINI, OPENCODE_SIGNED_OUT]) {
  const changes: unknown[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      if (url.endsWith('/custom-agents')) return json({ agents });
      if (url.includes('/capabilities')) return json(CLAUDE_CAPABILITIES);
      if (url.endsWith('/spark-rules')) return json(NO_RULES);
      const change = JSON.parse(String(init?.body ?? '{}')) as Partial<ChatSettings>;
      changes.push(change);
      return json({ ...ACP_SETTINGS, ...change });
    }),
  );
  return changes;
}

function show(settings: ChatSettings) {
  const slot = document.createElement('span');
  document.body.append(slot);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <ModelPicker
        openRequest={null}
        conversationId={CHAT_ID}
        settings={settings}
        providers={PROVIDERS}
        runs={[]}
        hasRepos
        chipSlot={slot}
      />
    </QueryClientProvider>,
  );
  return slot;
}

const openPicker = () => fireEvent.click(screen.getByRole('button', { name: /^Model and effort/ }));
const triggerIcon = () =>
  screen.getByRole('button', { name: /^Model and effort/ }).querySelector('.agent-icon img');
const agentTabs = () =>
  within(screen.getByRole('tablist', { name: 'AI provider' }))
    .getAllByRole('tab')
    .map((tab) => tab.getAttribute('aria-label'));
const sections = () =>
  within(screen.getByRole('tablist', { name: 'Chat settings' }))
    .getAllByRole('tab')
    .map((tab) => tab.getAttribute('data-section'));

describe('custom agents in the composer picker', () => {
  it('offers only ready custom agents beside Claude and Codex', async () => {
    server();
    const slot = show(BASE);
    openPicker();
    await vi.waitFor(() => expect(agentTabs()).toEqual(['Claude', 'Codex', 'Gemini']), SETTLE);
    expect(within(slot).queryByRole('note')).toBeNull();
  });

  it('switches the chat to the custom agent it picks', async () => {
    const changes = server();
    show(BASE);
    openPicker();
    await vi.waitFor(() => expect(agentTabs()).toContain('Gemini'), SETTLE);
    fireEvent.click(screen.getByRole('tab', { name: 'Gemini' }));
    await vi.waitFor(
      () => expect(changes).toEqual([{ provider: 'acp', acpAgentId: GEMINI_ID }]),
      SETTLE,
    );
  });

  it('shows the agent’s own icon on the button, and its letter when it has none', async () => {
    server([{ ...GEMINI, iconVersion: 'v1' }]);
    show(ACP_SETTINGS);
    await vi.waitFor(() => expect(triggerIcon()?.getAttribute('src')).toContain(GEMINI_ID), SETTLE);
    cleanup();
    server();
    show(ACP_SETTINGS);
    await vi.waitFor(
      () => expect(document.querySelector('[data-letters="G"]')).toBeTruthy(),
      SETTLE,
    );
    expect(triggerIcon()).toBeNull();
  });

  it('shows the agent’s own models and modes, with no effort, plan or Ask option', async () => {
    server();
    show(ACP_SETTINGS);
    await vi.waitFor(
      () =>
        expect(screen.getByRole('button', { name: /^Model and effort/ }).textContent).toContain(
          'Gemini Pro',
        ),
      SETTLE,
    );
    openPicker();
    expect(sections()).toEqual(['model', 'permission']);
    const models = screen.getByRole('radiogroup', { name: 'Gemini model' });
    expect(
      within(models)
        .getAllByRole('radio')
        .map((radio) => radio.textContent),
    ).toEqual([expect.stringContaining('Gemini Pro'), expect.stringContaining('Gemini Flash')]);
    fireEvent.click(screen.getByRole('tab', { name: /Permissions/ }));
    await vi.waitFor(() => expect(screen.getByText('YOLO')).toBeTruthy(), SETTLE);
    expect(screen.getAllByText('Ask first').length).toBeGreaterThan(0);
    expect(screen.queryByText('Plan')).toBeNull();
    expect(screen.queryByText(/acts without asking/)).toBeNull();
  });

  it('tags a custom-agent chat as not reviewed by Spark', async () => {
    server();
    const slot = show(ACP_SETTINGS);
    await vi.waitFor(() => expect(within(slot).getByRole('note')).toBeTruthy(), SETTLE);
    const tag = within(slot).getByRole('note');
    expect(tag.textContent).toBe('Not reviewed by Spark');
    expect(tag.getAttribute('aria-label')).toBe(
      "Not reviewed by Spark. Spark can't see this agent's own permission checks. Every step is recorded; steps it didn't ask about are marked ran without review.",
    );
  });
});
