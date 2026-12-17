import { createServer, type RequestListener, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';

export interface LoopbackCallback {
  code: string | null;
  state: string | null;
  error: string | null;
}

export interface Loopback {
  redirectUri: string;
  close(): void;
}

const PAGE = (heading: string, line: string) =>
  `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Spark Outpost</title>` +
  `<style>body{font:16px -apple-system,system-ui,sans-serif;margin:15vh auto;max-width:28rem;` +
  `padding:0 1rem;color:#222;background:#fafafa}@media(prefers-color-scheme:dark){body{` +
  `color:#eee;background:#1c1c1e}}</style></head><body><h1>${heading}</h1><p>${line}</p></body></html>`;

const donePage = (service: string) =>
  PAGE('You can close this tab', `Go back to Spark Outpost to finish connecting ${service}.`);
const NOT_HERE_PAGE = PAGE('Nothing here', 'This address only finishes a Spark Outpost sign-in.');

function callbackOf(url: URL): LoopbackCallback | null {
  const code = url.searchParams.get('code');
  const error = url.searchParams.get('error');
  if (!code && !error) return null;
  return { code, state: url.searchParams.get('state'), error };
}

export async function startLoopback(
  service: string,
  onCallback: (callback: LoopbackCallback) => void,
  callbackPath = '/',
  fixed: { port: number; host: string } | null = null,
): Promise<Loopback> {
  const done = donePage(service);
  let answered = false;
  const answer: RequestListener = (request, response) => {
    const url = new URL(request.url ?? '/', 'http://127.0.0.1');
    const callback =
      request.method === 'GET' && url.pathname === callbackPath ? callbackOf(url) : null;
    const headers = {
      'content-type': 'text/html; charset=utf-8',
      'cache-control': 'no-store',
      'referrer-policy': 'no-referrer',
      connection: 'close',
    };
    if (!callback || answered) {
      response.writeHead(404, headers).end(NOT_HERE_PAGE);
      return;
    }
    answered = true;
    response.writeHead(200, headers).end(done);
    onCallback(callback);
  };
  const server = await listening(answer, fixed?.port ?? 0, '127.0.0.1');
  const { port } = server.address() as AddressInfo;
  const servers = [server];
  if (fixed) {
    const other = await listening(answer, port, '::1').catch((error: NodeJS.ErrnoException) => {
      if (error.code !== 'EADDRINUSE') return null;
      shut(servers);
      throw error;
    });
    if (other) servers.push(other);
  }
  return {
    redirectUri: `http://${fixed?.host ?? '127.0.0.1'}:${port}${callbackPath === '/' ? '' : callbackPath}`,
    close: () => shut(servers),
  };
}

function listening(answer: RequestListener, port: number, host: string): Promise<Server> {
  const server = createServer(answer);
  return new Promise<Server>((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, () => {
      server.unref();
      resolve(server);
    });
  });
}

function shut(servers: readonly Server[]): void {
  for (const server of servers) {
    server.close();
    server.closeAllConnections();
  }
}
