import type { GoogleSignInFlow } from '@spark-outpost/contracts';
import type { Loopback } from '../calendar/cloud/loopback.ts';
import { relinkCloudChats } from '../cloud-chats/store.ts';
import type { Db } from '../persistence/db.ts';
import { hostedSparkSecret, type SecretStore } from '../setup/secrets.ts';
import {
  hostedSpark,
  recordHostedSparkCheck,
  removeHostedSpark,
  type HostedSparkCheck,
  type HostedSparkRow,
} from './store.ts';

export interface PendingSignIn {
  state: string;
  verifier: string;
  redirectUri: string;
  loopback: Loopback;
  timer: NodeJS.Timeout;
  generation: number;
}

export interface CredentialDeps {
  db: Db;
  workspaceId: string;
  secrets: SecretStore;
  revoke: (row: HostedSparkRow, token: string) => Promise<boolean>;
}

export const IDLE_SIGN_IN: GoogleSignInFlow = {
  status: 'idle',
  authorizeUrl: null,
  expiresAt: null,
  message: null,
};

export const endedSignIn = (
  status: GoogleSignInFlow['status'],
  message: string | null,
): GoogleSignInFlow => ({ ...IDLE_SIGN_IN, status, message });

const SUPERSEDED = Symbol('superseded');

export type HostedCredentials = ReturnType<typeof hostedCredentials>;

export function hostedCredentials({ db, workspaceId, secrets, revoke }: CredentialDeps) {
  const generations = new Map<string, number>();
  const locks = new Map<string, Promise<unknown>>();
  const flows = new Map<string, GoogleSignInFlow>();
  const pending = new Map<string, PendingSignIn>();

  const live = (id: string, generation: number) => generations.get(id) === generation;

  const advance = (id: string): number => {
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

  const closePending = (id: string) => {
    const waiting = pending.get(id);
    if (!waiting) return;
    clearTimeout(waiting.timer);
    waiting.loopback.close();
    pending.delete(id);
  };

  const record = (id: string, check: HostedSparkCheck) =>
    recordHostedSparkCheck(db, workspaceId, id, check);

  const revokeAll = async (row: HostedSparkRow, tokens: readonly (string | null)[]) => {
    const results = await Promise.all(
      tokens.filter((token): token is string => token !== null).map((token) => revoke(row, token)),
    );
    return results.every(Boolean);
  };

  async function relinkThenConnect(row: HostedSparkRow, check: HostedSparkCheck) {
    try {
      await relinkCloudChats(db, workspaceId, row.id, row.origin);
    } catch (error) {
      console.error('Cloud chats could not be relinked:', (error as Error).message);
      return;
    }
    await record(row.id, check);
  }

  return {
    flowOf: (id: string) => flows.get(id) ?? IDLE_SIGN_IN,
    live,
    beginSignIn(id: string): number {
      closePending(id);
      return advance(id);
    },
    hold(id: string, waiting: PendingSignIn, flow: GoogleSignInFlow): boolean {
      if (!live(id, waiting.generation)) return false;
      closePending(id);
      pending.set(id, waiting);
      flows.set(id, flow);
      return true;
    },
    take(id: string, waiting: PendingSignIn): boolean {
      if (pending.get(id) !== waiting) return false;
      closePending(id);
      return true;
    },
    expire(id: string, waiting: PendingSignIn, message: string) {
      if (pending.get(id) !== waiting) return;
      closePending(id);
      flows.set(id, endedSignIn('failed', message));
    },
    cancel(id: string): GoogleSignInFlow {
      advance(id);
      closePending(id);
      flows.set(id, IDLE_SIGN_IN);
      return IDLE_SIGN_IN;
    },
    failSignIn(id: string, generation: number, message: string) {
      if (live(id, generation)) flows.set(id, endedSignIn('failed', message));
    },
    stored: (id: string) => secrets.get(hostedSparkSecret(id)),
    async install(
      row: HostedSparkRow,
      generation: number,
      token: string,
      check: HostedSparkCheck,
    ): Promise<boolean> {
      const key = hostedSparkSecret(row.id);
      let unused: (string | null)[] = [token];
      try {
        await locked(row.id, async () => {
          if (!live(row.id, generation) || !(await hostedSpark(db, workspaceId, row.id))) return;
          const previous = await secrets.get(key);
          if (!live(row.id, generation)) return;
          await secrets.set(key, token);
          try {
            if (!live(row.id, generation)) throw SUPERSEDED;
            await relinkThenConnect(row, check);
          } catch (error) {
            if (previous) await secrets.set(key, previous);
            else await secrets.delete(key);
            if (error === SUPERSEDED) return;
            throw error;
          }
          unused = previous === token ? [] : [previous];
          if (live(row.id, generation)) flows.set(row.id, endedSignIn('connected', null));
        });
      } finally {
        await revokeAll(row, unused);
      }
      return !unused.includes(token);
    },
    async note(row: HostedSparkRow, used: string | null, check: HostedSparkCheck): Promise<void> {
      await locked(row.id, async () => {
        if ((await secrets.get(hostedSparkSecret(row.id))) !== used) return;
        if (check.status === 'connected') await relinkThenConnect(row, check);
        else await record(row.id, check);
      });
    },
    async signOut(row: HostedSparkRow): Promise<boolean> {
      const generation = advance(row.id);
      closePending(row.id);
      const token = await locked(row.id, async () => {
        const held = await secrets.get(hostedSparkSecret(row.id));
        await secrets.delete(hostedSparkSecret(row.id));
        await record(row.id, { status: 'signed-out', statusMessage: null });
        if (live(row.id, generation)) flows.set(row.id, IDLE_SIGN_IN);
        return held;
      });
      return revokeAll(row, [token]);
    },
    async remove(row: HostedSparkRow): Promise<boolean> {
      advance(row.id);
      closePending(row.id);
      const token = await locked(row.id, async () => {
        const held = await secrets.get(hostedSparkSecret(row.id));
        await secrets.delete(hostedSparkSecret(row.id));
        await removeHostedSpark(db, workspaceId, row.id);
        closePending(row.id);
        flows.delete(row.id);
        await secrets.delete(hostedSparkSecret(row.id));
        return held;
      });
      return revokeAll(row, [token]);
    },
  };
}
