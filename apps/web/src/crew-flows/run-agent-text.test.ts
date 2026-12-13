import { describe, expect, it } from 'vitest';
import type { CrewMember } from '@spark-outpost/contracts';
import { memberAgentLine } from './run-agent-text.ts';

const member = (from?: 'step' | 'workflow') =>
  ({
    provider: 'claude',
    model: 'haiku',
    modelLabel: 'Haiku 5.5',
    effort: 'low',
    spark: from ? { id: 's', role: 'Reader', only: false, agentFrom: from } : undefined,
  }) as CrewMember;

describe('a run step’s agent line', () => {
  it('names the agent, where it came from and the mode, each once', () => {
    const line = memberAgentLine(member('step'), undefined, 'Plan mode (Spark’s own)');
    expect(line).toBe('Claude · Haiku 5.5 · Low (step override) · Plan mode (Spark’s own)');
  });

  it('says the mode comes from the chat when the step sets none', () => {
    expect(memberAgentLine(member('workflow'))).toBe(
      'Claude · Haiku 5.5 · Low (workflow default) · Mode from the chat',
    );
    expect(memberAgentLine(member())).toBe('Claude · Haiku 5.5 · Low · Mode from the chat');
  });
});
