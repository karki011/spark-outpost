import { describe, expect, it } from 'vitest';
import type { AgentLayer, SparkAssignment } from '@spark-outpost/contracts';
import type { SparkRunSettings } from '../orchestration/spark-settings.ts';
import type { AssignFacts } from './assigned-settings.ts';
import { customAgentStep, notSetUp, resolveStepAgent, type StepAgentDeps } from './step-agent.ts';

const SPARK = '8f8a3c2e-6a52-4c39-9a36-2a8c6f0d1b11';
const AIDER = '3c1e7f4d-3a9c-4d21-8e55-7c2f9b6a0e22';

const own: SparkRunSettings = {
  provider: 'claude',
  model: 'opus',
  effort: 'high',
  agentMode: 'default',
  agentFrom: 'spark',
  modeFrom: 'spark',
};

const FACTS: Record<string, AssignFacts> = {
  claude: {
    tiers: [{ tier: 'light', label: 'Haiku 4.5', name: 'haiku', id: 'haiku', chosen: false }],
    models: [
      { id: 'haiku', label: 'Haiku 4.5', description: null, efforts: ['low', 'medium'] },
      { id: 'sonnet', label: 'Sonnet 5', description: null },
      { id: 'opus', label: 'Opus 5.5', description: null },
    ],
    efforts: ['low', 'medium', 'high'],
  },
  codex: {
    tiers: [],
    models: [{ id: 'gpt-5.5', label: 'gpt-5.5', description: null }],
    efforts: ['low', 'medium', 'high'],
  },
};

function deps(setUp: string[] = ['claude', 'codex'], appliesMode = true): StepAgentDeps {
  return {
    facts: async (provider) => FACTS[provider] ?? { tiers: [], models: [], efforts: [] },
    setUp: (provider) => setUp.includes(provider),
    customAgentName: async (id) => (id === AIDER ? 'Aider' : null),
    appliesMode,
  };
}

const step = (agent: AgentLayer['agent']): AgentLayer => ({ from: 'step', agent });
const flow = (agent: AgentLayer['agent']): AgentLayer => ({ from: 'workflow', agent });

function assign(fields: Partial<SparkAssignment>): SparkAssignment {
  return { sparkId: SPARK, name: 'Warden', ...fields };
}

describe('resolveStepAgent precedence', () => {
  it('keeps the Spark’s own settings with no overrides', async () => {
    expect(await resolveStepAgent(own, [], null, deps())).toEqual({
      settings: own,
      assigned: null,
      failed: null,
    });
  });

  it('lets the workflow default beat the Spark’s own settings', async () => {
    const result = await resolveStepAgent(own, [flow({ model: 'sonnet' })], null, deps());
    expect(result.settings).toMatchObject({ model: 'sonnet', agentFrom: 'workflow' });
  });

  it('lets the step beat the workflow default, field by field', async () => {
    const layers = [step({ effort: 'low' }), flow({ model: 'sonnet', effort: 'medium' })];
    const result = await resolveStepAgent(own, layers, null, deps());
    expect(result.settings).toMatchObject({ model: 'sonnet', effort: 'low', agentFrom: 'step' });
  });

  it('records the tier a step picks, and drops it when a later layer names a model', async () => {
    const tiered = await resolveStepAgent(own, [step({ tier: 'light' })], null, deps());
    expect(tiered.settings).toMatchObject({ model: 'haiku', tier: 'light', agentFrom: 'step' });
    const named = [step({ model: 'sonnet' }), flow({ tier: 'light' })];
    const result = await resolveStepAgent(own, named, null, deps());
    expect(result.settings).toMatchObject({ model: 'sonnet', agentFrom: 'step' });
    expect(result.settings).not.toHaveProperty('tier');
    const assigned = await resolveStepAgent(
      own,
      [step({ tier: 'light' })],
      assign({ model: 'sonnet' }),
      deps(),
    );
    expect(assigned.settings).toMatchObject({ model: 'sonnet' });
    expect(assigned.settings).not.toHaveProperty('tier');
  });

  it('lets the chat agent’s assign beat the step and keeps its source words', async () => {
    const layers = [step({ provider: 'codex', model: 'gpt-5.5' })];
    const result = await resolveStepAgent(
      own,
      layers,
      assign({ provider: 'claude', tier: 'light' }),
      deps(),
    );
    expect(result.settings).toMatchObject({
      provider: 'claude',
      model: 'haiku',
      agentFrom: 'step',
    });
    expect(result.assigned).toBe('light');
  });

  it('keeps today’s lenient assign when its model is unknown', async () => {
    const result = await resolveStepAgent(own, [], assign({ model: 'gpt-9' }), deps());
    expect(result).toMatchObject({ settings: own, assigned: null, failed: null });
  });

  it('takes an assigned effort in any case and drops one the model does not report', async () => {
    const low = await resolveStepAgent(
      own,
      [],
      assign({ model: 'Sonnet 5', effort: 'Low' }),
      deps(),
    );
    expect(low.settings).toMatchObject({ model: 'sonnet', effort: 'low' });
    const kept = await resolveStepAgent(own, [], assign({ tier: 'light' }), deps());
    expect(kept.settings?.effort).toBeNull();
  });
});

