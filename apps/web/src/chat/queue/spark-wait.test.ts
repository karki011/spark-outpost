import { describe, expect, it } from 'vitest';
import type { ConversationDetail, CrewMember } from '@spark-outpost/contracts';
import { runSparks, sentenceStart, sparkReader, sparksText } from './spark-wait.ts';

const TOP = 'top';

const member = (runId: string, name: string, role: string, status: CrewMember['status']) =>
  ({ runId, name, role, status, provider: 'claude', toolCalls: 1 }) as unknown as CrewMember;

const detail = (crew: CrewMember[]) =>
  ({ orchestrations: { [TOP]: { runId: TOP, crew } } }) as unknown as ConversationDetail;

describe('the Sparks a turn waits on', () => {
  it('lists only Sparks that are still working', () => {
    const crew = [
      member(TOP, 'Claude', 'chat-agent', 'running'),
      member('s1', 'Pip', 'spark', 'succeeded'),
      member('s2', 'Slowpoke', 'spark', 'running'),
    ];
    expect(runSparks(detail(crew), TOP)).toEqual(['Slowpoke']);
    expect(runSparks(detail([]), TOP)).toEqual([]);
    expect(runSparks(detail(crew), 'other')).toEqual([]);
  });

  it('names one or two Sparks and counts more, like the working line', () => {
    expect(sparksText(['Slowpoke'])).toBe('Slowpoke');
    expect(sparksText(['Slowpoke', 'Ada'])).toBe('Slowpoke and Ada');
    expect(sparksText(['Slowpoke', 'Ada', 'Pip'])).toBe('3 Sparks');
  });

  it('names the reader only when one Spark runs', () => {
    expect(sparkReader(['Slowpoke'])).toBe('Slowpoke');
    expect(sparkReader(['Slowpoke', 'Ada'])).toBe('a running Spark');
    expect(sentenceStart(sparkReader(['Slowpoke', 'Ada']))).toBe('A running Spark');
  });
});
