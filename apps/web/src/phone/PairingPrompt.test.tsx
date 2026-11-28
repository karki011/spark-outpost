// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  REMOTE_CARD_ANSWERING_DEFAULT,
  REMOTE_SWITCH_DEFAULTS,
  type PendingPairing,
} from '@spark-outpost/contracts';
import { PairingPrompt } from './PairingPrompt.tsx';
import { pairingPromptPollMs } from './pairing-prompt.ts';
import { RemoteTabs } from './RemoteTabs.tsx';

const SETTLE = { timeout: 3000 };
const REQUEST: PendingPairing = {
  id: '11111111-1111-4111-8111-111111111111',
  deviceName: 'Studio computer',
  kind: 'spark',
  matchCode: '4821',
  expiresAt: '2026-11-28T10:05:00Z',
};

class NoResizeObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
}

interface Scene {
  remote?: boolean;
  on?: boolean;
  pending?: PendingPairing[];
  refuse?: string;
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function serve(scene: Scene): string[] {
  const calls: string[] = [];
  const remote = scene.remote ?? false;
  let pending = scene.pending ?? [REQUEST];
  vi.stubGlobal('ResizeObserver', NoResizeObserver);
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: unknown, init?: RequestInit) => {
      const path = String(url);
      calls.push(`${init?.method ?? 'GET'} ${path}`);
      if (path.endsWith('/remote/session')) {
        return json({
          remote,
          device: remote ? { id: REQUEST.id, name: 'Pixel' } : null,
          address: (scene.on ?? true) ? 'https://mine.tail1234.ts.net' : null,
          switches: REMOTE_SWITCH_DEFAULTS,
          cardAnswering: REMOTE_CARD_ANSWERING_DEFAULT,
          passkey: false,
        });
      }
      if (init?.method === 'POST' && scene.refuse) return json({ error: scene.refuse }, 409);
      if (init?.method === 'POST') pending = [];
      if (path.includes('/remote/pairings')) return json({ pairings: pending });
      return json({ devices: [] });
    }),
  );
  return calls;
}

async function show(tabs = false) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const onOpenDevices = vi.fn();
  render(
    <QueryClientProvider client={client}>
      {tabs && (
        <RemoteTabs
          setup
          panels={{
            setup: 'Set up',
            devices: 'Devices',
            permissions: 'Switches',
            others: 'Others',
          }}
        />
      )}
      <PairingPrompt onOpenDevices={onOpenDevices} />
    </QueryClientProvider>,
  );
  await waitFor(() => expect(client.isFetching()).toBe(0), SETTLE);
  return onOpenDevices;
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('PairingPrompt', () => {
  it('names the device and its code, politely, without taking focus', async () => {
    serve({});
    await show();
    const prompt = await screen.findByRole('complementary', { name: 'Pairing request' }, SETTLE);
    const line = within(prompt).getByRole('status');
    expect(line.textContent).toBe('Studio computer wants to pair · 4821');
    expect(line.getAttribute('aria-live')).toBe('polite');
    expect(prompt.contains(document.activeElement)).toBe(false);
    expect(
      within(prompt)
        .getAllByRole('button')
        .map((button) => button.textContent),
    ).toEqual(['Confirm', 'Deny', 'Open Devices']);
  });

  it.each([
    ['Confirm', 'confirm'],
    ['Deny', 'deny'],
  ])('%s answers the request and the prompt leaves', async (label, answer) => {
    const calls = serve({});
    await show();
    fireEvent.click(await screen.findByRole('button', { name: label }, SETTLE));
    await waitFor(() => expect(screen.queryByRole('complementary')).toBeNull(), SETTLE);
    expect(calls).toContain(`POST /api/remote/pairings/${REQUEST.id}/${answer}`);
  });

  it('says why an answer failed and stays', async () => {
    serve({ refuse: 'That pairing request has ended.' });
    await show();
    fireEvent.click(await screen.findByRole('button', { name: 'Confirm' }, SETTLE));
    const problem = await screen.findByRole('alert', {}, SETTLE);
    expect(problem.textContent).toBe('That pairing request has ended.');
  });

  it('shows nothing and asks nothing on a paired device or while remote control is off', async () => {
    const remote = serve({ remote: true });
    await show();
    expect(screen.queryByRole('complementary')).toBeNull();
    expect(remote.some((call) => call.includes('/remote/pairings'))).toBe(false);
    cleanup();
    const off = serve({ on: false });
    await show();
    expect(screen.queryByRole('complementary')).toBeNull();
    expect(off.some((call) => call.includes('/remote/pairings'))).toBe(false);
  });

  it('opens the Devices tab, where the page’s own prompt takes over', async () => {
    serve({});
    const onOpenDevices = await show(true);
    expect(screen.getByRole('tab', { name: 'Set up' }).getAttribute('aria-selected')).toBe('true');
    fireEvent.click(await screen.findByRole('button', { name: 'Open Devices' }, SETTLE));
    expect(onOpenDevices).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('tab', { name: 'Devices' }).getAttribute('aria-selected')).toBe('true');
    expect(screen.queryByRole('complementary')).toBeNull();
    fireEvent.click(screen.getByRole('tab', { name: 'Permissions' }));
    expect(screen.getByRole('complementary', { name: 'Pairing request' })).toBeTruthy();
  });
});

describe('pairingPromptPollMs', () => {
  it('asks every 5 seconds only while it could show a request', () => {
    const base = { on: true, hidden: false, onDevicesTab: false };
    expect(pairingPromptPollMs(base)).toBe(5000);
    expect(pairingPromptPollMs({ ...base, on: false })).toBe(false);
    expect(pairingPromptPollMs({ ...base, hidden: true })).toBe(false);
    expect(pairingPromptPollMs({ ...base, onDevicesTab: true })).toBe(false);
  });
});
