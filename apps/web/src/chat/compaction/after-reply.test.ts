import { expect, it } from 'vitest';
import type { Compaction, Run } from '@spark-outpost/contracts';
import { latestContext } from '../../usage/format.ts';
import { splitByReply } from './compaction-text.ts';

const at = (minute: number) => new Date(Date.UTC(2026, 0, 1, 10, minute)).toISOString();
const compaction = (minute: number) => ({ id: `c${minute}`, createdAt: at(minute) }) as Compaction;
const run = {
  id: 'r',
  provider: 'claude',
  parentRunId: null,
  finishedAt: at(5),
  usage: { contextUsed: 300, contextSize: 1000 },
} as unknown as Run;

it('places a summary made after the reply below it, and one made before the reply above', () => {
  const early = compaction(1);
  const late = compaction(55);
  expect(splitByReply([early, late], at(5))).toEqual([[early], [late]]);
  expect(splitByReply([early], null)).toEqual([[early], []]);
});

it('drops the old context size once the chat was summarized after its last reply', () => {
  expect(latestContext([run], 'claude', [compaction(1)])).toEqual({ used: 300, size: 1000 });
  expect(latestContext([run], 'claude', [compaction(55)])).toBeNull();
});
