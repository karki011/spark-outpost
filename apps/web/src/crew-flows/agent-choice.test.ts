import { describe, expect, it } from 'vitest';
import { modeSourceApart, runStepAgent } from './agent-choice.ts';

const claudeSpark = {
  provider: 'claude',
  model: 'opus',
  effort: null,
  agentMode: 'bypassPermissions',
};

describe('runStepAgent', () => {
  it('maps the Spark’s mode to the agent a layer switches to, as a run does', () => {
    const resolved = runStepAgent(claudeSpark, [{ from: 'step', agent: { provider: 'codex' } }]);
    expect(resolved).toMatchObject({ provider: 'codex', agentMode: 'agent-full-access' });
  });

  it('maps an explicit mode the agent doesn’t offer to one it does', () => {
    const resolved = runStepAgent(claudeSpark, [
      { from: 'step', agent: { agentMode: 'acceptEdits' } },
      { from: 'workflow', agent: { provider: 'codex' } },
    ]);
    expect(resolved).toMatchObject({
      provider: 'codex',
      agentMode: 'workspace-write',
      modeSource: 'step',
    });
  });

  it('keeps a mode the agent offers as it is', () => {
    const resolved = runStepAgent(claudeSpark, [{ from: 'step', agent: { agentMode: 'plan' } }]);
    expect(resolved).toMatchObject({ provider: 'claude', agentMode: 'plan', modeSource: 'step' });
  });

  it('keeps the tier a layer picks until a later layer names a model', () => {
    const heavy = runStepAgent(claudeSpark, [{ from: 'workflow', agent: { tier: 'heavy' } }]);
    expect(heavy).toMatchObject({ model: null, tier: 'heavy', source: 'workflow' });
    const named = runStepAgent(claudeSpark, [
      { from: 'step', agent: { model: 'sonnet' } },
      { from: 'workflow', agent: { tier: 'heavy' } },
    ]);
    expect(named).toMatchObject({ model: 'sonnet', tier: null });
  });

  it('names the mode’s source apart when it differs from the agent’s', () => {
    const mixed = runStepAgent(claudeSpark, [
      { from: 'step', agent: { agentMode: 'plan' } },
      { from: 'workflow', agent: { model: 'sonnet' } },
    ]);
    expect(modeSourceApart(mixed)).toBe('step');
    expect(modeSourceApart(runStepAgent(claudeSpark))).toBeNull();
  });
});
