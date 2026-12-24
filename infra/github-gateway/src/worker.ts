import { receive, type Hint } from './ingress.ts';

interface RoomState {
  acceptWebSocket(socket: WebSocket, tags: string[]): void;
  getWebSockets(tag?: string): WebSocket[];
  getTags(socket: WebSocket): string[];
  storage: {
    sql: {
      exec(
        query: string,
        ...params: (number | string)[]
      ): { rowsWritten: number; toArray(): { digest: string; user_id: string }[] };
    };
  };
}
declare const WebSocketPair: new () => { 0: WebSocket; 1: WebSocket };

interface Env {
  WEBHOOK_SECRET: string;
  ADMIN_TOKEN: string;
  REPO_ID: string;
  INSTALLATION_ID: string;
  HINTS: { send(hint: Hint): Promise<void> };
  ROOMS: { getByName(key: string): { fetch(request: Request): Promise<Response> } };
}

async function roomKey(env: Env) {
  const data = [env.INSTALLATION_ID, env.REPO_ID, env.ADMIN_TOKEN].join('/');
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(data));
  return Array.from(new Uint8Array(hash)).join('-');
}

async function authorized(request: Request, token: string) {
  const encoder = new TextEncoder();
  const auth = request.headers.get('Authorization');
  if (!auth || auth.length > 256) return false;
  const key = await crypto.subtle.generateKey({ name: 'HMAC', hash: 'SHA-256' }, false, [
    'sign',
    'verify',
  ]);
  const signature = await crypto.subtle.sign('HMAC', key, encoder.encode('Bearer ' + token));
  return crypto.subtle.verify('HMAC', key, signature, encoder.encode(auth));
}

export default {
  async fetch(request: Request, env: Env) {
    const path = new URL(request.url).pathname;
    if (
      !env.WEBHOOK_SECRET ||
      env.WEBHOOK_SECRET.length < 32 ||
      !/^[A-Za-z0-9_-]{32,128}$/.test(env.ADMIN_TOKEN) ||
      env.ADMIN_TOKEN === env.WEBHOOK_SECRET
    )
      return new Response(null, { status: 503 });
    if (path === '/v1/github')
      return receive(request, env.WEBHOOK_SECRET, env.REPO_ID, env.INSTALLATION_ID, (hint) =>
        env.HINTS.send(hint),
      );
    if (path === '/v1/grants' && ['POST', 'DELETE'].includes(request.method)) {
      if (!(await authorized(request, env.ADMIN_TOKEN))) return new Response(null, { status: 401 });
      const digest = request.headers.get('X-Device-Digest') ?? '';
      const user = request.headers.get('X-Github-User') ?? '';
      if (
        !/^[a-f0-9]{64}$/.test(digest) ||
        !/^[1-9]\d{0,15}$/.test(user) ||
        request.headers.get('X-Repo-Id') !== env.REPO_ID ||
        request.headers.get('X-Installation-Id') !== env.INSTALLATION_ID
      )
        return new Response(null, { status: 400 });
      return env.ROOMS.getByName(await roomKey(env)).fetch(
        new Request('https://room/grants', { method: request.method, headers: { digest, user } }),
      );
    }
    if (path !== '/v1/events' || request.method !== 'GET')
      return new Response(null, { status: 404 });
    if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket')
      return new Response(null, { status: 426 });
    const token = /^Bearer ([a-f0-9]{64})$/.exec(request.headers.get('Authorization') ?? '')?.[1];
    if (!token) return new Response(null, { status: 401 });
    const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token));
    const digest = Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, '0')).join(
      '',
    );
    return env.ROOMS.getByName(await roomKey(env)).fetch(
      new Request('https://room/events', { headers: { Upgrade: 'websocket', digest } }),
    );
  },
  async queue(batch: { messages: { body: Hint }[] }, env: Env) {
    const hints = batch.messages.map((m) => m.body).filter((h) => h.repoId === env.REPO_ID);
    if (!hints.length) return;
    const result = await env.ROOMS.getByName(await roomKey(env)).fetch(
      new Request('https://room/send', { method: 'POST', body: JSON.stringify(hints) }),
    );
    if (!result.ok) throw new Error('Could not relay GitHub updates');
  },
};

export class WatchRoom {
  constructor(private readonly state: RoomState) {
    const { sql } = state.storage;
    sql.exec(
      'CREATE TABLE IF NOT EXISTS seen (delivery TEXT PRIMARY KEY, expires INTEGER NOT NULL)',
    );
    sql.exec(
      'CREATE TABLE IF NOT EXISTS devices (digest TEXT PRIMARY KEY, user_id TEXT NOT NULL, expires INTEGER NOT NULL)',
    );
    sql.exec('CREATE INDEX IF NOT EXISTS seen_expiry ON seen(expires)');
  }

  async fetch(request: Request) {
    const { sql } = this.state.storage;
    const digest = request.headers.get('digest') ?? '';
    const user = request.headers.get('user') ?? '';
    if (new URL(request.url).pathname === '/grants') {
      if (request.method === 'DELETE') {
        if (!sql.exec('DELETE FROM devices WHERE digest=? AND user_id=?', digest, user).rowsWritten)
          return new Response(null, { status: 404 });
        for (const socket of this.state.getWebSockets(digest)) socket.close(1008, 'Revoked');
      } else {
        sql.exec('DELETE FROM devices WHERE expires<=?', Date.now());
        if (sql.exec('SELECT digest FROM devices').toArray().length >= 32)
          return new Response(null, { status: 429 });
        if (
          !sql.exec(
            'INSERT OR IGNORE INTO devices VALUES (?,?,?)',
            digest,
            user,
            Date.now() + 86400000,
          ).rowsWritten
        )
          return new Response(null, { status: 409 });
      }
      return new Response(null, { status: 204 });
    }
    if (request.method === 'GET') {
      const grant = sql
        .exec('SELECT user_id FROM devices WHERE digest=? AND expires>?', digest, Date.now())
        .toArray()[0];
      if (!grant) return new Response(null, { status: 401 });
      const tag = 'user:' + grant.user_id;
      if (this.state.getWebSockets(tag).length >= 8 || this.state.getWebSockets().length >= 32)
        return new Response(null, { status: 429 });
      const pair = new WebSocketPair();
      this.state.acceptWebSocket(pair[1], [digest, tag]);
      return new Response(null, { status: 101, webSocket: pair[0] } as ResponseInit);
    }
    const batch: Hint[] = await request.json();
    const now = Date.now();
    const active = new Set(
      sql
        .exec('SELECT digest FROM devices WHERE expires>?', now)
        .toArray()
        .map((d) => d.digest),
    );
    const recipients = this.state.getWebSockets().filter((socket) => {
      if (active.has(this.state.getTags(socket)[0] ?? '')) return true;
      socket.close(1008, 'Expired');
      return false;
    });
    sql.exec('DELETE FROM seen WHERE expires <= ?', now);
    for (const hint of batch) {
      if (
        !sql.exec('INSERT OR IGNORE INTO seen VALUES (?,?)', hint.delivery, now + 86400000)
          .rowsWritten
      )
        continue;
      for (const socket of recipients) {
        try {
          socket.send(JSON.stringify(hint));
        } catch {
          socket.close(1011, 'Reconnect');
        }
      }
    }
    return new Response(null, { status: 204 });
  }

  webSocketMessage(socket: WebSocket) {
    socket.close(1008, 'Receive only');
  }
  webSocketClose(socket: WebSocket) {
    socket.close(1000);
  }
}
