import { describe, expect, it } from 'vitest';
import { startsInPlanMode } from '../../plans/chat-plan-turn.ts';
import type { RunInput } from '../../workflow/run-input.ts';
import { agentDefinitions } from './agents.ts';
import { AGENT_CURRENT_MODE } from './custom-agent-definition.ts';
import { modeAllowed } from './session-modes.ts';

const input = (provider: string, userRequest: string): RunInput =>
  ({
    prompt: userRequest,
    userRequest,
    provider,
    mode: 'do',
    agentMode: provider === 'acp' ? AGENT_CURRENT_MODE : 'auto',
    parentRunId: null,
    role: null,
    projectRoots: ['/repo'],
    settings: { method: 'cli', model: null, modelLabel: null, effort: null, mode: null },
  }) as RunInput;

describe('a custom agent never runs an Ask or Plan turn', () => {
  const { acp, claude, codex } = agentDefinitions;

  it('allows no mode switch in a turn that changes nothing', () => {
    const allowed = modeAllowed(acp, true, false);
    for (const mode of [AGENT_CURRENT_MODE, 'plan', 'read-only', 'ask', 'agent']) {
      expect(allowed(mode)).toBe(false);
    }
    expect(modeAllowed(acp, true, true)('agent')).toBe(true);
  });

  it('keeps the read-only switches for gated agents', () => {
    expect(modeAllowed(claude, true, false)('plan')).toBe(true);
    expect(modeAllowed(codex, true, false)('read-only')).toBe(true);
    expect(modeAllowed(claude, true, false)('bypassPermissions')).toBe(false);
  });

  it('does not start a plan turn for /plan in a custom agent’s chat', () => {
    expect(startsInPlanMode(input('acp', '/plan Add CSV export'))).toBe(false);
    expect(startsInPlanMode(input('claude', '/plan Add CSV export'))).toBe(true);
  });
});
