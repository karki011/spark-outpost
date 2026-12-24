import { receive, type Hint } from './ingress.ts';

interface RoomState {
  acceptWebSocket(socket: WebSocket): void;
  getWebSockets(): WebSocket[];
  storage: {
    sql: { exec(query: string, ...params: (number | string)[]): { rowsWritten: number } };
  };
}
declare const WebSocketPair: new () => { 0: WebSocket; 1: WebSocket };

interface Env {
  WEBHOOK_SECRET: string;
  DEVICE_TOKEN: string;
  REPO_ID: string;
  INSTALLATION_ID: string;
  HINTS: { send(hint: Hint): Promise<void> };
  ROOMS: { getByName(key: string): { fetch(request: Request): Promise<Response> } };
}

async function roomKey(env: Env) {
  const data = [env.INSTALLATION_ID, env.REPO_ID, env.DEVICE_TOKEN].join('/');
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
      !/^[A-Za-z0-9_-]{32,128}$/.test(env.DEVICE_TOKEN) ||
      env.DEVICE_TOKEN === env.WEBHOOK_SECRET
    )
      return new Response(null, { status: 503 });
    if (path === '/v1/github')
      return receive(request, env.WEBHOOK_SECRET, env.REPO_ID, env.INSTALLATION_ID, (hint) =>
        env.HINTS.send(hint),
      );
    if (path !== '/v1/events' || request.method !== 'GET')
      return new Response(null, { status: 404 });
    if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket')
      return new Response(null, { status: 426 });
    if (!(await authorized(request, env.DEVICE_TOKEN))) return new Response(null, { status: 401 });
    return env.ROOMS.getByName(await roomKey(env)).fetch(
      new Request('https://room/events', { headers: { Upgrade: 'websocket' } }),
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
    sql.exec('CREATE INDEX IF NOT EXISTS seen_expiry ON seen(expires)');
  }

  async fetch(request: Request) {
    if (request.method === 'GET') {
      if (this.state.getWebSockets().length >= 8) return new Response(null, { status: 429 });
      const pair = new WebSocketPair();
      this.state.acceptWebSocket(pair[1]);
      return new Response(null, { status: 101, webSocket: pair[0] } as ResponseInit);
    }
    const batch: Hint[] = await request.json();
    const { sql } = this.state.storage;
    const now = Date.now();
    sql.exec('DELETE FROM seen WHERE expires <= ?', now);
    for (const hint of batch) {
      if (
        !sql.exec('INSERT OR IGNORE INTO seen VALUES (?,?)', hint.delivery, now + 86400000)
          .rowsWritten
      )
        continue;
      for (const socket of this.state.getWebSockets()) {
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
