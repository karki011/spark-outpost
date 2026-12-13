import { describe, expect, it } from 'vitest';
import { runStepAgent } from './agent-choice.ts';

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
});
