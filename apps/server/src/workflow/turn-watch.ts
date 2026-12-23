import {
  TURN_QUIET_MS,
  TURN_WATCH_ACTIVITY,
  turnWatchText,
  type TurnWatch,
} from '@spark-outpost/contracts';
import type { ProviderOutput } from '../providers/provider.ts';
import type { Append } from './agent-turn.ts';
import { runEvents } from './run-events.ts';
import { watchRepeats, type SteerNote } from './repeat-watch.ts';

export const TURN_WATCH_TICK_MS = 15_000;
export const PARKED_RECORD_MS = 5 * 60_000;

export interface TurnWatcher {
  observe(output: ProviderOutput): void;
  steersUnanswered(count: number): void;
  dispose(): Promise<void>;
}

export interface TurnWatchOptions {
  runId: string;
  append: Append;
  quietMs?: number;
  tickMs?: number;
  parkedEveryMs?: number;
  now?: () => number;
  log?: (line: string) => void;
  steer?: SteerNote | undefined;
  secretValues?: readonly string[] | undefined;
}

interface Parked {
  agents: number;
  tasks: number;
  wakesAt?: number;
}

export interface WatchFacts {
  lastEventAt: number;
  startedAt: number;
  parked: (Parked & { since: number }) | null;
  steers: { count: number; since: number } | null;
}

export function watchRecord(facts: WatchFacts, quiet: boolean): TurnWatch {
  const { parked, steers } = facts;
  const state = steers ? 'steer' : parked ? 'parked' : 'prompt';
  const since = steers?.since ?? parked?.since ?? facts.startedAt;
  return {
    state,
    since: new Date(since).toISOString(),
    lastEventAt: new Date(facts.lastEventAt).toISOString(),
    quiet,
    ...(parked ? { agents: parked.agents, tasks: parked.tasks } : {}),
    ...(parked?.wakesAt === undefined ? {} : { wakesAt: parked.wakesAt }),
    ...(steers ? { steers: steers.count } : {}),
  };
}

function parkedBy(output: ProviderOutput & { kind: 'background_work' }): Parked | null {
  if (output.agents + output.tasks === 0 && output.wakesAt === undefined) return null;
  return {
    agents: output.agents,
    tasks: output.tasks,
    ...(output.wakesAt === undefined ? {} : { wakesAt: output.wakesAt }),
  };
}

export function watchTurn(options: TurnWatchOptions): TurnWatcher {
  const { runId, append } = options;
  const now = options.now ?? Date.now;
  const quietMs = options.quietMs ?? TURN_QUIET_MS;
  const parkedEveryMs = options.parkedEveryMs ?? PARKED_RECORD_MS;
  const log = options.log ?? ((line: string) => console.warn(line));
  const facts: WatchFacts = { lastEventAt: now(), startedAt: now(), parked: null, steers: null };
  let flagged = false;
  let savedQuiet = false;
  let writes = 0;
  let recordedAt = now();
  let writing: Promise<unknown> = Promise.resolve();
  const repeats = watchRepeats({
    runId,
    append,
    steer: options.steer,
    secretValues: options.secretValues,
    log,
  });

  const record = (quiet: boolean) => {
    recordedAt = now();
    const content = { ...watchRecord(facts, quiet) };
    const event = runEvents.activity(TURN_WATCH_ACTIVITY, TURN_WATCH_ACTIVITY, content);
    writes += 1;
    writing = writing
      .then(() => append(event, { bestEffort: true }))
      .then(
        () => {
          savedQuiet = quiet;
        },
        () => undefined,
      )
      .finally(() => {
        writes -= 1;
      });
  };
  const clearSavedQuiet = () => {
    if (!flagged && savedQuiet && writes === 0) record(false);
  };
  const heard = () => {
    facts.lastEventAt = now();
    if (!flagged) return clearSavedQuiet();
    flagged = false;
    record(false);
  };
  const tick = () => {
    const quiet = now() - facts.lastEventAt >= quietMs;
    if (quiet && !flagged) {
      flagged = true;
      const last = new Date(facts.lastEventAt).toISOString();
      log(
        `Run ${runId} has had no agent event since ${last} (${turnWatchText(watchRecord(facts, true))}). It keeps running.`,
      );
      record(true);
      return;
    }
    const due = now() - recordedAt >= parkedEveryMs;
    if (due && (flagged || facts.parked)) record(flagged);
    clearSavedQuiet();
  };
  const timer = setInterval(tick, options.tickMs ?? TURN_WATCH_TICK_MS);

  return {
    observe(output) {
      repeats.observe(output);
      if (output.kind === 'main_agent') return;
      if (output.kind !== 'background_work') return heard();
      const parked = parkedBy(output);
      facts.parked = parked ? { ...parked, since: facts.parked?.since ?? now() } : null;
    },
    steersUnanswered(count) {
      facts.steers = count > 0 ? { count, since: facts.steers?.since ?? now() } : null;
    },
    async dispose() {
      clearInterval(timer);
      await repeats.finish();
      if (flagged) record(false);
      flagged = false;
      await writing;
      clearSavedQuiet();
      await writing;
    },
  };
}
