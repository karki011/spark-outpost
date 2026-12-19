import { randomUUID } from 'node:crypto';

type Fields = Record<string, unknown>;
export type RequestId = string | number | null;

type Activity = 'idle' | 'active' | 'unconfirmed';

interface SessionActivity {
  activity: Activity;
  worked: boolean;
}

interface EarlyIdle {
  update: Fields;
  echoed: ReadonlySet<string>;
}

interface Turn {
  anonymousId: string;
  id: RequestId;
  sessionId: unknown;
  promptedWhileIdle: boolean;
  activeSincePrompt: boolean;
  accepted: boolean;
  echoed: Set<string>;
  early: EarlyIdle[];
  steers: Set<RequestId>;
  acceptedSteers: number;
  provisionalIdle?: Fields;
  idle?: Fields;
}

export interface TurnEnd {
  id: RequestId;
  idle: Fields;
  heldSteers: RequestId[];
  acceptedSteers: number;
}

export type StateChange = 'turn_idle' | 'cycle_started' | 'cycle_ended' | null;
export type SteerPlacement = 'accepted' | 'queued';
export type Acceptance = 'turn_idle' | 'await_activity' | null;

const UNREPORTED_IDLE: Fields = { sessionUpdate: 'state_update', state: 'idle' };

export interface Foreground {
  resuming(sessionId: unknown): void;
  opened(sessionId: unknown): void;
  root(): unknown;
  prompted(id: RequestId, sessionId: unknown): void;
  steerable(sessionId: unknown): boolean;
  steered(id: RequestId): void;
  anonymousId(sessionId: unknown): string | undefined;
  echoed(sessionId: unknown, messageId: unknown): void;
  state(sessionId: unknown, update: Fields): StateChange;
  promptAccepted(id: RequestId, messageId: unknown): Acceptance;
  activityOverdue(id: RequestId): boolean;
  promptFailed(id: RequestId): RequestId[];
  steerAnswered(id: RequestId, inserted: boolean): SteerPlacement | null;
  end(): TurnEnd | null;
}

export function activityOf(state: unknown): Activity {
  if (state === 'idle') return 'idle';
  return state === 'running' || state === 'requires_action' ? 'active' : 'unconfirmed';
}

export function createForeground(): Foreground {
  const sessions = new Map<unknown, SessionActivity>();
  const releasedSteers = new Set<RequestId>();
  let rootId: unknown;
  let turn: Turn | undefined;

  const session = (sessionId: unknown): SessionActivity => {
    let known = sessions.get(sessionId);
    if (!known) {
      known = { activity: 'idle', worked: false };
      sessions.set(sessionId, known);
    }
    return known;
  };

  const release = (ended: Turn): RequestId[] => {
    const held = [...ended.steers];
    for (const id of held) releasedSteers.add(id);
    return held;
  };

  const current = (sessionId: unknown): Turn | undefined =>
    turn && !turn.idle && turn.sessionId === sessionId ? turn : undefined;

  return {
    resuming(sessionId) {
      sessions.set(sessionId, { activity: 'unconfirmed', worked: false });
    },
    opened(sessionId) {
      rootId = sessionId;
    },
    root: () => rootId,
    prompted(id, sessionId) {
      rootId = sessionId;
      turn = {
        anonymousId: randomUUID(),
        id,
        sessionId,
        promptedWhileIdle: session(sessionId).activity === 'idle',
        activeSincePrompt: false,
        accepted: false,
        echoed: new Set(),
        early: [],
        steers: new Set(),
        acceptedSteers: 0,
      };
    },
    steerable: (sessionId) => current(sessionId) !== undefined,
    steered(id) {
      turn?.steers.add(id);
    },
    anonymousId: (sessionId) => current(sessionId)?.anonymousId,
    echoed(sessionId, messageId) {
      if (typeof messageId === 'string') current(sessionId)?.echoed.add(messageId);
    },
    state(sessionId, update) {
      const known = session(sessionId);
      const next = activityOf(update.state);
      const leftWork = known.activity !== 'idle' && next === 'idle';
      const cycleEnded = known.worked && next === 'idle';
      const cycleStarted = !known.worked && next === 'active';
      known.activity = next;
      if (next === 'active') known.worked = true;
      if (next === 'idle') known.worked = false;
      const open = current(sessionId);
      if (!open) {
        if (sessionId !== rootId) return null;
        if (cycleEnded) return 'cycle_ended';
        return cycleStarted && !turn ? 'cycle_started' : null;
      }
      if (next === 'active') open.activeSincePrompt = true;
      if (next !== 'idle') delete open.provisionalIdle;
      if (!leftWork) return null;
      if (open.accepted || (open.promptedWhileIdle && open.activeSincePrompt)) {
        open.idle = update;
        return 'turn_idle';
      }
      open.early.push({ update, echoed: new Set(open.echoed) });
      return null;
    },
    promptAccepted(id, messageId) {
      if (!turn || turn.id !== id) return null;
      turn.accepted = true;
      const insertedBefore = turn.early.find(
        (idle) => typeof messageId === 'string' && idle.echoed.has(messageId),
      );
      if (insertedBefore) turn.idle ??= insertedBefore.update;
      const lastEarly = turn.early.at(-1)?.update;
      turn.early = [];
      if (turn.idle) return 'turn_idle';
      if (session(turn.sessionId).activity !== 'idle') return null;
      turn.provisionalIdle = lastEarly ?? UNREPORTED_IDLE;
      return 'await_activity';
    },
    activityOverdue(id) {
      if (!turn || turn.id !== id || turn.idle || !turn.provisionalIdle) return false;
      turn.idle = turn.provisionalIdle;
      return true;
    },
    promptFailed(id) {
      if (!turn || turn.id !== id) return [];
      const held = release(turn);
      turn = undefined;
      return held;
    },
    steerAnswered(id, inserted) {
      if (releasedSteers.delete(id)) return inserted ? 'queued' : null;
      if (!turn?.steers.delete(id) || !inserted) return null;
      turn.acceptedSteers += 1;
      return 'accepted';
    },
    end() {
      const ended = turn;
      const idle = ended?.idle;
      if (!ended || !idle || !ended.accepted) return null;
      turn = undefined;
      const heldSteers = release(ended);
      return {
        id: ended.id,
        idle,
        heldSteers,
        acceptedSteers: ended.acceptedSteers,
      };
    },
  };
}
