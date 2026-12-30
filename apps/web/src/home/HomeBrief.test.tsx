// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BriefStrip } from '../tickets/BriefStrip.tsx';
import { createHomeApi } from './home-api.ts';
import { HomeBrief } from './HomeBrief.tsx';
import { LOCAL_CONNECTION } from '../places/place-connection.ts';
import { apiFor } from '../places/place-queries.ts';

const homeApi = apiFor(LOCAL_CONNECTION, createHomeApi);

const { pending } = vi.hoisted(() => ({
  pending: () => new Promise<never>(() => undefined),
}));

vi.mock('./home-api.ts', () => {
  const homeApi = { digest: vi.fn(pending), requestDigest: vi.fn(pending) };
  return { homeKeys: { digest: ['home', 'digest'] }, homeApi, createHomeApi: () => homeApi };
});
vi.mock('../tickets/tickets-api.ts', () => {
  const ticketsApi = {
    attentionSettings: vi.fn(pending),
    updateAttentionSettings: vi.fn(pending),
  };
  return {
    ticketKeys: { attentionSettings: ['tickets', 'attention'], inbox: ['tickets', 'inbox'] },
    ticketsApi,
    createTicketsApi: () => ticketsApi,
  };
});
vi.mock('./BriefSection.tsx', () => ({ BriefSection: () => <p>The brief</p> }));
vi.mock('../spark/use-voice.ts', () => ({ useVoice: () => null }));

const asked = vi.mocked(homeApi.requestDigest);

beforeEach(() => {
  localStorage.clear();
  asked.mockClear();
});
afterEach(cleanup);

function show(node: ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}>{node}</QueryClientProvider>);
}

function homeBrief() {
  show(
    <HomeBrief
      chats={[]}
      flagged={0}
      now={0}
      onOpenChat={() => undefined}
      onOpenId={() => undefined}
      onTickets={() => undefined}
    />,
  );
}

describe('who asks for the daily brief', () => {
  it('Home asks for nothing while its brief is collapsed', async () => {
    homeBrief();

    await screen.findByRole('button', { name: 'Daily brief' });
    expect(asked).not.toHaveBeenCalled();
  });

  it('Home asks once the brief is opened', async () => {
    homeBrief();

    fireEvent.click(await screen.findByRole('button', { name: 'Daily brief' }));

    await waitFor(() => expect(asked.mock.calls.map(([trigger]) => trigger)).toEqual(['open']));
    expect(screen.getByText('The brief')).toBeTruthy();
  });

  it('the Tickets strip asks for it itself, without Home', async () => {
    show(
      <BriefStrip
        tickets={[]}
        now={0}
        onSelect={() => undefined}
        onAction={() => undefined}
        onHome={() => undefined}
      />,
    );

    await waitFor(() => expect(asked.mock.calls.map(([trigger]) => trigger)).toEqual(['open']));
  });
});
