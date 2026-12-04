import { createHash, timingSafeEqual } from 'node:crypto';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { Duplex } from 'node:stream';
import type { RunContainers } from './containers.ts';
import { bridgeExec } from './exec-bridge.ts';
import { LauncherRefusal, runIdOf } from './requests.ts';

export type LauncherLog = (operation: string, id?: string) => void;

interface Route {
  method: string;
  name: 'list' | 'exec' | 'stop' | 'remove' | 'logs';
  id?: string;
}

const DEFAULT_TAIL = 200;
const MAX_TAIL = 1000;
const TAIL = /^[1-9][0-9]{0,3}$/;

function digest(value: string): Buffer {
  return createHash('sha256').update(value, 'utf8').digest();
}

export function authorized(header: string | undefined, token: string): boolean {
  return timingSafeEqual(digest(header ?? ''), digest(`Bearer ${token}`));
}

export function routeOf(method: string, path: string): Route | null {
  const parts = path.split('/').slice(1);
  if (parts[0] !== 'runs') return null;
  if (parts.length === 1) return method === 'GET' ? { method, name: 'list' } : null;
  const id = runIdOf(parts[1] ?? '');
  if (parts.length === 2) return method === 'DELETE' ? { method, name: 'remove', id } : null;
  if (parts.length !== 3) return null;
  if (parts[2] === 'exec' && method === 'POST') return { method, name: 'exec', id };
  if (parts[2] === 'stop' && method === 'POST') return { method, name: 'stop', id };
  if (parts[2] === 'logs' && method === 'GET') return { method, name: 'logs', id };
  return null;
}

export function tailOf(value: string | null): number {
  if (value === null) return DEFAULT_TAIL;
  if (!TAIL.test(value) || Number(value) > MAX_TAIL) {
    throw new LauncherRefusal(400, `tail must be a whole number from 1 to ${MAX_TAIL}.`);
  }
  return Number(value);
}

function hasBody(request: IncomingMessage): boolean {
  const length = request.headers['content-length'];
  return (
    request.headers['transfer-encoding'] !== undefined || (length !== undefined && length !== '0')
  );
}

function sendJson(response: ServerResponse, status: number, value: unknown): void {
  response.writeHead(status, { 'content-type': 'application/json' });
  response.end(JSON.stringify(value));
}

function refusalOf(error: unknown): LauncherRefusal {
  return error instanceof LauncherRefusal
    ? error
    : new LauncherRefusal(500, 'The run launcher failed.');
}

async function answer(
  route: Route,
  url: URL,
  response: ServerResponse,
  containers: RunContainers,
): Promise<void> {
  if (route.name === 'list') return sendJson(response, 200, { runs: await containers.list() });
  const id = route.id!;
  if (route.name === 'stop') await containers.stop(id);
  else if (route.name === 'remove') await containers.remove(id);
  else if (route.name === 'logs') {
    const text = await containers.logs(id, tailOf(url.searchParams.get('tail')));
    response.writeHead(200, { 'content-type': 'text/plain; charset=utf-8' });
    response.end(text);
    return;
  } else throw new LauncherRefusal(426, 'Exec needs an upgraded connection.');
  response.writeHead(204);
  response.end();
}

function rejectUpgrade(socket: Duplex, status: number): void {
  socket.end(`HTTP/1.1 ${status} Refused\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
}

export interface LauncherServer {
  server: Server;
  close(): Promise<void>;
}

function urlOf(request: IncomingMessage): URL {
  try {
    return new URL(request.url ?? '/', 'http://launcher');
  } catch {
    throw new LauncherRefusal(400, 'That request target is malformed.');
  }
}

export function launcherServer(
  token: string,
  containers: RunContainers,
  log: LauncherLog,
): LauncherServer {
  const execSockets = new Set<Duplex>();

  async function handle(request: IncomingMessage, response: ServerResponse): Promise<void> {
    let route: Route | null = null;
    try {
      const url = urlOf(request);
      if (!authorized(request.headers.authorization, token)) {
        throw new LauncherRefusal(401, 'The launcher token is missing or wrong.');
      }
      route = routeOf(request.method ?? '', url.pathname);
      if (!route) throw new LauncherRefusal(404, 'There is no such launcher route.');
      if (hasBody(request)) throw new LauncherRefusal(413, 'This request takes no body.');
      log(route.name, route.id);
      await answer(route, url, response, containers);
    } catch (error) {
      const refusal = refusalOf(error);
      if (refusal.status >= 500) log(`${route?.name ?? 'request'} failed`, route?.id);
      if (!response.headersSent) {
        response.setHeader('connection', 'close');
        sendJson(response, refusal.status, { error: refusal.message });
      } else response.destroy();
    }
  }

  const server = createServer((request, response) => {
    handle(request, response).catch(() => response.destroy());
  });

  server.on('upgrade', (request: IncomingMessage, socket: Duplex, head: Buffer) => {
    socket.on('error', () => undefined);
    if (!authorized(request.headers.authorization, token)) return rejectUpgrade(socket, 401);
    let route: Route | null;
    try {
      route = routeOf(request.method ?? '', urlOf(request).pathname);
    } catch {
      return rejectUpgrade(socket, 400);
    }
    if (route?.name !== 'exec') return rejectUpgrade(socket, 404);
    socket.write(
      'HTTP/1.1 101 Switching Protocols\r\nUpgrade: spark-exec\r\nConnection: Upgrade\r\n\r\n',
    );
    log('exec', route.id);
    if (head.length > 0) socket.unshift(head);
    execSockets.add(socket);
    socket.once('close', () => execSockets.delete(socket));
    bridgeExec(socket, route.id!, containers, log);
  });

  function close(): Promise<void> {
    const closed = new Promise<void>((resolve) => server.close(() => resolve()));
    server.closeAllConnections();
    for (const socket of execSockets) socket.destroy();
    return closed;
  }

  return { server, close };
}
