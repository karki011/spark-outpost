// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { TicketConnection, TicketConnections } from '@spark-outpost/contracts';
import { createSetupDraftsApi } from '../setup-drafts/setup-drafts-api.ts';
import { ConnectTickets } from './ConnectTickets.tsx';
import { createTicketsApi } from './tickets-api.ts';
import { LOCAL_CONNECTION } from '../places/place-connection.ts';
import { apiFor } from '../places/place-queries.ts';

const setupDraftsApi = apiFor(LOCAL_CONNECTION, createSetupDraftsApi);
const ticketsApi = apiFor(LOCAL_CONNECTION, createTicketsApi);

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const SERVICENOW = {
  source: 'servicenow',
  keySaved: true,
  account: 'svc',
  siteUrl: 'https://acme.service-now.com',
} as TicketConnection;

function serviceNowWith(reach: 'reachable' | 'denied'): TicketConnections {
  const type = { on: reach === 'reachable', reach };
  return {
    connections: [
      {
        ...SERVICENOW,
        servicenow: {
          types: { incident: type, request: type, change: type, problem: type },
        },
      } as TicketConnection,
    ],
  } as TicketConnections;
}

function show() {
  vi.spyOn(setupDraftsApi, 'list').mockResolvedValue({ drafts: [] });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <ConnectTickets />
    </QueryClientProvider>,
  );
}

async function connectServiceNow() {
  fireEvent.click(screen.getByRole('button', { name: 'Connect ServiceNow' }));
  const form = await screen.findByRole('form', { name: 'Connect ServiceNow' });
  fireEvent.change(screen.getByLabelText('Instance'), { target: { value: 'acme' } });
  fireEvent.change(screen.getByLabelText('Username'), { target: { value: 'svc' } });
  fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'secret-pass' } });
  fireEvent.submit(form);
}

describe('ConnectTickets', () => {
  it('offers the connect buttons again when a saved ServiceNow reaches no record type', async () => {
    vi.spyOn(ticketsApi, 'connect').mockResolvedValue(serviceNowWith('denied'));
    show();
    await connectServiceNow();
    expect(
      await screen.findByText(
        'Connected, but no record types are reachable. Check the account’s access, then try again.',
        undefined,
        { timeout: 5000 },
      ),
    ).toBeTruthy();
    await waitFor(() =>
      expect(screen.queryByRole('form', { name: 'Connect ServiceNow' })).toBeNull(),
    );
    expect(
      (await screen.findByRole('button', { name: 'Connect ServiceNow' })).hasAttribute('disabled'),
    ).toBe(false);
  });

  it('shows no note when a record type is reachable', async () => {
    vi.spyOn(ticketsApi, 'connect').mockResolvedValue(serviceNowWith('reachable'));
    show();
    await connectServiceNow();
    await new Promise((resolve) => setTimeout(resolve, 3000));
    expect(screen.queryByText(/no record types are reachable/)).toBeNull();
  });
});
