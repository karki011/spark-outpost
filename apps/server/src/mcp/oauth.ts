import { randomBytes } from 'node:crypto';
import {
  auth,
  type OAuthClientProvider,
  type OAuthDiscoveryState,
} from '@modelcontextprotocol/sdk/client/auth.js';
import type {
  OAuthClientInformationMixed,
  OAuthClientMetadata,
  OAuthTokens,
} from '@modelcontextprotocol/sdk/shared/auth.js';
import type { FetchLike } from '@modelcontextprotocol/sdk/shared/transport.js';
import type { McpSignInFlow } from '@spark-outpost/contracts';
import { startLoopback, type Loopback, type LoopbackCallback } from '../calendar/cloud/loopback.ts';
import type { Db } from '../persistence/db.ts';
import { sameText } from '../setup/pkce.ts';
import type { SecretStore } from '../setup/secrets.ts';
import {
  forgetSignIn,
  markSignIn,
  readSignIn,
  removeSignIn,
  signInSettingsSaved,
  withSignInLock,
  writeSignIn,
  type SavedSignIn,
} from './oauth-store.ts';

export const MCP_SIGN_IN_TTL_MS = 10 * 60_000;
const RENEW_BEFORE_MS = 10 * 60_000;

export const MCP_SIGN_IN_TIMED_OUT =
  'The server didn’t send you back in time. Select Sign in to start again.';
export const MCP_SIGN_IN_DENIED = 'The sign-in was cancelled.';
export const MCP_SIGN_IN_WRONG_STATE =
  'That sign-in answer doesn’t match the one Spark is waiting for. Start again.';
export const MCP_SIGN_IN_UNSUPPORTED =
  'This server doesn’t offer a sign-in Spark can use. Add its token as a header instead.';

export const MCP_SIGN_IN_NOT_STARTED = 'The sign-in could not be started. Start again.';
export const MCP_SIGN_IN_SERVER_CHANGED =
  'This server was changed while you were signing in. Start again.';
export const MCP_SIGN_IN_PORT_BUSY =
  'Another program is using the callback port. Close it or pick another port, then start again.';

export interface McpRegisteredClient {
  clientId: string;
  clientSecret: string | null;
  callbackPort: number | null;
}

export interface McpSignInTarget {
  id: string;
  url: string;
  client?: McpRegisteredClient | null;
  clientId?: string | null;
}

export interface McpOAuthDeps {
  db: Db;
  secrets: SecretStore;
  fetch?: FetchLike;
  now?: () => number;
}

export interface McpOAuth {
  flow(serverId: string): McpSignInFlow;
  start(server: McpSignInTarget): Promise<McpSignInFlow>;
  cancel(serverId: string): McpSignInFlow;
  settled(serverId: string): Promise<void>;
  signOut(serverId: string): Promise<void>;
  bearer(server: McpSignInTarget, options?: { renew?: boolean }): Promise<string | null>;
}

interface Pending {
  state: string;
  loopback: Loopback;
  timer: NodeJS.Timeout;
  finish(code: string): Promise<void>;
}

const IDLE: McpSignInFlow = { status: 'idle', authorizeUrl: null, expiresAt: null, message: null };

const ended = (status: McpSignInFlow['status'], message: string | null): McpSignInFlow => ({
  ...IDLE,
  status,
  message,
});

class NoSilentSignIn extends Error {}

function clientMetadata(redirectUrl: string): OAuthClientMetadata {
  return {
    client_name: 'Spark Outpost',
    redirect_uris: [redirectUrl],
    grant_types: ['authorization_code', 'refresh_token'],
    response_types: ['code'],
    token_endpoint_auth_method: 'none',
  };
}

function registeredFor(client: OAuthClientInformationMixed | undefined, redirectUrl: string) {
  const uris = (client as { redirect_uris?: unknown } | undefined)?.redirect_uris;
  return Array.isArray(uris) && uris.includes(redirectUrl);
}

function registeredClient(
  client: McpRegisteredClient,
  redirectUrl: string,
): OAuthClientInformationMixed {
  return {
    client_id: client.clientId,
    ...(client.clientSecret ? { client_secret: client.clientSecret } : {}),
    redirect_uris: [redirectUrl],
  };
}

function listen(port: number | null, onCallback: (callback: LoopbackCallback) => void) {
  if (port === null) return startLoopback('your MCP server', onCallback);
  return startLoopback('your MCP server', onCallback, '/callback', { port, host: 'localhost' });
}

function opensInBrowser(url: URL): boolean {
  return url.protocol === 'https:' || (url.protocol === 'http:' && url.hostname === '127.0.0.1');
}

