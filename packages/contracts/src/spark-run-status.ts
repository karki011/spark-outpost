import { z } from 'zod';
import {
  THREAD_STATUS_WORDS,
  threadStatus,
  threadStatusSchema,
  type ThreadFacts,
} from './thread-status.ts';

export const sparkRunStatusSchema = z.enum([
  ...threadStatusSchema.options,
  'queued',
  'failed',
  'stopped',
]);
export type SparkRunStatus = z.infer<typeof sparkRunStatusSchema>;

export const SPARK_RUN_STATUS_WORDS: Record<SparkRunStatus, string> = {
  ...THREAD_STATUS_WORDS,
  queued: 'Queued',
  failed: 'Failed',
  stopped: 'Stopped',
};

export const SPARK_RUN_STATUS_ORDER: readonly SparkRunStatus[] = [
  'needs_you',
  'working',
  'queued',
  'held',
  'ready_for_review',
  'done',
  'failed',
  'stopped',
];

function waitingOnUser(facts: ThreadFacts): boolean {
  return facts.needsInput || facts.runStatus === 'awaiting_approval';
}

export function sparkRunStatus(facts: ThreadFacts): SparkRunStatus {
  const word = threadStatus(facts);
  if (word === 'needs_you' && !waitingOnUser(facts)) {
    return facts.runStatus === 'cancelled' ? 'stopped' : 'failed';
  }
  if (word === 'working' && facts.runStatus !== 'running') return 'queued';
  return word;
}
