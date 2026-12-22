import { mkdir, rm } from 'node:fs/promises';
import path from 'node:path';
import { setTimeout as pause } from 'node:timers/promises';
import type { TerminalDependencies } from '@spark-outpost/contracts';
import type { Db } from '../persistence/db.ts';
import { endRecordedProcess, recordProcess } from '../terminal/process-identity.ts';
import {
  dependencyLockHeld,
  exists,
  pendingDir,
  processFile,
  takeDependencyLock,
  type DependencyLock,
} from './dependency-lock.ts';
import { prepareDependencies, type DepsPrep } from './worktree-deps.ts';

export interface DepsJob {
  main: string;
  copy: string;
  onInstall?: (command: string) => void;
}

export type DepsOutcome = 'prepared' | 'failed' | 'stopped' | 'nothing';

export interface DepsResult {
  outcome: DepsOutcome;
  prep: DepsPrep | null;
  ms: number;
}

export interface DepsEnded {
  owner: string;
  outcome: DepsOutcome;
  method: DepsPrep['method'] | null;
  ms: number;
}

export interface DependencyJobsOptions {
  prepare?: typeof prepareDependencies;
  changed?: (owner: string) => void;
  ended?: (result: DepsEnded) => void;
  now?: () => number;
}

export interface DependencyJobs {
  start(owner: string, job: DepsJob): Promise<DepsResult>;
  resume(db: Db, conversationId: string, cwd: string): Promise<void>;
  status(owner: string): TerminalDependencies | null;
  running(owner: string): boolean;
  stop(owner: string): Promise<void>;
  stopAll(): Promise<void>;
}

interface Running {
  controller: AbortController;
  work: Promise<DepsResult>;
}

type Ended = Omit<DepsResult, 'ms'>;

const FAILED = 'Dependencies could not be prepared in this session’s worktree.';
const STAGING_DIR = 'staging';
const LOCK_POLL_MS = 250;
const NOTHING: Ended = { outcome: 'nothing', prep: null };
const STOPPED: Ended = { outcome: 'stopped', prep: null };

export async function unfinishedDependencies(copy: string): Promise<boolean> {
  const pending = await pendingDir(copy);
  return pending !== null && (await exists(pending));
}

async function lockWhenFree(
  pending: string,
  signal: AbortSignal,
): Promise<{ lock: DependencyLock | null; waited: boolean }> {
  for (let waited = false; ; waited = true) {
    const lock = await takeDependencyLock(pending);
    if (lock || signal.aborted) return { lock, waited };
    await pause(LOCK_POLL_MS, undefined, { signal }).catch(() => undefined);
  }
}

function stopWhenAsked(lock: DependencyLock, controller: AbortController): () => void {
  const watch = setInterval(() => {
    void lock.stopAsked().then((asked) => {
      if (asked) controller.abort();
    });
  }, LOCK_POLL_MS);
  return () => clearInterval(watch);
}