export function createMcpOAuth(deps: McpOAuthDeps): McpOAuth {
  const now = deps.now ?? Date.now;
  const fetchFn = deps.fetch;
  const flows = new Map<string, McpSignInFlow>();
  const pending = new Map<string, Pending>();
  const work = new Map<string, Promise<void>>();
  const attempts = new Map<string, number>();
  const nextAttempt = (serverId: string) => {
    const attempt = (attempts.get(serverId) ?? 0) + 1;
    attempts.set(serverId, attempt);
    return attempt;
  };

  const clear = (serverId: string) => {
    const waiting = pending.get(serverId);
    if (!waiting) return;
    clearTimeout(waiting.timer);
    waiting.loopback.close();
    pending.delete(serverId);
  };

  interface Session {
    saved: SavedSignIn;
    refused: boolean;
    verifier: string;
    authorizeUrl: URL | null;
  }

  const provider = (
    serverId: string,
    session: Session,
    redirectUrl: string,
    interactive: { state: string } | null,
    live: () => boolean,
  ): OAuthClientProvider => {
    const persist = async () => {
      if (!live()) return;
      await writeSignIn(deps.secrets, serverId, session.saved);
      if (!live()) await removeSignIn(deps.secrets, serverId);
    };
    return {
      redirectUrl,
      clientMetadata: clientMetadata(redirectUrl),
      ...(interactive ? { state: () => interactive.state } : {}),
      clientInformation: () => session.saved.client,
      async saveClientInformation(client: OAuthClientInformationMixed) {
        session.saved = { ...session.saved, client };
        await persist();
      },
      tokens: () => session.saved.tokens,
      async saveTokens(tokens: OAuthTokens) {
        const expiresAt = tokens.expires_in ? now() + tokens.expires_in * 1000 : null;
        session.saved = { ...session.saved, tokens, expiresAt };
        await persist();
      },
      redirectToAuthorization(url: URL) {
        if (!interactive) throw new NoSilentSignIn();
        session.authorizeUrl = url;
      },
      saveCodeVerifier(verifier: string) {
        session.verifier = verifier;
      },
      codeVerifier: () => session.verifier,
      async invalidateCredentials(scope) {
        const next: SavedSignIn = { ...session.saved };
        if (scope === 'all' || scope === 'tokens') {
          session.refused = true;
          delete next.tokens;
          next.expiresAt = null;
        }
        if (scope === 'all' || scope === 'client') delete next.client;
        if (scope === 'all' || scope === 'discovery') delete next.discovery;
        session.saved = next;
        await persist();
      },
      discoveryState: () => session.saved.discovery,
      async saveDiscoveryState(discovery: OAuthDiscoveryState) {
        session.saved = { ...session.saved, discovery };
        await persist();
      },
    };
  };

  const locked = <T>(serverId: string, run: () => Promise<T>): Promise<T> =>
    withSignInLock(deps.db, serverId, run);

  const usable = (saved: SavedSignIn | null, server: McpSignInTarget): saved is SavedSignIn =>
    saved !== null &&
    saved.url === server.url &&
    saved.tokens !== undefined &&
    sameClient(saved, server.client?.clientId ?? server.clientId ?? null);

  const sameClient = (saved: SavedSignIn, clientId: string | null) =>
    clientId === null || saved.client?.client_id === clientId;

  const stillGood = (saved: SavedSignIn) =>
    saved.expiresAt === null || saved.expiresAt - RENEW_BEFORE_MS > now();

  const renew = (server: McpSignInTarget, force: boolean): Promise<string | null> =>
    locked(server.id, async () => {
      const saved = await readSignIn(deps.secrets, server.id, { fresh: true });
      if (!usable(saved, server)) return null;
      if (!force && stillGood(saved)) return saved.tokens!.access_token;
      if (!saved.tokens!.refresh_token) return force ? null : saved.tokens!.access_token;
      const session: Session = { saved, refused: false, verifier: '', authorizeUrl: null };
      const redirect = 'http://127.0.0.1';
      const attempt = attempts.get(server.id);
      const live = () => attempts.get(server.id) === attempt;
      try {
        await auth(provider(server.id, session, redirect, null, live), {
          serverUrl: server.url,
          ...(fetchFn ? { fetchFn } : {}),
        });
        return live() ? (session.saved.tokens?.access_token ?? null) : null;
      } catch {
        if (!live()) return null;
        if (!session.refused) return saved.tokens!.access_token;
        await markSignIn(deps.db, server.id, 'needed');
        return null;
      }
    });

  async function finish(
    server: McpSignInTarget,
    session: Session,
    redirect: string,
    code: string,
    attempt: number,
  ) {
    const current = () => attempts.get(server.id) === attempt;
    try {
      await auth(
        provider(server.id, session, redirect, { state: '' }, () => false),
        {
          serverUrl: server.url,
          authorizationCode: code,
          ...(fetchFn ? { fetchFn } : {}),
        },
      );
      const outcome = await locked(server.id, async () => {
        if (!current()) return null;
        const kept = await readSignIn(deps.secrets, server.id, { fresh: true });
        const overtaken = !kept?.attempt || kept.attempt !== session.saved.attempt;
        if (overtaken || !(await signInSettingsSaved(deps.db, deps.secrets, server))) {
          return ended('failed', MCP_SIGN_IN_SERVER_CHANGED);
        }
        const signedIn: SavedSignIn = { ...session.saved };
        delete signedIn.attempt;
        await writeSignIn(deps.secrets, server.id, signedIn);
        await markSignIn(deps.db, server.id, 'signed_in');
        return ended('connected', null);
      });
      if (outcome && current()) flows.set(server.id, outcome);
    } catch {
      if (current()) {
        flows.set(server.id, ended('failed', 'The sign-in could not be finished. Start again.'));
      }
    }
  }

  return {
    flow: (serverId) => flows.get(serverId) ?? IDLE,
    settled: (serverId) => work.get(serverId) ?? Promise.resolve(),
    cancel(serverId) {
      nextAttempt(serverId);
      clear(serverId);
      flows.delete(serverId);
      return IDLE;
    },
    async start(server) {
      const attempt = nextAttempt(server.id);
      clear(server.id);
      const state = randomBytes(32).toString('base64url');
      const own = server.client ?? null;
      const opened = listen(own?.callbackPort ?? null, (callback: LoopbackCallback) => {
        const waiting = pending.get(server.id);
        if (!waiting || waiting.state !== state) return;
        clear(server.id);
        if (!callback.state || !sameText(callback.state, state)) {
          flows.set(server.id, ended('failed', MCP_SIGN_IN_WRONG_STATE));
          return;
        }
        if (callback.error || !callback.code) {
          flows.set(server.id, ended('failed', MCP_SIGN_IN_DENIED));
          return;
        }
        work.set(server.id, waiting.finish(callback.code));
      }).catch((error: NodeJS.ErrnoException) =>
        error.code === 'EADDRINUSE' ? MCP_SIGN_IN_PORT_BUSY : MCP_SIGN_IN_NOT_STARTED,
      );
      const loopback = await opened;
      if (typeof loopback === 'string') {
        flows.set(server.id, ended('failed', loopback));
        return flows.get(server.id)!;
      }
      const redirect = loopback.redirectUri;
      const before = await readSignIn(deps.secrets, server.id, { fresh: true });
      const kept = before?.url === server.url ? before : null;
      const session: Session = {
        saved: {
          url: server.url,
          expiresAt: null,
          ...(kept?.discovery ? { discovery: kept.discovery } : {}),
          ...(own
            ? { client: registeredClient(own, redirect) }
            : kept && registeredFor(kept.client, redirect)
              ? { client: kept.client! }
              : {}),
        },
        refused: false,
        verifier: '',
        authorizeUrl: null,
      };
      try {
        await auth(
          provider(
            server.id,
            session,
            redirect,
            { state },
            () => attempts.get(server.id) === attempt,
          ),
          { serverUrl: server.url, ...(fetchFn ? { fetchFn } : {}) },
        );
      } catch {
        loopback.close();
        flows.set(server.id, ended('failed', MCP_SIGN_IN_UNSUPPORTED));
        return flows.get(server.id)!;
      }
      if (!session.authorizeUrl || !opensInBrowser(session.authorizeUrl)) {
        loopback.close();
        flows.set(server.id, ended('failed', MCP_SIGN_IN_UNSUPPORTED));
        return flows.get(server.id)!;
      }
      const marked = await locked(server.id, async () => {
        if (attempts.get(server.id) !== attempt) return null;
        if (!(await signInSettingsSaved(deps.db, deps.secrets, server))) {
          return MCP_SIGN_IN_SERVER_CHANGED;
        }
        const mark = randomBytes(16).toString('base64url');
        const kept = await readSignIn(deps.secrets, server.id, { fresh: true });
        session.saved = { ...session.saved, attempt: mark };
        await writeSignIn(deps.secrets, server.id, { ...(kept ?? session.saved), attempt: mark });
        return true;
      }).catch(() => MCP_SIGN_IN_NOT_STARTED);
      if (marked !== true) {
        loopback.close();
        if (marked === null) return flows.get(server.id) ?? IDLE;
        flows.set(server.id, ended('failed', marked));
        return flows.get(server.id)!;
      }
      const timer = setTimeout(() => {
        if (pending.get(server.id)?.state !== state) return;
        clear(server.id);
        flows.set(server.id, ended('failed', MCP_SIGN_IN_TIMED_OUT));
      }, MCP_SIGN_IN_TTL_MS);
      timer.unref();
      pending.set(server.id, {
        state,
        loopback,
        timer,
        finish: (code) => finish(server, session, redirect, code, attempt),
      });
      const flow: McpSignInFlow = {
        status: 'waiting',
        authorizeUrl: session.authorizeUrl.toString(),
        expiresAt: new Date(now() + MCP_SIGN_IN_TTL_MS).toISOString(),
        message: null,
      };
      flows.set(server.id, flow);
      return flow;
    },
    async signOut(serverId) {
      nextAttempt(serverId);
      clear(serverId);
      flows.delete(serverId);
      await forgetSignIn(deps.db, deps.secrets, serverId);
    },
    async bearer(server, options = {}) {
      const saved = await readSignIn(deps.secrets, server.id);
      if (!usable(saved, server)) return null;
      if (!options.renew && stillGood(saved)) return saved.tokens!.access_token;
      return renew(server, options.renew === true);
    },
  };
}
