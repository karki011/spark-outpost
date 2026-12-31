// @vitest-environment jsdom
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EMPTY_CONVERSATION_USAGE, type ConversationDetail } from '@spark-outpost/contracts';
import { createApi, apiOf, queryKeys, useApi } from '../api/client.ts';
import { useAppEvents } from '../app/live/use-app-events.ts';
import { runStreamClient } from '../chat/use-run-stream.ts';
import { rememberedRemoteClient } from '../app/connection/remote-hint.ts';
import { usePaneRemote } from '../phone/use-pane-remote.ts';
import { OtherPlacesContext, PlaceScope, usePlace } from './PlaceScope.tsx';
import { createPlaceQueries } from './place-queries.ts';
import { LOCAL_PLACE_ID } from './place.ts';
import {
  STUDIO,
  STUDIO_TOKEN,
  chat,
  fakeStudio,
  stubLocalStreams,
  stubServers,
  type FakePlace,
  type FakeStream,
  type SeenRequest,
} from './places-test-support.ts';
import { LOCAL_CONNECTION } from './place-connection.ts';
import { apiFor } from './place-queries.ts';

const api = apiFor(LOCAL_CONNECTION, createApi);

const HERE = '0198c0de-0000-7000-8000-0000000000a1';
const THERE = '0198c0de-0000-7000-8000-0000000000b1';
const RUN = '0198c0de-0000-7000-8000-0000000000c1';
const LOCAL_LIST = '/api/conversations';
const STUDIO_LIST = 'https://studio.example/api/conversations';
const SESSION = {
  device: null,
  address: null,
  switches: {},
  cardAnswering: 'allowed',
  passkey: false,
};

function detail(id: string, title: string): ConversationDetail {
  return {
    conversation: chat(id, title),
    messages: [],
    runs: [],
    activity: {},
    settings: {
      provider: 'claude',
      model: null,
      effort: null,
      permission: 'ask',
      agentMode: null,
      options: {},
      level: 'hands-off',
    },
    usageTotals: EMPTY_CONVERSATION_USAGE,
    tasks: [],
    approvals: [],
  };
}

let seen: SeenRequest[];
let localStreams: FakeStream[];
let studio: FakePlace;
let here: QueryClient;
let there: QueryClient;

const asked = (url: string) => seen.filter((request) => request.url === url);

beforeEach(() => {
  localStorage.clear();
  seen = stubServers({
    [LOCAL_LIST]: [chat(HERE, 'Chat on this computer')],
    [STUDIO_LIST]: [chat(THERE, 'Chat on the studio Mac')],
    [`/api/conversations/${HERE}`]: detail(HERE, 'Chat on this computer'),
    [`https://studio.example/api/conversations/${HERE}`]: detail(HERE, 'Same id on the studio Mac'),
    '/api/remote/session': { ...SESSION, remote: false },
    'https://studio.example/api/remote/session': { ...SESSION, remote: false },
  });
  localStreams = stubLocalStreams();
  studio = fakeStudio();
  here = new QueryClient();
  there = createPlaceQueries(studio.connection);
});

afterEach(() => {
  cleanup();
  here.clear();
  there.clear();
  vi.unstubAllGlobals();
});

function Pane({ name }: { name: string }) {
  const place = usePlace();
  const placeApi = useApi();
  const chats = useQuery({
    queryKey: queryKeys.conversations,
    queryFn: placeApi.listConversations,
  });
  const { remote } = usePaneRemote();
  useAppEvents();
  return (
    <section aria-label={name}>
      <p>{`${place.name}, ${remote ? 'remote' : 'not remote'}`}</p>
      <ul>
        {chats.data?.map((found) => (
          <li key={found.id}>{found.title}</li>
        ))}
      </ul>
    </section>
  );
}

function renderSplit(right: string) {
  render(
    <QueryClientProvider client={here}>
      <OtherPlacesContext value={[there]}>
        <PlaceScope placeId={LOCAL_PLACE_ID}>
          <Pane name="Left chat" />
        </PlaceScope>
        <PlaceScope placeId={right}>
          <Pane name="Right chat" />
        </PlaceScope>
      </OtherPlacesContext>
    </QueryClientProvider>,
  );
}

const items = (name: string) =>
  [...screen.getByRole('region', { name }).querySelectorAll('li')].map((item) => item.textContent);

describe('the default place', () => {
  it('is this computer for a cache nobody bound and for the shared api object', async () => {
    expect(apiOf(here)).toBe(api);
    await here.fetchQuery({
      queryKey: queryKeys.conversations,
      queryFn: apiOf(here).listConversations,
    });
    expect(seen).toEqual([{ url: LOCAL_LIST, headers: { 'Content-Type': 'application/json' } }]);
    expect(here.getQueryCache().getAll()[0]?.queryKey).toEqual(['conversations']);
  });
});