export function dependencyJobs(options: DependencyJobsOptions = {}): DependencyJobs {
  const prepare = options.prepare ?? prepareDependencies;
  const now = options.now ?? (() => performance.now());
  const running = new Map<string, Running>();
  const shown = new Map<string, TerminalDependencies>();
  let closed = false;
  const show = (owner: string, status: TerminalDependencies | null) => {
    if (status) shown.set(owner, status);
    else if (!shown.delete(owner)) return;
    options.changed?.(owner);
  };

  const preparing = async (
    owner: string,
    job: DepsJob,
    signal: AbortSignal,
    pending: string | null,
  ): Promise<Ended> => {
    if (pending) {
      await endRecordedProcess(processFile(pending));
      if (signal.aborted) return STOPPED;
      await rm(pending, { recursive: true, force: true });
      await mkdir(path.join(pending, STAGING_DIR), { recursive: true });
    }
    show(owner, { state: 'preparing', step: null, note: null });
    let prep: DepsPrep | null = null;
    let failure: string | null = null;
    try {
      prep = await prepare(job.main, job.copy, {
        root: job.main,
        signal,
        ...(job.onInstall ? { onInstall: job.onInstall } : {}),
        ...(pending
          ? {
              staging: path.join(pending, STAGING_DIR),
              onProcess: (pid: number) =>
                void recordProcess(processFile(pending), pid).catch(() => undefined),
            }
          : {}),
        onPhase: (step) => {
          if (!signal.aborted) show(owner, { state: 'preparing', step, note: null });
        },
      });
      if (prep?.stale) failure = prep.note ?? FAILED;
    } catch {
      failure = FAILED;
    }
    if (signal.aborted) return { outcome: 'stopped', prep };
    if (pending) await rm(pending, { recursive: true, force: true }).catch(() => undefined);
    show(owner, failure ? { state: 'failed', step: null, note: failure } : null);
    return { outcome: failure ? 'failed' : 'prepared', prep };
  };

  const locked = async (
    owner: string,
    job: DepsJob,
    controller: AbortController,
    pending: string,
  ): Promise<Ended> => {
    const { signal } = controller;
    if (await dependencyLockHeld(pending)) {
      show(owner, { state: 'preparing', step: null, note: null });
    } else {
      await mkdir(pending, { recursive: true });
    }
    const { lock, waited } = await lockWhenFree(pending, signal);
    if (!lock) return STOPPED;
    const unwatch = stopWhenAsked(lock, controller);
    try {
      if (waited && !(await exists(pending))) {
        show(owner, null);
        return NOTHING;
      }
      return await preparing(owner, job, signal, pending);
    } finally {
      unwatch();
      await lock.release();
    }
  };

  const run = async (
    owner: string,
    job: DepsJob,
    controller: AbortController,
  ): Promise<DepsResult> => {
    const from = now();
    let ended = NOTHING;
    if (await exists(path.join(job.copy, 'package.json'))) {
      const pending = await pendingDir(job.copy);
      ended = pending
        ? await locked(owner, job, controller, pending)
        : await preparing(owner, job, controller.signal, null);
    }
    if (ended.outcome === 'stopped') show(owner, null);
    const { outcome, prep } = ended;
    const ms = now() - from;
    options.ended?.({ owner, outcome, method: prep?.method ?? null, ms });
    return { outcome, prep, ms };
  };

  const start = (owner: string, job: DepsJob): Promise<DepsResult> => {
    const current = running.get(owner);
    if (current) return current.work;
    if (closed) return Promise.resolve({ ...STOPPED, ms: 0 });
    const controller = new AbortController();
    const work = run(owner, job, controller)
      .catch((): DepsResult => {
        show(owner, { state: 'failed', step: null, note: FAILED });
        return { outcome: 'failed', prep: null, ms: 0 };
      })
      .finally(() => {
        if (running.get(owner)?.controller === controller) running.delete(owner);
      });
    running.set(owner, { controller, work });
    return work;
  };

  const stop = async (owner: string) => {
    const job = running.get(owner);
    job?.controller.abort();
    await job?.work;
    show(owner, null);
  };

  return {
    start,
    async resume(db, conversationId, cwd) {
      if (running.has(conversationId)) return;
      const { rows } = await db.query<{ repo_root: string }>(
        `SELECT repo_root FROM chat_worktrees
         WHERE conversation_id = $1 AND path = $2 AND removed_at IS NULL AND NOT in_place`,
        [conversationId, cwd],
      );
      const main = rows[0]?.repo_root;
      if (main && (await unfinishedDependencies(cwd))) {
        void start(conversationId, { main, copy: cwd });
      }
    },
    status: (owner) => shown.get(owner) ?? null,
    running: (owner) => running.has(owner),
    stop,
    stopAll: async () => {
      closed = true;
      await Promise.all([...running.keys()].map(stop));
    },
  };
}
