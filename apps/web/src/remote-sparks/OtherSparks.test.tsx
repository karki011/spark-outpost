// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { RemoteSpark, RemoteSparkList } from '@spark-outpost/contracts';
import { requestAddSpark } from './add-spark-request.ts';
import { OtherSparks } from './OtherSparks.tsx';
import {
  OTHER_SPARKS_EMPTY,
  OTHER_SPARKS_INTRO,
  OTHER_SPARKS_UNAVAILABLE,
  lastOpenedLine,
  phaseLine,
  sparkListPollMs,
  switcherPollMs,
} from './remote-sparks-copy.ts';

const LOCAL = { name: null, defaultName: 'Hazel’s MacBook', icon: null };
const SETTLE = { timeout: 3000 };
const CELLAR_ID = '33333333-3333-4333-8333-333333333333';
const LOFT_ID = '44444444-4444-4444-8444-444444444444';
const STUDIO: RemoteSpark = {
  id: '11111111-1111-4111-8111-111111111111',
  name: 'Studio Mac',
  hostname: 'studio.tail1234.ts.net',
  reach: 'tailscale',
  paired: true,
  status: 'online',
  needsYou: 2,
  icon: null,
  createdAt: '2026-11-20T10:00:00Z',
  lastOpenedAt: '2026-11-24T10:00:00Z',
};
const ATTIC: RemoteSpark = {
  ...STUDIO,
  id: '22222222-2222-4222-8222-222222222222',
  name: 'Attic Mac',
  hostname: 'attic.tail1234.ts.net',
  paired: false,
  status: 'not-paired',
  needsYou: 0,
  lastOpenedAt: null,
};

interface Call {
  method: string;
  path: string;
  body: unknown;
}

function serve(list: RemoteSparkList): Call[] {
  const calls: Call[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: unknown, init?: RequestInit) => {
      const method = init?.method ?? 'GET';
      if (method !== 'GET') {
        calls.push({
          method,
          path: String(url),
          body: typeof init?.body === 'string' ? JSON.parse(init.body) : null,
        });
      }
      return new Response(JSON.stringify(method === 'GET' ? list : {}), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }),
  );
  return calls;
}

async function show() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <OtherSparks ownHostname="mine.tail1234.ts.net" />
    </QueryClientProvider>,
  );
  await waitFor(() => expect(client.isFetching()).toBe(0), SETTLE);
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  localStorage.clear();
});

