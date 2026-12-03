import { z } from 'zod';
import {
  HOSTED_APP_CALLBACK_PATH,
  hostedAppTokenResponseSchema,
  hostedMeSchema,
  type GoogleSignInFlow,
  type HostedSpark,
} from '@spark-outpost/contracts';
import { startLoopback, type LoopbackCallback } from '../calendar/cloud/loopback.ts';
import type { Db } from '../persistence/db.ts';
import { newPkce, sameText } from '../setup/pkce.ts';
import type { SecretStore } from '../setup/secrets.ts';
import { HostedSparkError, hostedCall, type HostedCall } from './client.ts';
import { hostedCredentials, type PendingSignIn } from './credentials.ts';
import {
  hostedSpark,
  listHostedSparks,
  type HostedSparkCheck,
  type HostedSparkRow,
} from './store.ts';

export const HOSTED_SIGN_IN_TTL_MS = 10 * 60_000;
export const HOSTED_SIGN_IN_TIMED_OUT =
  'The browser didn’t send you back in time. Select Connect to start again.';
export const HOSTED_SIGN_IN_DENIED = 'The sign-in was cancelled.';
export const HOSTED_SIGN_IN_WRONG_STATE =
  'That sign-in answer doesn’t match the one Spark is waiting for. Start again.';

const SIGN_IN_UNFINISHED = 'The sign-in could not be finished.';

export class HostedSparkMissingError extends Error {}

export interface HostedSparksDeps {
  db: Db;
  workspaceId: string;
  secrets: SecretStore;
  fetch: typeof fetch;
  deviceName: string;
}

function emailOf(value: string | null): string | null {
  return value && value.length >= 3 && value.length <= 320 ? value : null;
}

export type HostedSparks = ReturnType<typeof createHostedSparks>;

