// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { RemoteDeviceKind, RemoteSparkLinks } from '@spark-outpost/contracts';
import { ComputerLinksGroup, ComputerLinksMenu } from './ComputerLinks.tsx';

const client = vi.hoisted(() => ({
  remote: true,
  kind: 'browser' as RemoteDeviceKind | undefined,
  otherComputers: true,
}));
vi.mock('../phone/use-remote-client.ts', () => ({
  useRemoteClient: () => ({
    remote: client.remote,
    allows: () => true,
    session: {
      remote: client.remote,
      device: client.remote ? { id: 'd', name: 'Phone', kind: client.kind } : null,
      switches: { otherComputers: client.otherComputers },
    },
  }),
}));

const SETTLE = { timeout: 3000 };
const STUDIO = {
  id: '11111111-1111-4111-8111-111111111111',
  name: 'Studio',
  hostname: 'studio.tail1234.ts.net',
  reach: 'tailscale',
  status: 'online',
  needsYou: 2,
} as const;
const CABIN = {
  id: '22222222-2222-4222-8222-222222222222',
  name: 'Cabin',
  hostname: 'spark.example.com',
  reach: 'custom',
  status: 'offline',
  needsYou: 0,
} as const;
const LINKS: RemoteSparkLinks = { local: { name: 'Desk' }, sparks: [STUDIO, CABIN] };

function serve(links: RemoteSparkLinks) {
  const paths: string[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: unknown) => {
      paths.push(String(url));
      return new Response(JSON.stringify(links), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }),
  );
  return paths;
}

async function show(part: 'menu' | 'group') {
  const queries = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={queries}>
      {part === 'menu' ? <ComputerLinksMenu /> : <ComputerLinksGroup />}
    </QueryClientProvider>,
  );
  await waitFor(() => expect(queries.isFetching()).toBe(0), SETTLE);
}

function openMenu() {
  fireEvent.click(screen.getByRole('button', { name: /^Desk/ }));
  return screen.getByRole('menu', { name: 'Computers' });
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  client.remote = true;
  client.kind = 'browser';
  client.otherComputers = true;
});

describe('Computers on a paired device', () => {
  it('asks for nothing and shows nothing while the switch is off', async () => {
    client.otherComputers = false;
    const paths = serve(LINKS);
    await show('menu');
    expect(screen.queryByRole('button')).toBeNull();
    expect(paths).toEqual([]);
  });

  it('asks for nothing and shows nothing on another Spark Outpost or a device of unknown kind', async () => {
    const paths = serve(LINKS);
    client.kind = 'spark';
    await show('menu');
    await show('group');
    client.kind = undefined;
    await show('menu');
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.queryByRole('link')).toBeNull();
    expect(paths).toEqual([]);
  });

  it('asks for nothing and shows nothing on the computer itself', async () => {
    client.remote = false;
    const paths = serve(LINKS);
    await show('menu');
    expect(screen.queryByRole('button')).toBeNull();
    expect(paths).toEqual([]);
  });

  it('shows nothing while no computer is saved', async () => {
    const paths = serve({ local: { name: 'Desk' }, sparks: [] });
    await show('menu');
    await show('group');
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.queryByRole('group')).toBeNull();
    expect(new Set(paths)).toEqual(new Set(['/api/remote-sparks/links']));
  });

  it('names this computer on the button and totals what waits on the others', async () => {
    serve(LINKS);
    await show('menu');
    const button = screen.getByRole('button', {
      name: 'Desk. 2 requests waiting on other computers',
    });
    expect(button.textContent).toBe('DComputers2');
    expect(button.getAttribute('aria-haspopup')).toBe('menu');
  });

  it('lists this computer checked, then each saved computer as a link to its address', async () => {
    serve(LINKS);
    await show('menu');
    const menu = openMenu();
    const own = within(menu).getByRole('menuitemradio', { name: 'Desk' });
    expect(own.getAttribute('aria-checked')).toBe('true');
    const items = within(menu).getAllByRole('menuitem');
    expect(
      items.map((item) => [item.tagName, item.getAttribute('href'), item.textContent]),
    ).toEqual([
      ['A', 'https://studio.tail1234.ts.net/', 'SStudioOnline2 waiting'],
      ['A', 'https://spark.example.com/', 'CCabinOffline'],
    ]);
    expect(items.every((item) => !item.hasAttribute('target'))).toBe(true);
    expect(items[0]!.querySelector('[data-status="online"] svg')).toBeTruthy();
  });

  it('shows no status for a computer whose reach is not known', async () => {
    serve({ ...LINKS, sparks: [{ ...LINKS.sparks[0]!, status: null, needsYou: 0 }] });
    await show('menu');
    const item = within(openMenu()).getByRole('menuitem');
    expect(item.textContent).toBe('SStudio');
  });

  it('has no Add or Manage item, no reach tag and no image', async () => {
    serve(LINKS);
    await show('menu');
    const menu = openMenu();
    expect(within(menu).queryByText(/Add a computer|Manage computers/)).toBeNull();
    expect(within(menu).queryByText('Custom domain')).toBeNull();
    expect(within(menu).queryByRole('separator')).toBeNull();
    expect(document.querySelector('img')).toBeNull();
  });

  it('moves through the links with the arrow keys and closes on Escape', async () => {
    serve(LINKS);
    await show('menu');
    const menu = openMenu();
    const own = within(menu).getByRole('menuitemradio', { name: 'Desk' });
    const items = within(menu).getAllByRole('menuitem');
    expect(document.activeElement).toBe(own);
    fireEvent.keyDown(own, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(items[0]);
    fireEvent.keyDown(items[0]!, { key: 'End' });
    expect(document.activeElement).toBe(items[1]);
    fireEvent.keyDown(items[1]!, { key: 'Escape' });
    expect(screen.queryByRole('menu')).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: /^Desk/ }));
  });

  it('lists the same links in the More sheet, with this computer marked and not a link', async () => {
    serve(LINKS);
    await show('group');
    const group = screen.getByRole('group', { name: 'Computers' });
    const links = within(group).getAllByRole('link');
    expect(links.map((link) => [link.getAttribute('href'), link.textContent])).toEqual([
      ['https://studio.tail1234.ts.net/', 'SStudioOnline2 waiting'],
      ['https://spark.example.com/', 'CCabinOffline'],
    ]);
    expect(within(group).getByText('This computer').closest('a')).toBeNull();
    expect(within(group).queryByRole('button')).toBeNull();
    expect(group.textContent).toContain('Desk');
  });
});
