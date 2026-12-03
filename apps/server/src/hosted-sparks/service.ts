import { z } from 'zod';
import {
  HOSTED_APP_CALLBACK_PATH,
  hostedAppTokenResponseSchema,
  hostedMeSchema,
  type GoogleSignInFlow,
  type HostedSpark,
} from '@spark-outpost/contracts';
import { startLoopback, type Loopback, type LoopbackCallback } from '../calendar/cloud/loopback.ts';
import type { Db } from '../persistence/db.ts';
import { newPkce, sameText } from '../setup/pkce.ts';
import { hostedSparkSecret, type SecretStore } from '../setup/secrets.ts';
import { relinkCloudChats } from '../cloud-chats/store.ts';
import { HostedSparkError, hostedCall, type HostedCall } from './client.ts';
import {
  hostedSpark,
  listHostedSparks,
  recordHostedSparkCheck,
  removeHostedSpark,
  type HostedSparkRow,
} from './store.ts';

export const HOSTED_SIGN_IN_TTL_MS = 10 * 60_000;
export const HOSTED_SIGN_IN_TIMED_OUT =
  'The browser didn’t send you back in time. Select Connect to start again.';
export const HOSTED_SIGN_IN_DENIED = 'The sign-in was cancelled.';
export const HOSTED_SIGN_IN_WRONG_STATE =
  'That sign-in answer doesn’t match the one Spark is waiting for. Start again.';

export class HostedSparkMissingError extends Error {}

export interface HostedSparksDeps {
  db: Db;
  workspaceId: string;
  secrets: SecretStore;
  fetch: typeof fetch;
  deviceName: string;
}

interface Pending {
  state: string;
  verifier: string;
  redirectUri: string;
  loopback: Loopback;
  timer: NodeJS.Timeout;
  generation: number;
}

const IDLE: GoogleSignInFlow = {
  status: 'idle',
  authorizeUrl: null,
  expiresAt: null,
  message: null,
};

const ended = (status: GoogleSignInFlow['status'], message: string | null): GoogleSignInFlow => ({
  ...IDLE,
  status,
  message,
});

function emailOf(value: string | null): string | null {
  return value && value.length >= 3 && value.length <= 320 ? value : null;
}

export type HostedSparks = ReturnType<typeof createHostedSparks>;