describe('a split with this computer on the left and another on the right', () => {
  it('reads each pane from its own computer into its own cache', async () => {
    renderSplit(STUDIO.id);
    await waitFor(() => expect(items('Left chat')).toEqual(['Chat on this computer']));
    await waitFor(() => expect(items('Right chat')).toEqual(['Chat on the studio Mac']));
    expect(here.getQueryData(queryKeys.conversations)).toEqual([
      expect.objectContaining({ id: HERE }),
    ]);
    expect(there.getQueryData(queryKeys.conversations)).toEqual([
      expect.objectContaining({ id: THERE }),
    ]);
    expect(
      JSON.stringify(
        here
          .getQueryCache()
          .getAll()
          .map((query) => query.state.data),
      ),
    ).not.toContain('studio');
    expect(asked(LOCAL_LIST).map((request) => request.headers.Authorization)).toEqual([undefined]);
    expect(asked(STUDIO_LIST).map((request) => request.headers.Authorization)).toEqual([
      `Bearer ${STUDIO_TOKEN}`,
    ]);
  });

  it('marks only the other computer pane remote and keeps the page hint local', async () => {
    renderSplit(STUDIO.id);
    await waitFor(() => expect(asked('/api/remote/session')).toHaveLength(1));
    await waitFor(() => expect(asked('https://studio.example/api/remote/session')).toHaveLength(1));
    expect(screen.getByRole('region', { name: 'Left chat' }).textContent).toContain(
      'This computer, not remote',
    );
    expect(screen.getByRole('region', { name: 'Right chat' }).textContent).toContain(
      'Studio Mac, remote',
    );
    expect(rememberedRemoteClient()).toBe(false);
  });

  it('refreshes only the cache of the computer an event came from', async () => {
    renderSplit(STUDIO.id);
    await waitFor(() => expect(items('Right chat')).toHaveLength(1));
    await waitFor(() => expect(items('Left chat')).toHaveLength(1));
    expect(localStreams.map((stream) => stream.url)).toEqual(['/api/events']);
    expect(studio.streams.map((stream) => stream.url)).toEqual([
      'https://studio.example/api/events',
    ]);
    studio.streams[0]!.send({ kind: 'conversation', conversationId: THERE, runId: null });
    await waitFor(() => expect(asked(STUDIO_LIST)).toHaveLength(2));
    expect(asked(LOCAL_LIST)).toHaveLength(1);
    localStreams[0]!.send({ kind: 'conversation', conversationId: HERE, runId: null });
    await waitFor(() => expect(asked(LOCAL_LIST)).toHaveLength(2));
    expect(asked(STUDIO_LIST)).toHaveLength(2);
  });

  it('shows nothing and asks nothing for a computer that is not connected', async () => {
    renderSplit('place-unknown');
    await waitFor(() => expect(items('Left chat')).toHaveLength(1));
    expect(screen.queryByRole('region', { name: 'Right chat' })).toBeNull();
    expect(seen.every((request) => request.url.startsWith('/api/'))).toBe(true);
    expect(studio.streams).toEqual([]);
  });
});

describe('run streams', () => {
  it('open on the computer that runs the chat and refresh only its cache', async () => {
    here.setQueryData(queryKeys.conversations, []);
    there.setQueryData(queryKeys.conversations, []);
    runStreamClient(there).subscribe(RUN, THERE, { event: () => undefined });
    await Promise.resolve();
    expect(localStreams).toEqual([]);
    expect(studio.streams.map((stream) => stream.url)).toEqual([
      `https://studio.example/api/run-events?runs=${RUN}:0`,
    ]);
    studio.streams[0]!.send({
      runId: RUN,
      seq: 1,
      event: { type: 'RUN_FINISHED', runId: RUN, threadId: THERE },
    });
    expect(there.getQueryState(queryKeys.conversations)?.isInvalidated).toBe(true);
    expect(here.getQueryState(queryKeys.conversations)?.isInvalidated).toBe(false);
  });

  it('open on the page origin for this computer', async () => {
    runStreamClient(here).subscribe(RUN, HERE, { event: () => undefined });
    await Promise.resolve();
    expect(localStreams.map((stream) => stream.url)).toEqual([`/api/run-events?runs=${RUN}:0`]);
    expect(studio.streams).toEqual([]);
  });
});

describe('a chat kept for reuse', () => {
  it('is never offered to another computer that has a chat with the same id', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string, init?: RequestInit) => {
        seen.push({ url, headers: { ...(init?.headers as Record<string, string>) } });
        const title = url.startsWith('https://studio.example') ? 'Studio copy' : 'Local copy';
        return Promise.resolve(
          new Response(JSON.stringify(detail(HERE, title)), { headers: { ETag: '"v1"' } }),
        );
      }),
    );
    const local = await apiOf(here).getConversation(HERE);
    const remote = await apiOf(there).getConversation(HERE);
    await apiOf(here).getConversation(HERE);
    expect(local.conversation.title).toBe('Local copy');
    expect(remote.conversation.title).toBe('Studio copy');
    expect(seen.map((request) => [request.url, request.headers['If-None-Match']])).toEqual([
      [`/api/conversations/${HERE}`, undefined],
      [`https://studio.example/api/conversations/${HERE}`, undefined],
      [`/api/conversations/${HERE}`, '"v1"'],
    ]);
  });
});
