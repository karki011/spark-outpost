import { createHash, randomBytes } from 'node:crypto';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import type { Transport } from '@modelcontextprotocol/sdk/shared/transport.js';
import { sparkAvailability, type SparkAvailability } from './availability.ts';
import type { SparkScope, SparkToolDeps } from './deps.ts';
import { offersPrChecks, sparkInstructionsFor, sparkMcpServer, sparkToolsFor } from './server.ts';
import { endMacRun } from '../mac-control/end-run.ts';
import { endBrowserRun } from './tools/browser/end-run.ts';
import { pilotTitle } from './tools/mac/read.ts';
import { openPilotApp } from './tools/mac/act.ts';
import { auditInvalidMacCall } from './tools/mac/invalid-input.ts';

export interface SparkGrant {
  url: string;
  token: string;
  offered?: string;
  prChecks?: boolean;
  revoke(): void;
  endTurn?(runId: string): void;
}

export interface SparkMcpHost {
  port: number;
  browser: boolean;
  pilotTitles?(scope: SparkScope, signal: AbortSignal): AsyncGenerator<string>;
  openPilotApp?(scope: SparkScope, signal: AbortSignal): Promise<string>;
  grant(scope: SparkScope): Promise<SparkGrant>;
  restore(scope: SparkScope, key: string): Promise<SparkGrant>;
  rebind(scope: SparkScope, key: string): Promise<SparkGrant>;
  close(): Promise<void>;
}

function offeredTools(scope: SparkScope, available: SparkAvailability) {
  const tools = sparkToolsFor(scope, available);
  const names = tools.map((tool) => tool.name);
  return {
    offered: JSON.stringify([names, sparkInstructionsFor(available, tools)]),
    prChecks: offersPrChecks(tools),
  };
}

const GRANT_KEY = /^[0-9a-f]{64}$/;

function listenOn(server: Server, port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const failed = () => resolve(false);
    server.once('error', failed);
    server.listen(port, '127.0.0.1', () => {
      server.off('error', failed);
      resolve(true);
    });
  });
}

const MCP_PATH = '/mcp';
const BODY_LIMIT_BYTES = 10_000_000;

export const sparkGrantKey = (token: string) => createHash('sha256').update(token).digest('hex');
const digest = sparkGrantKey;

function reply(res: ServerResponse, status: number, message: string): void {
  res
    .writeHead(status, { 'Content-Type': 'application/json' })
    .end(JSON.stringify({ jsonrpc: '2.0', error: { code: -32000, message }, id: null }));
}

