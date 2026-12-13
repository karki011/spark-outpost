import { describe, expect, it } from 'vitest';
import { keepLabels, modeSourceApart, runStepAgent, stepAgent } from './agent-choice.ts';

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

describe('what a step’s agent fields keep', () => {
  const planner = { provider: 'claude', model: 'sonnet', effort: null, agentMode: 'plan' };
  const workflow = { provider: 'claude' as const, model: 'haiku', effort: 'low' };
  const names = { model: (id: string) => `Model ${id}`, mode: (id: string) => `Mode ${id}` };

  it('resolves a step with every layer, its tier included, as the summary does', () => {
    const codex = stepAgent(planner, workflow, { provider: 'codex', tier: 'light', effort: 'low' });
    expect(codex).toMatchObject({ provider: 'codex', model: null, tier: 'light', effort: 'low' });
    expect(stepAgent(planner, workflow, undefined)).toMatchObject({
      model: 'haiku',
      effort: 'low',
      agentMode: 'plan',
    });
  });

  it('names what a blank field takes and where it comes from', () => {
    expect(keepLabels(planner, workflow, { model: 'haiku' }, 'Claude', names)).toEqual({
      model: 'Model haiku (from workflow)',
      effort: 'Low (from workflow)',
      mode: 'Mode plan (Spark’s own)',
    });
    expect(keepLabels(undefined, undefined, undefined, 'Claude', names)).toEqual({
      model: 'Claude default',
      effort: 'Claude default',
      mode: 'The run’s mode',
    });
  });

  it('keeps the tier the step names in its file while its model stays blank', () => {
    const labels = keepLabels(
      planner,
      workflow,
      { provider: 'codex', tier: 'light' },
      'Codex',
      names,
    );
    expect(labels.model).toBe('Light (set in the file)');
    expect(labels.effort).toBe('Codex default');
  });
});
