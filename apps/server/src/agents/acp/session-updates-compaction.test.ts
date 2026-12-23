import type { SessionUpdate } from '@agentclientprotocol/sdk/unstable';
import { describe, expect, it } from 'vitest';
import type { ProviderOutput } from '../../providers/provider.ts';
import {
  COMPACTED_LINE,
  COMPACTING_STEP,
  COMPACTION_FAILED_LINE,
  completedCompactions,
  markToldCompactions,
} from './compaction-lines.ts';
import { createUpdateMapper } from './session-updates.ts';

const compaction = (compactionId: string, status: string, error?: string): SessionUpdate => ({
  sessionUpdate: 'compaction_update',
  compactionId,
  status,
  ...(error ? { error } : {}),
});

const summaryChunk = (compactionId: string, text: string): SessionUpdate => ({
  sessionUpdate: 'compaction_summary_chunk',
  compactionId,
  content: { type: 'text', text },
});

const lines = (outputs: readonly ProviderOutput[]) =>
  outputs.flatMap((output) => (output.kind === 'step_started' ? [output.name] : []));

function mapAll(updates: readonly SessionUpdate[]) {
  const mapper = createUpdateMapper();
  const outputs = updates.flatMap((update) => mapper.map(update));
  return { mapper, outputs };
}

describe('ACP compaction updates', () => {
  it('shows one plain line when a compaction completes, and never the summary as reply text', () => {
    const { mapper, outputs } = mapAll([
      compaction('c1', 'in_progress'),
      summaryChunk('c1', 'The user asked for a parser.'),
      compaction('c1', 'completed'),
    ]);
    expect(lines(outputs)).toEqual([COMPACTING_STEP, COMPACTED_LINE]);
    expect(outputs.some((output) => output.kind === 'text_delta')).toBe(false);
    expect(mapper.repliedWithText()).toBe(false);
    expect(mapper.didWork()).toBe(true);
  });

  it('shows a repeated or late terminal update for the same compaction once', () => {
    const { outputs } = mapAll([
      compaction('c1', 'completed'),
      compaction('c1', 'completed'),
      compaction('c2', 'cancelled'),
      compaction('c2', 'completed'),
      compaction('c3', 'failed', 'too large'),
      compaction('c3', 'completed'),
    ]);
    expect(lines(outputs)).toEqual([COMPACTED_LINE, `${COMPACTION_FAILED_LINE}: too large`]);
  });

  it('marks only the compactions the prompt covered, not a later one in the turn', () => {
    const waiting = [
      compaction('c1', 'cancelled'),
      compaction('c1', 'completed'),
      compaction('c2', 'completed'),
    ];
    const { outputs } = mapAll([...waiting, compaction('c3', 'completed')]);
    const marked = markToldCompactions(outputs, completedCompactions(waiting));
    expect(marked.filter((output) => output.kind === 'compacted')).toEqual([
      { kind: 'compacted', compactionId: 'c2', told: true },
      { kind: 'compacted', compactionId: 'c3' },
    ]);
  });

  it('gives each compaction in a turn its own line', () => {
    const { outputs } = mapAll([compaction('c1', 'completed'), compaction('c2', 'completed')]);
    expect(lines(outputs)).toEqual([COMPACTED_LINE, COMPACTED_LINE]);
  });

  it('shows a failure without a reason, and nothing for a cancelled or unknown status', () => {
    const { outputs } = mapAll([
      compaction('c1', 'failed'),
      compaction('c2', 'cancelled'),
      compaction('c3', 'paused'),
    ]);
    expect(lines(outputs)).toEqual([COMPACTION_FAILED_LINE]);
  });

  it('keeps a Compacting step open from in progress until the compaction ends', () => {
    const { outputs } = mapAll([
      { sessionUpdate: 'agent_thought_chunk', content: { type: 'text', text: 'hmm' } },
      compaction('c1', 'in_progress'),
      compaction('c1', 'in_progress'),
      compaction('c1', 'cancelled'),
      compaction('c1', 'in_progress'),
    ]);
    expect(outputs.filter((output) => output.kind.startsWith('step_'))).toEqual([
      { kind: 'step_started', name: 'Thinking' },
      { kind: 'step_finished', name: 'Thinking' },
      { kind: 'step_started', name: COMPACTING_STEP },
      { kind: 'step_finished', name: COMPACTING_STEP },
    ]);
  });

  it('counts only a completed compaction as work', () => {
    for (const updates of [
      [compaction('c1', 'in_progress')],
      [compaction('c1', 'cancelled')],
      [compaction('c1', 'paused')],
      [compaction('c1', 'failed', 'too large')],
    ]) {
      expect(mapAll(updates).mapper.didWork()).toBe(false);
    }
    expect(
      mapAll([compaction('c1', 'completed'), compaction('c1', 'completed')]).mapper.didWork(),
    ).toBe(true);
  });
});