async function readJson(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req as AsyncIterable<Buffer>) {
    size += chunk.length;
    if (size > BODY_LIMIT_BYTES) throw new Error('too large');
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

function bearer(req: IncomingMessage): string | null {
  const header = req.headers.authorization;
  const match = typeof header === 'string' ? /^Bearer (\S+)$/.exec(header) : null;
  return match?.[1] ?? null;
}

function message(body: unknown): { method?: unknown; id?: unknown; params?: unknown } {
  return body !== null && typeof body === 'object' ? body : {};
}

function toolCallId(body: unknown): string | null {
  const { method, id } = message(body);
  return method === 'tools/call' && (typeof id === 'string' || typeof id === 'number')
    ? String(id)
    : null;
}

function requestedTool(body: unknown): string | undefined {
  const { method, params } = message(body);
  if (method !== 'tools/call' || !params || typeof params !== 'object') return undefined;
  return 'name' in params && typeof params.name === 'string' ? params.name : undefined;
}

function cancelledId(body: unknown): string | null {
  const { method, params } = message(body);
  if (method !== 'notifications/cancelled' || params === null || typeof params !== 'object') {
    return null;
  }
  const { requestId } = params as { requestId?: unknown };
  return typeof requestId === 'string' || typeof requestId === 'number' ? String(requestId) : null;
}

interface Session {
  scope: SparkScope;
  available: SparkAvailability;
}

export async function startSparkMcpHost(
  deps: SparkToolDeps,
  availabilityOf: typeof sparkAvailability = sparkAvailability,
  preferredPort = 0,
): Promise<SparkMcpHost> {
  const grants = new Map<string, Session>();
  let host = '';

  const calls = new Map<string, AbortController>();

  const serve = async (
    req: IncomingMessage,
    res: ServerResponse,
    asked: Session,
    grant: string,
  ) => {
    let session = asked;
    let body: unknown;
    try {
      body = await readJson(req);
    } catch {
      reply(res, 400, 'Send one JSON-RPC message as JSON.');
      return;
    }
    const cancelled = cancelledId(body);
    if (cancelled !== null) calls.get(`${grant}:${cancelled}`)?.abort();
    const call = toolCallId(body);
    if (call !== null) {
      try {
        await asked.scope.beforeToolCall?.();
      } catch {
        reply(res, 409, 'This terminal turn is unavailable. Check its session in Spark.');
        return;
      }
      const current = grants.get(grant);
      if (!current || (current !== asked && asked.scope.rebinds !== true)) {
        reply(res, 401, 'This Spark session has ended.');
        return;
      }
      session = current;
      if (session.available.mac) auditInvalidMacCall({ deps, scope: session.scope }, body);
    }
    const key = call === null ? null : `${grant}:${call}`;
    const controller = new AbortController();
    if (key) calls.set(key, controller);
    const server = sparkMcpServer(
      deps,
      { ...session.scope },
      session.available,
      controller.signal,
      requestedTool(body),
    );
    const transport = new StreamableHTTPServerTransport({ enableJsonResponse: true });
    res.on('close', () => {
      controller.abort();
      if (key && calls.get(key) === controller) calls.delete(key);
      void transport.close();
      void server.close();
    });
    await server.connect(transport as Transport);
    await transport.handleRequest(req, res, body);
  };

  const handle = async (req: IncomingMessage, res: ServerResponse) => {
    if (req.url !== MCP_PATH) return reply(res, 404, 'Not found.');
    if (req.headers.host !== host || req.headers.origin !== undefined) {
      return reply(res, 403, 'Only local agent sessions can call Spark tools.');
    }
    const token = bearer(req);
    const grant = token ? digest(token) : '';
    const session = grants.get(grant);
    if (!session) return reply(res, 401, 'This Spark session has ended or the token is wrong.');
    if (req.method !== 'POST') return reply(res, 405, 'Spark tools answer POST requests only.');
    await serve(req, res, session, grant);
  };

  const server = createServer((req, res) => {
    handle(req, res).catch(() => {
      if (!res.headersSent) reply(res, 500, 'Spark tools failed.');
      else res.end();
    });
  });
  if (preferredPort === 0 || !(await listenOn(server, preferredPort))) {
    if (!(await listenOn(server, 0))) throw new Error('Spark tools could not start listening.');
  }
  const { port } = server.address() as AddressInfo;
  host = `127.0.0.1:${port}`;
  const url = `http://${host}${MCP_PATH}`;
  const register = async (scope: SparkScope, key: string, token: string): Promise<SparkGrant> => {
    const available = await availabilityOf(deps, scope);
    grants.set(key, { scope, available });
    return {
      url,
      token,
      ...offeredTools(scope, available),
      revoke: () => {
        grants.delete(key);
        for (const [callKey, controller] of calls) {
          if (callKey.startsWith(`${key}:`)) controller.abort();
        }
        void endBrowserRun(deps, scope);
        void endMacRun(deps.mac, scope.pilot ? scope.runId : scope.conversationId, scope.runId);
      },
      endTurn: (runId) => void endMacRun(deps.mac, scope.conversationId, runId),
    };
  };

  return {
    port,
    browser: deps.browser !== undefined,
    async *pilotTitles(scope, signal) {
      const route = scope.pilotRoute;
      if (!scope.pilot || !scope.runId || route?.intent !== 'read_app' || !route.titles)
        throw new Error('Invalid title request.');
      try {
        for (const app of route.titles) {
          signal.throwIfAborted();
          const title = await pilotTitle({ deps, scope, signal }, app);
          signal.throwIfAborted();
          yield title
            ? app + ' — ' + title + '\n\n'
            : 'Stopped before reading the title in ' + app + '.';
          if (!title) return;
        }
      } finally {
        await endMacRun(deps.mac, scope.runId, scope.runId);
      }
    },
    async openPilotApp(scope, signal) {
      try {
        return await openPilotApp({ deps, scope, signal });
      } finally {
        if (scope.pilot && scope.runId) await endMacRun(deps.mac, scope.runId, scope.runId);
      }
    },
    grant(scope) {
      const token = randomBytes(32).toString('base64url');
      return register(scope, digest(token), token);
    },
    async restore(scope, key) {
      if (!GRANT_KEY.test(key) || grants.has(key))
        throw new Error('That Spark tools grant cannot be restored.');
      return register(scope, key, '');
    },
    async rebind(scope, key) {
      if (!GRANT_KEY.test(key)) throw new Error('That Spark tools grant cannot be rebound.');
      const before = grants.get(key)?.scope;
      const grant = await register(scope, key, '');
      if (before?.runId && before.runId !== scope.runId) {
        void endBrowserRun(deps, before);
        void endMacRun(deps.mac, before.conversationId, before.runId);
      }
      return grant;
    },
    async close() {
      grants.clear();
      server.closeAllConnections();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}
