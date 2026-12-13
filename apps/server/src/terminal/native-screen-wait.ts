import type { NativeTerminalSession } from '@spark-outpost/contracts';
import type { Db } from '../persistence/db.ts';
import { nativeTerminalRow } from '../persistence/native-terminals.ts';
import { setNativeTerminalState } from '../persistence/native-terminal-turns.ts';
import type { LiveSession } from './native-runtime-types.ts';
import { menuOpen } from './remote/native-remote.ts';
import type { TerminalSessions } from './sessions.ts';

type State = NativeTerminalSession['state'];

export const SCREEN_POLL_MS = 1500;
export const MENU_POLLS = 2;

const SCREEN_WAIT: State = 'waiting_for_input';
const BUSY_OR_IDLE: ReadonlySet<State> = new Set(['unknown', 'starting', 'working', 'ready']);

export interface Held {
  state: State;
  reason: string | null;
}

export interface ScreenWait {
  held: Held | null;
  seen: number;
  hookEvents: number;
}

export interface ScreenStep extends ScreenWait {
  next: Held | null;
}

export const NO_SCREEN_WAIT: ScreenWait = { held: null, seen: 0, hookEvents: 0 };

export function screenWaitStep(
  row: Held,
  wait: ScreenWait,
  menu: boolean,
  hookEvents: number,
): ScreenStep {
  const idle = { next: null, ...NO_SCREEN_WAIT, hookEvents };
  if (wait.held) {
    if (row.state !== SCREEN_WAIT || hookEvents !== wait.hookEvents) return idle;
    if (menu) return { next: null, ...wait };
    return { ...idle, next: wait.held };
  }
  if (!menu || !BUSY_OR_IDLE.has(row.state)) return idle;
  const seen = wait.seen + 1;
  if (seen < MENU_POLLS) return { ...idle, seen };
  const held = { state: row.state, reason: row.reason };
  return { next: { state: SCREEN_WAIT, reason: row.reason }, held, seen: 0, hookEvents };
}

export function watchScreenWaits({
  db,
  live,
  terminals,
  enqueue,
  intervalMs = SCREEN_POLL_MS,
}: {
  db: Db;
  live: ReadonlyMap<string, LiveSession>;
  terminals: Pick<TerminalSessions, 'screen'>;
  enqueue: <T>(session: LiveSession, work: () => Promise<T>) => Promise<T>;
  intervalMs?: number;
}) {
  const waits = new WeakMap<LiveSession, ScreenWait>();
  const settle = async (session: LiveSession, menu: boolean) => {
    if (live.get(session.row.conversation_id) !== session) return;
    const row = await nativeTerminalRow(db, session.row.conversation_id);
    if (!row || row.id !== session.row.id || row.generation !== session.row.generation) return;
    const wait = waits.get(session) ?? NO_SCREEN_WAIT;
    const step = screenWaitStep(row, wait, menu, session.hookEvents ?? 0);
    waits.set(session, { held: step.held, seen: step.seen, hookEvents: step.hookEvents });
    if (!step.next) return;
    if (await setNativeTerminalState(db, { ...session.row, ...step.next }))
      session.row.state = step.next.state;
  };
  const check = async (session: LiveSession) => {
    const screen = await terminals.screen(session.row.id).catch(() => null);
    if (screen === null) return;
    const menu = menuOpen(screen);
    const wait = waits.get(session) ?? NO_SCREEN_WAIT;
    if (!menu && !wait.held && wait.seen === 0) return;
    await enqueue(session, () => settle(session, menu));
  };
  let checking = false;
  const tick = async () => {
    if (checking) return;
    checking = true;
    try {
      await Promise.all([...live.values()].map((session) => check(session).catch(() => undefined)));
    } finally {
      checking = false;
    }
  };
  const timer = setInterval(() => void tick(), intervalMs);
  timer.unref();
  return {
    check: tick,
    stop: () => clearInterval(timer),
  };
}