describe('OtherSparks', () => {
  it('says what the card is for and offers to add the first Spark', async () => {
    serve({ available: true, local: LOCAL, sparks: [] });
    await show();
    expect(screen.getByText(OTHER_SPARKS_INTRO)).toBeTruthy();
    expect(screen.getByText(OTHER_SPARKS_EMPTY)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Add a computer' })).toBeTruthy();
  });

  it('shows one line and no Add button outside the Mac app', async () => {
    serve({ available: false, local: LOCAL, sparks: [STUDIO] });
    await show();
    expect(screen.getByText(OTHER_SPARKS_UNAVAILABLE)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Add a computer' })).toBeNull();
    expect(screen.queryByText('Studio Mac')).toBeNull();
  });

  it('shows each status as a word and how many requests wait', async () => {
    const cellar: RemoteSpark = { ...STUDIO, id: CELLAR_ID, name: 'Cellar Mac', status: 'offline' };
    const loft: RemoteSpark = { ...cellar, id: LOFT_ID, name: 'Loft Mac', status: 'checking' };
    serve({
      available: true,
      local: LOCAL,
      sparks: [STUDIO, ATTIC, { ...cellar, needsYou: 0 }, loft],
    });
    await show();
    const rows = screen.getAllByRole('listitem').slice(1);
    const words = ['Online', 'Not paired yet', 'Offline', 'Checking'];
    rows.forEach((row, index) => {
      const status = within(row).getByText(words[index]!);
      expect(status.getAttribute('data-status')).toBe(
        ['online', 'not-paired', 'offline', 'checking'][index],
      );
      expect(status.querySelector('svg, .spin')).toBeTruthy();
    });
    expect(within(rows[0]!).getByText('2 waiting')).toBeTruthy();
    expect(within(rows[1]!).queryByText(/waiting$/)).toBeNull();
    expect(within(rows[2]!).queryByText(/waiting$/)).toBeNull();
    expect(within(rows[3]!).getByText('2 waiting')).toBeTruthy();
  });

  it('tags a custom domain with an icon and words, and says it is not checked', async () => {
    const cabin: RemoteSpark = {
      ...STUDIO,
      id: CELLAR_ID,
      name: 'Cabin Mac',
      hostname: 'spark.example.com',
      reach: 'custom',
    };
    serve({ available: true, local: LOCAL, sparks: [STUDIO, cabin] });
    await show();
    const [studio, custom] = screen.getAllByRole('listitem').slice(1);
    const tag = within(custom!).getByText('Custom domain');
    expect(tag.querySelector('svg')).toBeTruthy();
    expect(within(custom!).getByText('spark.example.com · Not checked by Spark')).toBeTruthy();
    expect(within(studio!).queryByText('Custom domain')).toBeNull();
    expect(within(studio!).queryByText(/Not checked by Spark/)).toBeNull();
  });

  it('opens the Add dialog when it was asked for from elsewhere', async () => {
    serve({ available: true, local: LOCAL, sparks: [STUDIO] });
    requestAddSpark();
    await show();
    expect(screen.getByRole('dialog', { name: 'Add a computer' })).toBeTruthy();
  });

  it('shows a paired and a waiting Spark with their state in words', async () => {
    serve({ available: true, local: LOCAL, sparks: [STUDIO, ATTIC] });
    await show();
    const [, studio, attic] = screen.getAllByRole('listitem');
    expect(within(studio!).getByText('Online')).toBeTruthy();
    expect(within(studio!).getByText(/studio\.tail1234\.ts\.net · Last opened /)).toBeTruthy();
    expect(within(attic!).getByText('Not paired yet')).toBeTruthy();
    expect(within(attic!).getByText(/Last opened: Never/)).toBeTruthy();
    expect(within(attic!).getByRole('button', { name: 'Open Attic Mac' })).toBeTruthy();
    fireEvent.click(within(attic!).getByRole('button', { name: 'Actions for Attic Mac' }));
    const menu = screen.getByRole('menu', { name: 'Actions for Attic Mac' });
    expect(
      within(menu)
        .getAllByRole('menuitem')
        .map((item) => item.textContent),
    ).toEqual(['Open in new window', 'Rename', 'Change icon…', 'Remove…']);
  });

  it('says what a computer that is still connecting waits for, with an icon', async () => {
    const access: RemoteSpark = {
      ...ATTIC,
      id: CELLAR_ID,
      name: 'Cabin Mac',
      status: 'signing-in',
    };
    const confirm: RemoteSpark = { ...ATTIC, id: LOFT_ID, name: 'Loft Mac', status: 'confirming' };
    serve({ available: true, local: LOCAL, sparks: [access, confirm] });
    await show();
    const [, cabin, loft] = screen.getAllByRole('listitem');
    const signIn = within(cabin!).getByText(
      'Waiting for sign-in · finish Cloudflare’s emailed code in the window',
    );
    expect(signIn.getAttribute('data-status')).toBe('signing-in');
    expect(signIn.getAttribute('role')).toBe('status');
    expect(signIn.querySelector('svg')).toBeTruthy();
    const waiting = within(loft!).getByText('Waiting for confirmation on Loft Mac');
    expect(waiting.getAttribute('data-status')).toBe('confirming');
    expect(waiting.querySelector('svg')).toBeTruthy();
  });

  it('opens a saved Spark', async () => {
    const calls = serve({ available: true, local: LOCAL, sparks: [STUDIO] });
    await show();
    fireEvent.click(screen.getByRole('button', { name: 'Open Studio Mac' }));
    await waitFor(() => expect(calls).toHaveLength(1), SETTLE);
    expect(calls[0]).toMatchObject({
      method: 'POST',
      path: `/api/remote-sparks/${STUDIO.id}/open`,
      body: { place: 'here' },
    });
  });

  it('opens a saved Spark in a window of its own from the actions menu', async () => {
    const calls = serve({ available: true, local: LOCAL, sparks: [STUDIO] });
    await show();
    const actions = screen.getByRole('button', { name: 'Actions for Studio Mac' });
    fireEvent.click(actions);
    fireEvent.click(screen.getByRole('menuitem', { name: 'Open in new window' }));
    await waitFor(() => expect(calls).toHaveLength(1), SETTLE);
    expect(calls[0]).toEqual({
      method: 'POST',
      path: `/api/remote-sparks/${STUDIO.id}/open`,
      body: { place: 'window' },
    });
    expect(document.activeElement).toBe(actions);
  });

  it('renames a saved Spark', async () => {
    const calls = serve({ available: true, local: LOCAL, sparks: [STUDIO] });
    await show();
    fireEvent.click(screen.getByRole('button', { name: 'Actions for Studio Mac' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Rename' }));
    fireEvent.change(screen.getByLabelText('New name for Studio Mac'), {
      target: { value: ' Garage Mac ' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(calls).toHaveLength(1), SETTLE);
    expect(calls[0]).toMatchObject({ method: 'PATCH', body: { name: 'Garage Mac' } });
  });

  it('asks before removing and says what removing does on both computers', async () => {
    const calls = serve({ available: true, local: LOCAL, sparks: [STUDIO] });
    await show();
    const actions = screen.getByRole('button', { name: 'Actions for Studio Mac' });
    const chooseRemove = () => {
      fireEvent.click(actions);
      fireEvent.click(screen.getByRole('menuitem', { name: 'Remove…' }));
    };
    chooseRemove();
    const dialog = screen.getByRole('alertdialog', { name: 'Remove Studio Mac?' });
    expect(
      within(dialog).getByText(
        'Removing deletes this computer’s saved sign-in for Studio Mac. Spark also asks Studio Mac to end this computer’s access. If that computer is asleep or offline, revoke this computer there.',
      ),
    ).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(document.activeElement).toBe(actions);
    expect(calls).toHaveLength(0);

    chooseRemove();
    fireEvent.click(
      within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Remove' }),
    );
    await waitFor(() => expect(calls).toHaveLength(1), SETTLE);
    expect(calls[0]).toMatchObject({ method: 'DELETE', path: `/api/remote-sparks/${STUDIO.id}` });
  });
});

describe('lastOpenedLine', () => {
  it('names the time, or says never', () => {
    const now = new Date('2026-11-24T13:00:00Z').getTime();
    expect(lastOpenedLine(STUDIO, now)).toBe('Last opened 3 h ago');
    expect(lastOpenedLine(ATTIC, now)).toBe('Last opened: Never');
  });
});

describe('sparkListPollMs', () => {
  const list = (status: RemoteSpark['status']): RemoteSparkList => ({
    available: true,
    local: LOCAL,
    sparks: [STUDIO, { ...ATTIC, status }],
  });

  it('checks more often only while a computer is signing in or waiting for a confirmation', () => {
    expect(sparkListPollMs(undefined, false)).toBe(5000);
    expect(sparkListPollMs(list('not-paired'), false)).toBe(5000);
    expect(sparkListPollMs(list('signing-in'), false)).toBe(1500);
    expect(sparkListPollMs(list('confirming'), false)).toBe(1500);
  });

  it('stops while the page is hidden', () => {
    expect(sparkListPollMs(list('confirming'), true)).toBe(false);
  });
});

describe('switcherPollMs', () => {
  const list = (sparks: RemoteSpark[], available = true): RemoteSparkList => ({
    available,
    local: LOCAL,
    sparks,
  });

  it('does not check once it knows no computer is saved', () => {
    expect(switcherPollMs(list([]), false, true)).toBe(false);
  });

  it('keeps asking every 5 seconds until the list has loaded', () => {
    expect(switcherPollMs(undefined, false, false)).toBe(5000);
    expect(switcherPollMs(undefined, true, false)).toBe(false);
  });

  it('does not check once it knows other computers are unavailable', () => {
    expect(switcherPollMs(list([], false), false, false)).toBe(false);
    expect(switcherPollMs(list([STUDIO], false), false, true)).toBe(false);
  });

  it('checks once a minute with the menu closed and every 5 seconds while it is open', () => {
    expect(switcherPollMs(list([STUDIO]), false, false)).toBe(60_000);
    expect(switcherPollMs(list([STUDIO]), false, true)).toBe(5000);
  });

  it('checks often while a computer is connecting and never while the page is hidden', () => {
    const connecting = list([{ ...ATTIC, status: 'confirming' }]);
    expect(switcherPollMs(connecting, false, false)).toBe(1500);
    expect(switcherPollMs(connecting, true, true)).toBe(false);
  });
});

describe('phaseLine', () => {
  it('has a sentence only for the two connecting states', () => {
    expect(phaseLine({ status: 'online', name: 'Studio Mac' })).toBeNull();
    expect(phaseLine({ status: 'not-paired', name: 'Studio Mac' })).toBeNull();
    expect(phaseLine({ status: 'confirming', name: 'Studio Mac' })).toBe(
      'Waiting for confirmation on Studio Mac',
    );
  });
});