export function createHostedSparks(deps: HostedSparksDeps) {
  const { db, workspaceId } = deps;
  const work = new Map<string, Promise<void>>();

  const revoke = (row: HostedSparkRow, token: string): Promise<boolean> =>
    hostedCall(deps.fetch, row, '/api/hosted/app/sign-out', z.null(), {
      method: 'POST',
      body: {},
      token,
    }).then(
      () => true,
      () => false,
    );

  const credentials = hostedCredentials({ db, workspaceId, secrets: deps.secrets, revoke });

  const view = (row: HostedSparkRow): HostedSpark => ({
    id: row.id,
    name: row.name,
    origin: row.origin,
    email: row.email,
    role: row.role,
    status: row.status,
    statusMessage: row.statusMessage,
    checkedAt: row.checkedAt?.toISOString() ?? null,
    signIn: credentials.flowOf(row.id),
  });

  const need = async (id: string): Promise<HostedSparkRow> => {
    const row = await hostedSpark(db, workspaceId, id);
    if (!row) throw new HostedSparkMissingError('That hosted Spark is not connected.');
    return row;
  };

  const failureCheck = (error: HostedSparkError): HostedSparkCheck | null => {
    if (error.kind === 'refused' || error.kind === 'bad-response') return null;
    return {
      status: error.kind === 'signed-out' ? 'signed-out' : 'unreachable',
      statusMessage: error.message,
    };
  };

  const identityCheck = async (row: HostedSparkRow, token: string): Promise<HostedSparkCheck> => {
    const me = await hostedCall(deps.fetch, row, '/api/hosted/me', hostedMeSchema, { token });
    return {
      status: 'connected',
      statusMessage: null,
      identity: { name: me.sparkName, email: emailOf(me.email), role: me.role },
    };
  };

  async function finish(row: HostedSparkRow, waiting: PendingSignIn, callback: LoopbackCallback) {
    const fail = (message: string) => credentials.failSignIn(row.id, waiting.ticket, message);
    if (!callback.state || !sameText(callback.state, waiting.state)) {
      fail(HOSTED_SIGN_IN_WRONG_STATE);
      return;
    }
    if (callback.error || !callback.code) {
      fail(HOSTED_SIGN_IN_DENIED);
      return;
    }
    let token: string;
    try {
      ({ token } = await hostedCall(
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
      ));
    } catch (error) {
      fail(error instanceof HostedSparkError ? error.message : SIGN_IN_UNFINISHED);
      return;
    }
    let check: HostedSparkCheck;
    try {
      check = await identityCheck(row, token);
    } catch (error) {
      await revoke(row, token);
      fail(error instanceof HostedSparkError ? error.message : SIGN_IN_UNFINISHED);
      return;
    }
    let installed: boolean;
    try {
      installed = await credentials.install(row, waiting.ticket, token, check);
    } catch {
      fail(SIGN_IN_UNFINISHED);
      return;
    }
    if (installed) await relinkQuietly(row.id);
  }

  const tokenOf = async (row: HostedSparkRow): Promise<string> => {
    const token = await credentials.stored(row.id);
    if (token) return token;
    const error = new HostedSparkError('signed-out', `Sign in to ${row.name} again.`, 401);
    await applyQuietly(row, null, { status: 'signed-out', statusMessage: error.message });
    throw error;
  };

  const applyQuietly = (row: HostedSparkRow, token: string | null, check: HostedSparkCheck) =>
    credentials.apply(row, token, check).catch((error: unknown) => {
      console.error('Hosted Spark status was not saved:', (error as Error).message);
    });

  const relinkQuietly = async (id: string) => {
    try {
      const row = await hostedSpark(db, workspaceId, id);
      if (row) await credentials.relink(row);
    } catch (error) {
      console.error('Cloud chats could not be relinked:', (error as Error).message);
    }
  };

  const relinked = async (row: HostedSparkRow): Promise<HostedSparkRow> => {
    if (!row.relinkPending) return row;
    await credentials.relink(row);
    return (await hostedSpark(db, workspaceId, row.id)) ?? row;
  };

  return {
    async list(): Promise<HostedSpark[]> {
      const rows = await listHostedSparks(db, workspaceId);
      return (await Promise.all(rows.map(relinked))).map(view);
    },
    async get(id: string): Promise<HostedSpark> {
      return view(await relinked(await need(id)));
    },
    settled: (id: string) => work.get(id) ?? Promise.resolve(),
    async signIn(id: string): Promise<GoogleSignInFlow> {
      const row = await need(id);
      const ticket = credentials.beginSignIn(id);
      const pkce = newPkce();
      let waiting: PendingSignIn | null = null;
      const loopback = await startLoopback(
        row.name,
        (callback) => {
          if (!waiting || !credentials.take(id, waiting)) return;
          work.set(id, finish(row, waiting, callback));
        },
        HOSTED_APP_CALLBACK_PATH,
      );
      const timer = setTimeout(() => {
        if (waiting) credentials.expire(id, waiting, HOSTED_SIGN_IN_TIMED_OUT);
      }, HOSTED_SIGN_IN_TTL_MS);
      timer.unref();
      waiting = {
        state: pkce.state,
        verifier: pkce.verifier,
        redirectUri: loopback.redirectUri,
        loopback,
        timer,
        ticket,
      };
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
      if (!credentials.hold(id, waiting, flow)) {
        clearTimeout(timer);
        loopback.close();
        throw new HostedSparkMissingError('A newer sign-in replaced this one.');
      }
      return flow;
    },
    cancelSignIn: (id: string): Promise<GoogleSignInFlow> => credentials.cancel(id),
    async check(id: string): Promise<HostedSpark> {
      const row = await relinked(await need(id));
      const token = await credentials.stored(id);
      if (!token) {
        await credentials.apply(row, null, {
          status: 'signed-out',
          statusMessage: `Sign in to ${row.name} again.`,
        });
        return view(await need(id));
      }
      try {
        await credentials.apply(row, token, await identityCheck(row, token));
      } catch (error) {
        if (!(error instanceof HostedSparkError)) throw error;
        await credentials.apply(row, token, {
          status: error.kind === 'signed-out' ? 'signed-out' : 'unreachable',
          statusMessage: error.message,
        });
      }
      return view(await need(id));
    },
    async signOut(id: string): Promise<{ spark: HostedSpark; revoked: boolean }> {
      const revoked = await credentials.signOut(await need(id));
      return { spark: view(await need(id)), revoked };
    },
    async remove(id: string): Promise<{ revoked: boolean }> {
      return { revoked: await credentials.remove(await need(id)) };
    },
    async call<T>(id: string, path: string, schema: z.ZodType<T>, call: HostedCall = {}) {
      const row = await relinked(await need(id));
      const token = await tokenOf(row);
      let answer: T;
      try {
        answer = await hostedCall(deps.fetch, row, path, schema, { ...call, token });
      } catch (error) {
        const check = error instanceof HostedSparkError ? failureCheck(error) : null;
        if (check) await applyQuietly(row, token, check);
        throw error;
      }
      await applyQuietly(row, token, { status: 'connected', statusMessage: null });
      return answer;
    },
  };
}
