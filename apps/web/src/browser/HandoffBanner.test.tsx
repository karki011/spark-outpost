// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import type { ConversationDetail } from '@spark-outpost/contracts';
import { createApprovalsApi } from '../api/approvals.ts';
import { queryKeys } from '../api/client.ts';
import { HandoffBanner } from './HandoffBanner.tsx';
import { LOCAL_CONNECTION } from '../places/place-connection.ts';
import { apiFor } from '../places/place-queries.ts';

const approvalsApi = apiFor(LOCAL_CONNECTION, createApprovalsApi);

const CHAT = '00000000-0000-4000-8000-0000000000c1';
const CARD = '00000000-0000-4000-8000-0000000000a1';

const detail = (status: string) =>
  ({ approvals: [{ id: CARD, status }] }) as unknown as ConversationDetail;

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it('keeps the sign-in card answered when an older refresh of the chat arrives late', async () => {
  const client = new QueryClient();
  const queryKey = queryKeys.conversation(CHAT);
  client.setQueryData(queryKey, detail('pending'));
  let arrive: (value: ConversationDetail) => void = () => undefined;
  const late = client
    .fetchQuery({
      queryKey,
      queryFn: () =>
        new Promise<ConversationDetail>((resolve) => {
          arrive = resolve;
        }),
    })
    .catch(() => undefined);
  vi.spyOn(approvalsApi, 'decide').mockResolvedValue({
    id: CARD,
    status: 'allowed',
  } as unknown as Awaited<ReturnType<typeof approvalsApi.decide>>);

  render(
    <QueryClientProvider client={client}>
      <HandoffBanner
        chatId={CHAT}
        handoff={{ agent: 'Claude', site: 'https://example.com', approvalId: CARD }}
      />
    </QueryClientProvider>,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Done' }));
  const status = () => client.getQueryData<ConversationDetail>(queryKey)?.approvals[0]?.status;
  await waitFor(() => expect(status()).toBe('allowed'));

  arrive(detail('pending'));
  await late;
  expect(status()).toBe('allowed');
});
