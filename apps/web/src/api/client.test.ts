import { afterEach, describe, expect, it, vi } from 'vitest';
import { createApi, newDraftId } from './client.ts';
import { LOCAL_CONNECTION } from '../places/place-connection.ts';
import { apiFor } from '../places/place-queries.ts';

const api = apiFor(LOCAL_CONNECTION, createApi);

const DEFAULTS = {
  provider: 'claude',
  model: null,
  effort: null,
  permission: 'ask',
  level: 'hands-off',
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function serverWithoutChats(): string[] {
  const calls: string[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      const method = init?.method ?? 'GET';
      calls.push(`${method} ${url}`);
      if (method === 'GET' && url.startsWith('/api/conversations/')) {
        return json({ error: 'Conversation not found.' }, 404);
      }
      return json(DEFAULTS);
    }),
  );
  return calls;
}

afterEach(() => vi.unstubAllGlobals());

describe('draft conversations', () => {
  it('builds a new chat locally instead of asking the server for it', async () => {
    const calls = serverWithoutChats();
    const id = newDraftId();
    const detail = await api.getConversation(id);
    expect(detail.conversation.id).toBe(id);
    expect(detail.messages).toEqual([]);
    expect(calls).toEqual(['GET /api/chat-settings/defaults']);
  });

  it('fetches the chat from the server once a settings change has created it', async () => {
    const calls = serverWithoutChats();
    const id = newDraftId();
    await api.updateChatSettings(id, { projectIds: [] });
    await api.getConversation(id);
    expect(calls).toContain(`GET /api/conversations/${id}`);
  });

  it('fetches the chat when it stopped being a draft while its defaults loaded', async () => {
    vi.resetModules();
    const fresh = await import('./client.ts');
    const freshPlaces = await import('../places/place-queries.ts');
    const freshLocal = await import('../places/place-connection.ts');
    const freshApi = freshPlaces.apiFor(freshLocal.LOCAL_CONNECTION, fresh.createApi);
    const calls: string[] = [];
    let answer!: () => void;
    const held = new Promise<void>((resolve) => (answer = resolve));
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) => {
        calls.push(`${init?.method ?? 'GET'} ${url}`);
        if (url.endsWith('/chat-settings/defaults')) await held;
        return json(DEFAULTS);
      }),
    );
    const id = fresh.newDraftId();
    const opening = freshApi.getConversation(id).catch(() => undefined);
    fresh.forgetDraft(id);
    answer();
    await opening;
    expect(calls).toContain(`GET /api/conversations/${id}`);
  });

  it("sends a new chat's first message and settings changes as they are", async () => {
    serverWithoutChats();
    const id = newDraftId();
    await api.getConversation(id);
    const bodies: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string, init?: RequestInit) => {
        if (init?.method === 'PATCH') bodies.push(String(init.body));
        return json(DEFAULTS);
      }),
    );
    await api.updateChatSettings(id, { model: 'opus' });
    expect(bodies).toEqual(['{"model":"opus"}']);
  });
});

interface DetailServer {
  calls: (string | null)[];
  serve: (title: string, etag: string | null) => void;
}

async function serverWithChat(id: string): Promise<DetailServer> {
  serverWithoutChats();
  const draft = await api.getConversation(newDraftId());
  let etag: string | null = 'W/"v1"';
  let body = { ...draft, conversation: { ...draft.conversation, id, title: 'First' } };
  const server: DetailServer = {
    calls: [],
    serve: (title, next) => {
      etag = next;
      body = { ...body, conversation: { ...body.conversation, title } };
    },
  };
  vi.stubGlobal(
    'fetch',
    vi.fn(async (_url: string, init?: RequestInit) => {
      const asked = new Headers(init?.headers).get('If-None-Match');
      server.calls.push(asked);
      if (etag && asked === etag)
        return new Response(null, { status: 304, headers: { ETag: etag } });
      const response = json(body);
      if (etag) response.headers.set('ETag', etag);
      return response;
    }),
  );
  return server;
}

describe('fetching a chat that did not change', () => {
  it('asks with the version it holds and reuses the parsed chat on 304', async () => {
    const id = crypto.randomUUID();
    const server = await serverWithChat(id);
    const first = await api.getConversation(id);
    const second = await api.getConversation(id);
    expect(server.calls).toEqual([null, 'W/"v1"']);
    expect(second).toBe(first);
  });

  it('reuses the parsed chat when a full answer carries the version it holds', async () => {
    const id = crypto.randomUUID();
    const server = await serverWithChat(id);
    const first = await api.getConversation(id);
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('not read', { status: 200, headers: { ETag: 'W/"v1"' } })),
    );
    expect(await api.getConversation(id)).toBe(first);
    expect(server.calls).toEqual([null]);
  });

  it('parses the new chat when the version changed, and holds that one next', async () => {
    const id = crypto.randomUUID();
    const server = await serverWithChat(id);
    await api.getConversation(id);
    server.serve('Second', 'W/"v2"');
    const changed = await api.getConversation(id);
    expect(changed.conversation.title).toBe('Second');
    expect(await api.getConversation(id)).toBe(changed);
    expect(server.calls).toEqual([null, 'W/"v1"', 'W/"v2"']);
  });

  it('always parses when the server sends no version', async () => {
    const id = crypto.randomUUID();
    const server = await serverWithChat(id);
    await api.getConversation(id);
    server.serve('Second', null);
    const second = await api.getConversation(id);
    const third = await api.getConversation(id);
    expect(third).not.toBe(second);
    expect(third).toEqual(second);
    expect(server.calls).toEqual([null, 'W/"v1"', null]);
  });
});

describe('a saved chat that left the chat list', () => {
  async function chatOnServer(archivedAt: string | null) {
    serverWithoutChats();
    const draft = await api.getConversation(newDraftId());
    const id = crypto.randomUUID();
    const body = { ...draft, conversation: { ...draft.conversation, id, archivedAt } };
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => json(body)),
    );
    return id;
  }

  it('is gone when the server no longer has it', async () => {
    serverWithoutChats();
    expect(await api.conversationGone(crypto.randomUUID())).toBe(true);
  });

  it('is gone when it was archived', async () => {
    expect(await api.conversationGone(await chatOnServer('2026-12-13T10:00:00Z'))).toBe(true);
  });

  it('stays when it is still active', async () => {
    expect(await api.conversationGone(await chatOnServer(null))).toBe(false);
  });
});
