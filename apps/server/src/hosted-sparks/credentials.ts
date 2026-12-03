import type { GoogleSignInFlow } from '@spark-outpost/contracts';
import type { Loopback } from '../calendar/cloud/loopback.ts';
import { relinkCloudChats } from '../cloud-chats/store.ts';
import type { Db } from '../persistence/db.ts';
import { hostedSparkSecret, type SecretStore } from '../setup/secrets.ts';
import {
  clearHostedSparkRelink,
  hostedSpark,
  recordHostedSparkCheck,
  removeHostedSpark,
  type HostedSparkCheck,
  type HostedSparkRow,
} from './store.ts';

export interface SignInTicket {
  attempt: number;
  stops: number;
}

export interface PendingSignIn {
  state: string;
  verifier: string;
  redirectUri: string;
  loopback: Loopback;
  timer: NodeJS.Timeout;
  ticket: SignInTicket;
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

export function hostedCredentials({ db, workspaceId, secrets, revoke }: CredentialDeps) {
  const stops = new Map<string, number>();
  const attempts = new Map<string, number>();
  const installed = new Map<string, number>();
  const queues = new Map<string, Promise<unknown>>();
  const flows = new Map<string, GoogleSignInFlow>();
  const pending = new Map<string, PendingSignIn>();

  const stopsOf = (id: string) => stops.get(id) ?? 0;

  const requestStop = (id: string) => {
    stops.set(id, stopsOf(id) + 1);
    closePending(id);
  };

  const queued = <T>(id: string, task: () => Promise<T>): Promise<T> => {
    const next = (queues.get(id) ?? Promise.resolve()).then(task, task);
    queues.set(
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

  const current = (id: string, ticket: SignInTicket) =>
    attempts.get(id) === ticket.attempt && stopsOf(id) === ticket.stops;

  const record = (id: string, check: HostedSparkCheck) =>
    recordHostedSparkCheck(db, workspaceId, id, check);

  const revokeAll = async (row: HostedSparkRow, tokens: readonly (string | null)[]) => {
    const results = await Promise.all(
      tokens.filter((token): token is string => token !== null).map((token) => revoke(row, token)),
    );
    return results.every(Boolean);
  };

  async function store(row: HostedSparkRow, token: string, check: HostedSparkCheck) {
    const key = hostedSparkSecret(row.id);
    const previous = await secrets.get(key);
    if (previous !== token) await secrets.set(key, token);
    try {
      await record(row.id, { ...check, relink: true });
    } catch (error) {
      if (previous) await secrets.set(key, previous);
      else await secrets.delete(key);
      throw error;
    }
    return previous === token ? null : previous;
  }

  return {
    flowOf: (id: string) => flows.get(id) ?? IDLE_SIGN_IN,
    beginSignIn(id: string): SignInTicket {
      closePending(id);
      const attempt = (attempts.get(id) ?? 0) + 1;
      attempts.set(id, attempt);
      return { attempt, stops: stopsOf(id) };
    },
    hold(id: string, waiting: PendingSignIn, flow: GoogleSignInFlow): boolean {
      if (!current(id, waiting.ticket)) return false;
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
    cancel(id: string): Promise<GoogleSignInFlow> {
      requestStop(id);
      return queued(id, async () => {
        const flow = flows.get(id) ?? IDLE_SIGN_IN;
        if (flow.status === 'connected') return flow;
        flows.set(id, IDLE_SIGN_IN);
        return IDLE_SIGN_IN;
      });
    },
    failSignIn(id: string, ticket: SignInTicket, message: string) {
      if (current(id, ticket)) flows.set(id, endedSignIn('failed', message));
    },
    stored: (id: string) => secrets.get(hostedSparkSecret(id)),
    async install(
      row: HostedSparkRow,
      ticket: SignInTicket,
      token: string,
      check: HostedSparkCheck,
    ): Promise<boolean> {
      let unused: (string | null)[] = [token];
      try {
        await queued(row.id, async () => {
          if (stopsOf(row.id) !== ticket.stops) return;
          if ((installed.get(row.id) ?? 0) > ticket.attempt) return;
          if (!(await hostedSpark(db, workspaceId, row.id))) return;
          unused = [await store(row, token, check)];
          installed.set(row.id, ticket.attempt);
          if (!pending.has(row.id)) flows.set(row.id, endedSignIn('connected', null));
        });
      } finally {
        await revokeAll(row, unused);
      }
      return !unused.includes(token);
    },
    async apply(row: HostedSparkRow, used: string | null, check: HostedSparkCheck): Promise<void> {
      await queued(row.id, async () => {
        if ((await secrets.get(hostedSparkSecret(row.id))) !== used) return;
        await record(row.id, check);
      });
    },
    async relink(row: HostedSparkRow): Promise<void> {
      if (!row.relinkPending) return;
      try {
        await relinkCloudChats(db, workspaceId, row.id, row.origin);
        await clearHostedSparkRelink(db, workspaceId, row.id);
      } catch (error) {
        console.error('Cloud chats could not be relinked:', (error as Error).message);
      }
    },
    async signOut(row: HostedSparkRow): Promise<boolean> {
      requestStop(row.id);
      const token = await queued(row.id, async () => {
        const held = await secrets.get(hostedSparkSecret(row.id));
        await record(row.id, { status: 'signed-out', statusMessage: null });
        await secrets.delete(hostedSparkSecret(row.id));
        installed.delete(row.id);
        if (!pending.has(row.id)) flows.set(row.id, IDLE_SIGN_IN);
        return held;
      });
      return revokeAll(row, [token]);
    },
    async remove(row: HostedSparkRow): Promise<boolean> {
      requestStop(row.id);
      let held: string | null = null;
      let removed = false;
      try {
        await queued(row.id, async () => {
          held = await secrets.get(hostedSparkSecret(row.id));
          await removeHostedSpark(db, workspaceId, row.id);
          removed = true;
          closePending(row.id);
          flows.delete(row.id);
          installed.delete(row.id);
          await secrets.delete(hostedSparkSecret(row.id));
        });
      } catch (error) {
        if (removed) await revokeAll(row, [held]);
        throw error;
      }
      return revokeAll(row, [held]);
    },
  };
}
