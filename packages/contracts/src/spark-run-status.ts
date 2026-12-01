import { z } from 'zod';
import {
  SUB_CHAT_STATUS_WORDS,
  subChatStatus,
  subChatStatusSchema,
  type SubChatFacts,
} from './sub-chat-status.ts';

export const sparkRunStatusSchema = z.enum([
  ...subChatStatusSchema.options,
  'queued',
  'failed',
  'stopped',
]);
export type SparkRunStatus = z.infer<typeof sparkRunStatusSchema>;

export const SPARK_RUN_STATUS_WORDS: Record<SparkRunStatus, string> = {
  ...SUB_CHAT_STATUS_WORDS,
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

function waitingOnUser(facts: SubChatFacts): boolean {
  return facts.needsInput || facts.runStatus === 'awaiting_approval';
}

export function sparkRunStatus(facts: SubChatFacts): SparkRunStatus {
  const word = subChatStatus(facts);
  if (word === 'needs_you' && !waitingOnUser(facts)) {
    return facts.runStatus === 'cancelled' ? 'stopped' : 'failed';
  }
  if (word === 'working' && facts.runStatus !== 'running') return 'queued';
  return word;
}
