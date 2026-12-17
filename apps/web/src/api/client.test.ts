import { afterEach, describe, expect, it, vi } from 'vitest';
import { api, draftDefaults, newDraftId } from './client.ts';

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

  it('saves only the new agent when a new chat with unconfirmed defaults switches agent', async () => {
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
    await api.updateChatSettings(id, { provider: 'codex' });
    expect(bodies).toEqual(['{"provider":"codex"}']);
  });

  it('saves the shown settings once when a model change and a send overlap', async () => {
    serverWithoutChats();
    const id = newDraftId();
    await api.getConversation(id);
    const bodies: string[] = [];
    const order: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string, init?: RequestInit) => {
        order.push(`${init?.method} asked`);
        if (init?.method === 'PATCH') bodies.push(String(init.body));
        await new Promise((resolve) => setTimeout(resolve, init?.method === 'PATCH' ? 20 : 0));
        order.push(`${init?.method} answered`);
        return init?.method === 'POST' ? json({ error: 'stop here' }, 500) : json(DEFAULTS);
      }),
    );
    await Promise.all([
      api.updateChatSettings(id, { model: 'opus' }),
      api.sendMessage(id, crypto.randomUUID(), 'hello').catch(() => undefined),
    ]);
    expect(bodies).toHaveLength(1);
    expect(JSON.parse(bodies[0]!)).toMatchObject({ provider: 'claude', model: 'opus' });
    expect(order).toEqual(['PATCH asked', 'PATCH answered', 'POST asked', 'POST answered']);
  });

  it('saves the defaults a new chat is about to show when its camp is set before it loads', async () => {
    serverWithoutChats();
    await api.getConversation(newDraftId());
    await vi.waitFor(() => expect(draftDefaults.pending()).toBe(false));
    const bodies: string[] = [];
    let answer!: () => void;
    const held = new Promise<void>((resolve) => (answer = resolve));
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) => {
        if (init?.method === 'PATCH') bodies.push(String(init.body));
        if (url.endsWith('/chat-settings/defaults')) await held;
        return json(DEFAULTS);
      }),
    );
    void api.getConversation(newDraftId());
    const id = newDraftId();
    await api.updateChatSettings(id, { projectIds: [] });
    answer();
    expect(JSON.parse(bodies[0]!)).toMatchObject({ provider: 'claude', projectIds: [] });
  });

  it('fetches the chat when it stopped being a draft while its defaults loaded', async () => {
    vi.resetModules();
    const fresh = await import('./client.ts');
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
    const opening = fresh.api.getConversation(id).catch(() => undefined);
    fresh.forgetDraft(id);
    answer();
    await opening;
    expect(calls).toContain(`GET /api/conversations/${id}`);
  });

  it.each([200, 500])(
    'saves the settings a new chat showed while its defaults are unconfirmed, and sends only if that worked (save answers %i)',
    async (saveStatus) => {
      serverWithoutChats();
      await api.getConversation(newDraftId());
      await vi.waitFor(() => expect(draftDefaults.pending()).toBe(false));
      const calls: string[] = [];
      let answer!: () => void;
      const held = new Promise<void>((resolve) => (answer = resolve));
      vi.stubGlobal(
        'fetch',
        vi.fn(async (url: string, init?: RequestInit) => {
          const method = init?.method ?? 'GET';
          calls.push(`${method} ${url} ${typeof init?.body === 'string' ? init.body : ''}`.trim());
          if (url.endsWith('/chat-settings/defaults')) {
            await held;
            return json({ ...DEFAULTS, provider: 'codex' });
          }
          if (method === 'PATCH') return json(DEFAULTS, saveStatus);
          return json({ error: 'stop here' }, 500);
        }),
      );
      const id = newDraftId();
      const shown = await api.getConversation(id);
      expect(shown.settings.provider).toBe('claude');
      await api.sendMessage(id, crypto.randomUUID(), 'hello').catch(() => undefined);
      answer();
      const patch = calls.findIndex((call) =>
        call.startsWith(`PATCH /api/conversations/${id}/settings`),
      );
      const post = calls.findIndex((call) =>
        call.startsWith(`POST /api/conversations/${id}/messages`),
      );
      expect(calls[patch]).toContain('"provider":"claude"');
      expect(patch).toBeGreaterThan(-1);
      if (saveStatus === 200) expect(post).toBeGreaterThan(patch);
      else expect(post).toBe(-1);
    },
  );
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
