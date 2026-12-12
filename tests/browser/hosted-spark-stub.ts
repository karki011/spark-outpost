import { randomBytes, randomUUID } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { HostedCard, HostedEntry, HostedRunView } from '../../packages/contracts/src/index.ts';

export const STUB_SPARK_NAME = 'Team Spark';
export const STUB_REPOSITORY = { id: 'github.com/acme/web', name: 'acme/web' };

interface StubChat {
  id: string;
  title: string;
  working: boolean;
  entries: HostedEntry[];
  cards: HostedCard[];
  stopped: boolean;
}

interface StubState {
  codes: Set<string>;
  tokens: Set<string>;
  revoked: number;
  chats: Map<string, StubChat>;
}

const fresh = (): StubState => ({
  codes: new Set(),
  tokens: new Set(),
  revoked: 0,
  chats: new Map(),
});

let state = fresh();

const secret = () => randomBytes(32).toString('base64url');

function send(res: ServerResponse, status: number, value: unknown) {
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(value === null ? '' : JSON.stringify(value));
}

async function json(req: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(chunk as Buffer);
  const text = Buffer.concat(chunks).toString('utf8');
  return text ? (JSON.parse(text) as Record<string, unknown>) : {};
}

function signedIn(req: IncomingMessage): boolean {
  const token = /^Bearer (.+)$/.exec(req.headers.authorization ?? '')?.[1];
  return token !== undefined && state.tokens.has(token);
}

function message(role: 'user' | 'assistant', text: string): HostedEntry {
  return {
    kind: 'message',
    id: randomUUID(),
    role,
    askedBy: role === 'user' ? 'you' : null,
    text,
    at: new Date().toISOString(),
  };
}

function view(chat: StubChat): HostedRunView {
  const status = chat.cards.length > 0 ? 'needs_you' : chat.working ? 'working' : 'done';
  return {
    id: chat.id,
    title: chat.title,
    owner: 'Maya',
    canAct: true,
    startedByYou: true,
    status: chat.stopped ? 'stopped' : status,
    working: chat.working,
    publish: null,
    branch: null,
    pull: null,
    entries: chat.entries,
    cards: chat.cards,
  };
}

export function handlesHostedSpark(path: string): boolean {
  return (
    path.startsWith('/api/hosted/') ||
    path.startsWith('/api/spark-run/') ||
    path.startsWith('/hosted-test/')
  );
}

async function control(req: IncomingMessage, res: ServerResponse, path: string) {
  if (path === '/hosted-test/reset') {
    state = fresh();
    return send(res, 200, { ok: true });
  }
  if (path === '/hosted-test/state') {
    return send(res, 200, {
      tokens: state.tokens.size,
      revoked: state.revoked,
      chats: [...state.chats.values()],
    });
  }
  const [, , action, id] = path.split('/');
  const chat = state.chats.get(id ?? '');
  if (!chat) return send(res, 404, { error: 'No such chat.' });
  const body = await json(req);
  if (action === 'reply') {
    chat.entries.push({
      kind: 'steps',
      id: `steps-${chat.entries.length}`,
      steps: [{ name: 'Read src/settings.tsx', done: true }],
      more: 0,
    });
    chat.entries.push(message('assistant', String(body.text ?? 'Done.')));
    chat.working = body.working === true;
  }
  if (action === 'card') {
    chat.cards.push({
      id: randomUUID(),
      title: 'Run pnpm test',
      detail: 'pnpm test',
      answerable: true,
      reason: null,
    });
  }
  return send(res, 200, view(chat));
}

async function chatAction(req: IncomingMessage, res: ServerResponse, path: string) {
  const [, , , , id, action, cardId] = path.split('/');
  const chat = state.chats.get(id ?? '');
  if (!chat) return send(res, 404, { error: 'Run not found.' });
  if (action === 'view') return send(res, 200, view(chat));
  const body = await json(req);
  if (action === 'messages') {
    chat.entries.push(message('user', String(body.text)));
    chat.working = true;
    chat.stopped = false;
    return send(res, 201, view(chat));
  }
  if (action === 'stop') {
    chat.working = false;
    chat.stopped = true;
    return send(res, 200, view(chat));
  }
  if (action === 'cards') {
    chat.cards = chat.cards.filter((card) => card.id !== cardId);
    return send(res, 200, view(chat));
  }
  return send(res, 404, { error: 'Not found.' });
}

export async function handleHostedSpark(req: IncomingMessage, res: ServerResponse, path: string) {
  if (path.startsWith('/hosted-test/')) return control(req, res, path);
  const url = new URL(req.url ?? '', 'http://stub');
  if (path === '/api/hosted/app/authorize') {
    const code = secret();
    state.codes.add(code);
    const back = new URL(url.searchParams.get('redirect_uri') ?? '');
    back.searchParams.set('code', code);
    back.searchParams.set('state', url.searchParams.get('state') ?? '');
    res.writeHead(302, { location: back.toString() }).end();
    return;
  }
  if (path === '/api/hosted/app/token') {
    const body = await json(req);
    if (!state.codes.delete(String(body.code))) return send(res, 400, { error: 'Bad code.' });
    const token = secret();
    state.tokens.add(token);
    return send(res, 200, { token, expiresAt: new Date(Date.now() + 86_400_000).toISOString() });
  }
  if (!signedIn(req)) return send(res, 401, { error: 'Sign in again.' });
  if (path === '/api/hosted/me') {
    return send(res, 200, {
      email: 'maya@example.com',
      name: 'Maya',
      role: 'member',
      sparkName: STUB_SPARK_NAME,
    });
  }
  if (path === '/api/hosted/app/sign-out') {
    const token = /^Bearer (.+)$/.exec(req.headers.authorization ?? '')![1]!;
    state.tokens.delete(token);
    state.revoked += 1;
    return send(res, 204, null);
  }
  if (path === '/api/spark-run/new-run' && req.method === 'GET') {
    return send(res, 200, { canStart: true, reason: null, repositories: [STUB_REPOSITORY] });
  }
  if (path === '/api/spark-run/new-run') {
    const body = await json(req);
    const task = String(body.task);
    state.chats.set(String(body.id), {
      id: String(body.id),
      title: task.split('\n')[0]!.slice(0, 80),
      working: true,
      entries: [message('user', task)],
      cards: [],
      stopped: false,
    });
    return send(res, 201, { id: body.id });
  }
  if (path.startsWith('/api/spark-run/chats/')) return chatAction(req, res, path);
  return send(res, 404, { error: 'Not found.' });
}
