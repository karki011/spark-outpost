import type { Db } from '../persistence/db.ts';
import {
  OWN_CHAT_LABELS,
  SPARK_TOOL_READ,
  recordObservation,
  turnObservations,
  type Observation,
} from '../persistence/observations.ts';
import type { NewRailFlag } from '../persistence/rail-flags.ts';
import { raiseRailFlag } from './raise-flag.ts';
import type { ProtocolObserver } from '../providers/provider.ts';

export interface EgressAsk {
  approvalId: string;
  subject: string;
  reason: string | null;
  observed: readonly string[];
  sendsTo?: string | undefined;
}

export interface SentOutNote {
  toolCallId: string | null;
  subject: string;
  target: string;
  observed: readonly string[];
  approvalId?: string | undefined;
}

export interface RunObservations {
  record(observation: Observation): void;
  labels(): Promise<string[]>;
  completeLabels(): Promise<string[] | null>;
  egressAsked(ask: EgressAsk): void;
  sentOut(note: SentOutNote): void;
  crossed(flag: NewRailFlag): Promise<void>;
  later(work: () => Promise<void>): void;
  settled(): Promise<void>;
  recordsLost(): boolean;
}

type Write = () => Promise<void>;

export interface LostRecords {
  add(write: Write): void;
  retry(): Promise<void>;
  any(): boolean;
}

const LOST_MAX = 1000;
const RETRY_GAP_MS = 5000;

export interface LostRecordsOptions {
  retryGapMs?: number;
  now?: () => number;
}

export function createLostRecords(options: LostRecordsOptions = {}): LostRecords {
  const gap = options.retryGapMs ?? RETRY_GAP_MS;
  const now = options.now ?? Date.now;
  let held: Write[] = [];
  let overflowed = false;
  let running: Promise<void> | null = null;
  let notBefore = -Infinity;

  const pass = async () => {
    for (const write of [...held]) {
      const saved = await write().then(
        () => true,
        () => false,
      );
      if (!saved) {
        const at = held.indexOf(write);
        held = [...held.slice(0, at), ...held.slice(at + 1), write];
        notBefore = now() + gap;
        return;
      }
      held = held.filter((entry) => entry !== write);
    }
  };

  return {
    add(write) {
      if (held.length < LOST_MAX) held.push(write);
      else overflowed = true;
    },
    retry() {
      if (running) return running;
      if (held.length === 0 || now() < notBefore) return Promise.resolve();
      running = pass().finally(() => {
        running = null;
      });
      return running;
    },
    any: () => overflowed || held.length > 0,
  };
}

const processLostRecords = createLostRecords();

export interface RunObservationsOptions {
  db: Db;
  runId: string;
  audit?: ProtocolObserver | undefined;
  lost?: LostRecords | undefined;
}

const MAX_LABEL = 200;
const RETIRED_LABELS = new Set(OWN_CHAT_LABELS);

const keyOf = (observation: Observation) => `${observation.source}\u0000${observation.label}`;

function labelsOf(observations: readonly Observation[]): string[] {
  const counted = observations.filter(
    ({ label }) => !RETIRED_LABELS.has(label) && !label.startsWith(SPARK_TOOL_READ),
  );
  return [...new Set(counted.map((observation) => observation.label))];
}

export function createRunObservations(options: RunObservationsOptions): RunObservations {
  const seen = new Map<string, Observation>();
  const flagged = new Set<string>();
  let writes: Promise<void> = Promise.resolve();
  const lost = options.lost ?? processLostRecords;

  const audit = (method: string, params: Record<string, unknown>) => {
    try {
      options.audit?.message('harness', { method, params });
    } catch (error) {
      console.error('Could not audit an observation', error);
    }
  };

  const crossed = (flag: NewRailFlag) =>
    raiseRailFlag(options.db, options.runId, options.audit, flag);

  const flag = (note: SentOutNote) =>
    crossed({
      toolCallId: note.toolCallId,
      rail: 'sent_out',
      paths: [note.target],
      inside: false,
      originals: [],
      read: note.observed,
    });

  const later = (work: () => Promise<void>) => {
    writes = writes
      .then(work)
      .catch((error: unknown) => console.error('Could not record an observation', error));
  };

  const save = (observation: Observation) => {
    const write = () => recordObservation(options.db, options.runId, observation);
    later(async () => {
      await lost.retry();
      await write().catch((error: unknown) => {
        lost.add(write);
        throw error;
      });
    });
  };

  return {
    record(observation) {
      const label = observation.label.slice(0, MAX_LABEL);
      const kept = { source: observation.source, label };
      const key = keyOf(kept);
      if (label === '' || seen.has(key)) return;
      seen.set(key, kept);
      if (!label.startsWith(SPARK_TOOL_READ)) {
        audit('spark/observed', { source: kept.source, label: kept.label });
      }
      save(kept);
    },
    async labels() {
      const stored = await turnObservations(options.db, options.runId).catch((error: unknown) => {
        console.error('Could not read observations', error);
        return [];
      });
      return labelsOf([...stored, ...seen.values()]);
    },
    async completeLabels() {
      const stored = await turnObservations(options.db, options.runId).catch((error: unknown) => {
        console.error('Could not read observations', error);
        return null;
      });
      return stored === null ? null : labelsOf([...stored, ...seen.values()]);
    },
    egressAsked(ask) {
      audit('spark/egress', {
        approvalId: ask.approvalId,
        subject: ask.subject,
        reason: ask.reason,
        observed: ask.observed,
        ...(ask.sendsTo ? { sendsTo: ask.sendsTo } : {}),
      });
    },
    sentOut(note) {
      audit('spark/egress', {
        outcome: 'ran',
        subject: note.subject,
        sendsTo: note.target,
        observed: note.observed,
        ...(note.approvalId ? { approvalId: note.approvalId } : {}),
      });
      if (flagged.has(note.target)) return;
      flagged.add(note.target);
      later(() => flag(note));
    },
    crossed,
    later,
    async settled() {
      let awaited: Promise<void> | null = null;
      while (awaited !== writes) {
        awaited = writes;
        await awaited;
      }
      await lost.retry();
    },
    recordsLost: () => lost.any(),
  };
}