export function createHostedSparks(deps: HostedSparksDeps) {
  const { db, workspaceId, secrets } = deps;
  const flows = new Map<string, GoogleSignInFlow>();
  const pending = new Map<string, Pending>();
  const work = new Map<string, Promise<void>>();
  const generations = new Map<string, number>();
  const locks = new Map<string, Promise<unknown>>();

  const bump = (id: string): number => {
    const next = (generations.get(id) ?? 0) + 1;
    generations.set(id, next);
    return next;
  };

  const locked = <T>(id: string, task: () => Promise<T>): Promise<T> => {
    const next = (locks.get(id) ?? Promise.resolve()).then(task, task);
    locks.set(
      id,
      next.catch(() => undefined),
    );
    return next;
  };

  const revoke = (row: HostedSparkRow, token: string): Promise<boolean> =>
    hostedCall(deps.fetch, row, '/api/hosted/app/sign-out', z.null(), {
      method: 'POST',
      body: {},
      token,
    }).then(
      () => true,
      () => false,
    );

  const discard = async (row: HostedSparkRow, token: string) => {
    try {
      if ((await secrets.get(hostedSparkSecret(row.id))) === token) {
        await secrets.delete(hostedSparkSecret(row.id));
        await recordHostedSparkCheck(db, workspaceId, row.id, {
          status: 'signed-out',
          statusMessage: null,
        });
      }
    } finally {
      await revoke(row, token);
    }
  };

  const view = (row: HostedSparkRow): HostedSpark => ({
    id: row.id,
    name: row.name,
    origin: row.origin,
    email: row.email,
    role: row.role,
    status: row.status,
    statusMessage: row.statusMessage,
    checkedAt: row.checkedAt?.toISOString() ?? null,
    signIn: flows.get(row.id) ?? IDLE,
  });

  const need = async (id: string): Promise<HostedSparkRow> => {
    const row = await hostedSpark(db, workspaceId, id);
    if (!row) throw new HostedSparkMissingError('That hosted Spark is not connected.');
    return row;
  };

  const clear = (id: string) => {
    const waiting = pending.get(id);
    if (!waiting) return;
    clearTimeout(waiting.timer);
    waiting.loopback.close();
    pending.delete(id);
  };

  const markFailure = async (id: string, error: HostedSparkError) => {
    if (error.kind === 'refused' || error.kind === 'bad-response') return;
    await recordHostedSparkCheck(db, workspaceId, id, {
      status: error.kind === 'signed-out' ? 'signed-out' : 'unreachable',
      statusMessage: error.message,
    });
  };

  const markReached = async (row: HostedSparkRow) => {
    if (row.status === 'connected') return;
    await recordHostedSparkCheck(db, workspaceId, row.id, {
      status: 'connected',
      statusMessage: null,
    });
    await relinkCloudChats(db, workspaceId, row.id, row.origin);
  };

  const identify = async (row: HostedSparkRow, token: string) => {
    const me = await hostedCall(deps.fetch, row, '/api/hosted/me', hostedMeSchema, { token });
    await recordHostedSparkCheck(db, workspaceId, row.id, {
      status: 'connected',
      statusMessage: null,
      identity: { name: me.sparkName, email: emailOf(me.email), role: me.role },
    });
    await relinkCloudChats(db, workspaceId, row.id, row.origin);
  };

  const isCurrent = async (row: HostedSparkRow, waiting: Pending, token: string) =>
    generations.get(row.id) === waiting.generation &&
    (await hostedSpark(db, workspaceId, row.id)) !== null &&
    (await secrets.get(hostedSparkSecret(row.id))) === token;

  async function keep(row: HostedSparkRow, waiting: Pending, token: string) {
    const wanted = () => generations.get(row.id) === waiting.generation;
    try {
      if (!(await hostedSpark(db, workspaceId, row.id)) || !wanted()) return;
      await secrets.set(hostedSparkSecret(row.id), token);
      if (!wanted()) return;
      await identify(row, token);
      if (wanted()) flows.set(row.id, ended('connected', null));
    } finally {
      if (!(await isCurrent(row, waiting, token).catch(() => false))) await discard(row, token);
    }
  }

  async function finish(row: HostedSparkRow, waiting: Pending, callback: LoopbackCallback) {
    if (!callback.state || !sameText(callback.state, waiting.state)) {
      flows.set(row.id, ended('failed', HOSTED_SIGN_IN_WRONG_STATE));
      return;
    }
    if (callback.error || !callback.code) {
      flows.set(row.id, ended('failed', HOSTED_SIGN_IN_DENIED));
      return;
    }
    try {
      const { token } = await hostedCall(
        deps.fetch,
        row,
        '/api/hosted/app/token',
        hostedAppTokenResponseSchema,
        {
          method: 'POST',
          body: {
            code: callback.code,
            code_verifier: waiting.verifier,
            redirect_uri: waiting.redirectUri,
          },
        },
      );
      await locked(row.id, () => keep(row, waiting, token));
    } catch (error) {
      if (generations.get(row.id) !== waiting.generation) return;
      const message =
        error instanceof HostedSparkError ? error.message : 'The sign-in could not be finished.';
      flows.set(row.id, ended('failed', message));
    }
  }

  const tokenOf = async (row: HostedSparkRow): Promise<string> => {
    const token = await secrets.get(hostedSparkSecret(row.id));
    if (!token) throw new HostedSparkError('signed-out', `Sign in to ${row.name} again.`, 401);
    return token;
  };

  return {
    async list(): Promise<HostedSpark[]> {
      return (await listHostedSparks(db, workspaceId)).map(view);
    },
    async get(id: string): Promise<HostedSpark> {
      return view(await need(id));
    },
    settled: (id: string) => work.get(id) ?? Promise.resolve(),
    async signIn(id: string): Promise<GoogleSignInFlow> {
      const row = await need(id);
      clear(id);
      const generation = bump(id);
      const pkce = newPkce();
      let waiting: Pending | null = null;
      const loopback = await startLoopback(
        row.name,
        (callback) => {
          if (!waiting || pending.get(id) !== waiting) return;
          const answered = waiting;
          clear(id);
          work.set(id, finish(row, answered, callback));
        },
        HOSTED_APP_CALLBACK_PATH,
      );
      const timer = setTimeout(() => {
        if (pending.get(id) !== waiting) return;
        clear(id);
        flows.set(id, ended('failed', HOSTED_SIGN_IN_TIMED_OUT));
      }, HOSTED_SIGN_IN_TTL_MS);
      timer.unref();
      if (generations.get(id) !== generation) {
        clearTimeout(timer);
        loopback.close();
        throw new HostedSparkMissingError('A newer sign-in replaced this one.');
      }
      clear(id);
      waiting = {
        state: pkce.state,
        verifier: pkce.verifier,
        redirectUri: loopback.redirectUri,
        loopback,
        timer,
        generation,
      };
      pending.set(id, waiting);
      const url = new URL('/api/hosted/app/authorize', row.origin);
      url.search = new URLSearchParams({
        redirect_uri: loopback.redirectUri,
        state: pkce.state,
        code_challenge: pkce.challenge,
        code_challenge_method: 'S256',
        device: deps.deviceName,
      }).toString();
      const flow: GoogleSignInFlow = {
        status: 'waiting',
        authorizeUrl: url.toString(),
        expiresAt: new Date(Date.now() + HOSTED_SIGN_IN_TTL_MS).toISOString(),
        message: null,
      };
      flows.set(id, flow);
      return flow;
    },
    cancelSignIn(id: string): GoogleSignInFlow {
      bump(id);
      clear(id);
      flows.set(id, IDLE);
      return IDLE;
    },
    async check(id: string): Promise<HostedSpark> {
      const row = await need(id);
      try {
        await identify(row, await tokenOf(row));
      } catch (error) {
        if (!(error instanceof HostedSparkError)) throw error;
        await recordHostedSparkCheck(db, workspaceId, id, {
          status: error.kind === 'signed-out' ? 'signed-out' : 'unreachable',
          statusMessage: error.message,
        });
      }
      return view(await need(id));
    },
    async signOut(id: string): Promise<{ spark: HostedSpark; revoked: boolean }> {
      const row = await need(id);
      bump(id);
      clear(id);
      return locked(id, async () => {
        const token = await secrets.get(hostedSparkSecret(id));
        const revoked = token ? await revoke(row, token) : true;
        await secrets.delete(hostedSparkSecret(id));
        flows.set(id, IDLE);
        await recordHostedSparkCheck(db, workspaceId, id, {
          status: 'signed-out',
          statusMessage: null,
        });
        return { spark: view(await need(id)), revoked };
      });
    },
    async remove(id: string): Promise<{ revoked: boolean }> {
      const row = await need(id);
      bump(id);
      clear(id);
      return locked(id, async () => {
        const token = await secrets.get(hostedSparkSecret(id));
        const revoked = token ? await revoke(row, token) : true;
        await secrets.delete(hostedSparkSecret(id));
        await removeHostedSpark(db, workspaceId, id);
        clear(id);
        flows.delete(id);
        await secrets.delete(hostedSparkSecret(id));
        return { revoked };
      });
    },
    async call<T>(id: string, path: string, schema: z.ZodType<T>, call: HostedCall = {}) {
      const row = await need(id);
      try {
        const answer = await hostedCall(deps.fetch, row, path, schema, {
          ...call,
          token: await tokenOf(row),
        });
        await markReached(row);
        return answer;
      } catch (error) {
        if (error instanceof HostedSparkError) await markFailure(id, error);
        throw error;
      }
    },
  };
}