describe('changing the agent', () => {
  it('drops the model and effort of the old agent and maps the mode', async () => {
    const bypass = { ...own, agentMode: 'bypassPermissions' };
    const result = await resolveStepAgent(bypass, [step({ provider: 'codex' })], null, deps());
    expect(result.settings).toMatchObject({
      provider: 'codex',
      model: null,
      effort: null,
      agentMode: 'agent-full-access',
      agentFrom: 'step',
      modeFrom: 'spark',
    });
  });

  it('maps a mode named for another agent onto the step’s agent', async () => {
    const layers = [step({ agentMode: 'acceptEdits' }), flow({ provider: 'codex' })];
    const result = await resolveStepAgent(own, layers, null, deps());
    expect(result.settings).toMatchObject({ agentMode: 'workspace-write', modeFrom: 'step' });
  });

  it('ignores a mode override on a review step', async () => {
    const result = await resolveStepAgent(
      own,
      [step({ agentMode: 'bypassPermissions' })],
      null,
      deps(['claude'], false),
    );
    expect(result.settings).toMatchObject({ agentMode: 'default', modeFrom: 'spark' });
  });
});

describe('a step that can’t run as set', () => {
  it('fails when the named agent isn’t set up, with no fallback', async () => {
    const result = await resolveStepAgent(
      own,
      [step({ provider: 'codex' })],
      null,
      deps(['claude']),
    );
    expect(result).toEqual({
      settings: null,
      assigned: null,
      failed: notSetUp('Codex'),
      attempted: { provider: 'codex', from: 'step' },
    });
  });

  it('fails a custom agent step, which can’t keep the read-only gate', async () => {
    const layers = [step({ provider: 'acp', acpAgentId: AIDER })];
    const result = await resolveStepAgent(own, layers, null, deps());
    expect(result.failed).toBe(customAgentStep('Aider'));
    expect(result.failed && result.attempted).toEqual({
      provider: 'acp',
      acpAgentId: AIDER,
      from: 'step',
    });
  });

  it('fails a model the step’s agent doesn’t offer', async () => {
    const layers = [step({ model: 'opus' }), flow({ provider: 'codex' })];
    const result = await resolveStepAgent(own, layers, null, deps());
    expect(result.failed).toMatch(/Codex doesn’t offer the model opus/);
    expect(result.failed && result.attempted).toEqual({
      provider: 'codex',
      model: 'opus',
      from: 'step',
    });
  });

  it('names the workflow default when that is the agent that isn’t set up', async () => {
    const layers = [step({ effort: 'Low' }), flow({ provider: 'codex', model: 'gpt-5.5' })];
    const result = await resolveStepAgent(own, layers, null, deps(['claude']));
    expect(result.failed && result.attempted).toEqual({
      provider: 'codex',
      model: 'gpt-5.5',
      from: 'workflow',
    });
  });
});
