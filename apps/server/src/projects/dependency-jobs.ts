import { mkdir, rm } from 'node:fs/promises';
import path from 'node:path';
import { setTimeout as pause } from 'node:timers/promises';
import type { TerminalDependencies } from '@spark-outpost/contracts';
import type { Db } from '../persistence/db.ts';
import { endRecordedProcess, recordProcess } from '../terminal/process-identity.ts';
import {
  DependencyLockBlocked,
  dependencyLockHeld,
  exists,
  pendingDir,
  processFile,
  takeDependencyLock,
  type DependencyLock,
} from './dependency-lock.ts';
import {
  clearDependencyFailure,
  dependencyFailure,
  saveDependencyFailure,
} from './dependency-failure.ts';
import { dependencySwitch, prepareSwitched } from './dependency-switch.ts';
import { prepareDependencies, type DepsOptions, type DepsPrep } from './worktree-deps.ts';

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
  blockedLimitMs?: number;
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
  installs: InstallNews;
  controller: AbortController;
  work: Promise<DepsResult>;
}

interface InstallNews {
  tell(command: string): void;
  hear(listener: DepsJob['onInstall']): void;
}

type Ended = Omit<DepsResult, 'ms'>;

const FAILED = 'Dependencies could not be prepared in this session’s worktree.';
const STAGING_DIR = 'staging';
const LOCK_POLL_MS = 250;
const BLOCKED_LIMIT_MS = 30_000;
const NOTHING: Ended = { outcome: 'nothing', prep: null };
const STOPPED: Ended = { outcome: 'stopped', prep: null };

function installNews(): InstallNews {
  const listeners: ((command: string) => void)[] = [];
  let told: string | null = null;
  return {
    tell(command) {
      told = command;
      for (const listener of listeners) listener(command);
    },
    hear(listener) {
      if (!listener) return;
      listeners.push(listener);
      if (told !== null) listener(told);
    },
  };
}

function failedPrep(ms: number, note = FAILED): DepsPrep {
  return {
    method: 'skipped',
    durationMs: Math.round(ms),
    note,
    folders: 0,
    lockfileMatched: null,
    stale: true,
  };
}

export async function markUnfinishedDependencies(copy: string): Promise<void> {
  if (!(await exists(path.join(copy, 'package.json')))) return;
  const pending = await pendingDir(copy);
  if (pending) await mkdir(pending, { recursive: true });
}

export async function blockedDependencies(copy: string): Promise<boolean> {
  const pending = await pendingDir(copy);
  return pending !== null && (await exists(pending)) && (await dependencyFailure(pending)) !== null;
}

export async function unfinishedDependencies(copy: string): Promise<boolean> {
  const pending = await pendingDir(copy);
  return pending !== null && (await exists(pending));
}

async function lockWhenFree(
  pending: string,
  signal: AbortSignal,
  blockedLimitMs: number,
): Promise<{ lock: DependencyLock | null; waited: boolean }> {
  let blockedFrom: number | null = null;
  const take = async () => {
    try {
      const lock = await takeDependencyLock(pending);
      blockedFrom = null;
      return lock;
    } catch (error) {
      if (!(error instanceof DependencyLockBlocked)) throw error;
      blockedFrom ??= performance.now();
      if (performance.now() - blockedFrom < blockedLimitMs) return null;
      if (!(await dependencyLockHeld(pending))) throw error;
      blockedFrom = null;
      return null;
    }
  };
  for (let waited = false; ; waited = true) {
    const lock = await take();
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

  const settled = async (
    owner: string,
    pending: string | null,
    prep: DepsPrep | null,
  ): Promise<Ended> => {
    const failure = prep?.stale ? (prep.note ?? FAILED) : null;
    if (pending) {
      if (prep?.stale) await saveDependencyFailure(pending, prep).catch(() => undefined);
      await rm(pending, { recursive: true, force: true }).catch(() => undefined);
    }
    show(owner, failure ? { state: 'failed', step: null, note: failure } : null);
    return { outcome: failure ? 'failed' : 'prepared', prep };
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
      await clearDependencyFailure(pending);
      await rm(processFile(pending), { force: true });
      await rm(path.join(pending, STAGING_DIR), { recursive: true, force: true });
      await mkdir(path.join(pending, STAGING_DIR), { recursive: true });
    }
    show(owner, { state: 'preparing', step: null, note: null });
    let prep: DepsPrep | null;
    const from = now();
    const change = pending ? await dependencySwitch(pending) : null;
    try {
      const options: DepsOptions = {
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
      };
      prep = change
        ? await prepareSwitched(prepare, job.main, job.copy, change, options)
        : await prepare(job.main, job.copy, options);
    } catch {
      prep = failedPrep(now() - from);
    }
    return signal.aborted ? STOPPED : settled(owner, pending, prep);
  };

  const doneElsewhere = async (owner: string, pending: string): Promise<Ended> => {
    const prep = await dependencyFailure(pending);
    show(owner, prep ? { state: 'failed', step: null, note: prep.note ?? FAILED } : null);
    return prep ? { outcome: 'failed', prep } : NOTHING;
  };

  const locked = async (
    owner: string,
    job: DepsJob,
    controller: AbortController,
    pending: string,
  ): Promise<Ended> => {
    const { signal } = controller;
    const held = await dependencyLockHeld(pending);
    if (held) {
      show(owner, { state: 'preparing', step: null, note: null });
    } else {
      await mkdir(pending, { recursive: true });
    }
    const from = now();
    const taken = await lockWhenFree(
      pending,
      signal,
      options.blockedLimitMs ?? BLOCKED_LIMIT_MS,
    ).catch((error: unknown) => {
      if (error instanceof DependencyLockBlocked) return error;
      throw error;
    });
    if (taken instanceof DependencyLockBlocked) {
      if (!(await exists(pending))) return doneElsewhere(owner, pending);
      const prep = failedPrep(now() - from, `${FAILED} ${taken.message}`);
      await saveDependencyFailure(pending, prep).catch(() => undefined);
      show(owner, { state: 'failed', step: null, note: prep.note });
      return { outcome: 'failed', prep };
    }
    const { lock, waited } = taken;
    if (!lock) return STOPPED;
    const unwatch = stopWhenAsked(lock, controller);
    try {
      if ((held || waited) && !(await exists(pending))) {
        return await doneElsewhere(owner, pending);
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
    if (current) {
      current.installs.hear(job.onInstall);
      return current.work;
    }
    if (closed) return Promise.resolve({ ...STOPPED, ms: 0 });
    const controller = new AbortController();
    const installs = installNews();
    installs.hear(job.onInstall);
    const work = run(owner, { ...job, onInstall: installs.tell }, controller)
      .catch((): DepsResult => {
        show(owner, { state: 'failed', step: null, note: FAILED });
        return { outcome: 'failed', prep: failedPrep(0), ms: 0 };
      })
      .finally(() => {
        if (running.get(owner)?.controller === controller) running.delete(owner);
      });
    running.set(owner, { controller, installs, work });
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
