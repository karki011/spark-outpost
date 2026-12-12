import { describe, expect, it } from 'vitest';
import { workflowSchema, type Workflow } from './crew-workflow.ts';
import { expandWorkflow, expandedWorkflowSchema } from './crew-workflow-nesting.ts';
import { agentModes, workflowAgentProblems, workflowAgentSchema } from './workflow-agent.ts';

const SPARK = '0f0e0d0c-1a2b-4c3d-8e9f-001122334455';
const AIDER = '3c1e7f4d-3a9c-4d21-8e55-7c2f9b6a0e22';

function flow(raw: Record<string, unknown>): Workflow {
  return workflowSchema.parse(raw);
}

const models = {
  models: (provider: string) => (provider === 'codex' ? [{ id: 'gpt-5.5', label: 'gpt-5.5' }] : []),
};

describe('workflowAgentSchema', () => {
  it('needs at least one field and never a tier with a model', () => {
    expect(workflowAgentSchema.safeParse({}).success).toBe(false);
    expect(workflowAgentSchema.safeParse({ tier: 'light', model: 'x' }).success).toBe(false);
    expect(workflowAgentSchema.safeParse({ effort: 'high' }).success).toBe(true);
  });

  it('names a custom agent by provider acp and its id', () => {
    expect(workflowAgentSchema.safeParse({ provider: 'acp' }).success).toBe(false);
    expect(workflowAgentSchema.safeParse({ acpAgentId: AIDER }).success).toBe(false);
    expect(workflowAgentSchema.safeParse({ provider: 'acp', acpAgentId: AIDER }).success).toBe(
      true,
    );
  });

  it('keeps a file without agents valid', () => {
    const old = { id: 'old', name: 'Old', steps: [{ id: 'aa', sparkId: SPARK }] };
    expect(workflowSchema.parse(old)).not.toHaveProperty('agent');
  });
});

describe('agent layers on expanded steps', () => {
  const inner = flow({
    id: 'notes',
    name: 'Notes',
    agent: { model: 'sonnet' },
    steps: [
      { id: 'collect', sparkId: SPARK, agent: { model: 'haiku' } },
      { id: 'write', sparkId: SPARK, dependsOn: ['collect'] },
    ],
  });
  const outer = flow({
    id: 'review',
    name: 'Review',
    agent: { provider: 'claude', effort: 'medium' },
    steps: [
      { id: 'map', sparkId: SPARK },
      { id: 'warden', sparkId: SPARK, agent: { provider: 'codex' } },
      { id: 'release', workflowId: 'notes', agent: { model: 'opus', effort: 'high' } },
    ],
  });
  const steps = expandWorkflow(outer, (id) => (id === 'notes' ? inner : null)).steps;
  const byId = new Map(steps.map((step) => [step.id, step.agents ?? []]));

  it('puts the step override above the workflow default', () => {
    expect(byId.get('map')).toEqual([{ from: 'workflow', agent: outer.agent }]);
    expect(byId.get('warden')?.map((layer) => layer.from)).toEqual(['step', 'workflow']);
  });

  it('lets the outer step win over the inner workflow, then the outer default', () => {
    expect(byId.get('release.collect')).toEqual([
      { from: 'step', agent: { model: 'opus', effort: 'high' } },
      { from: 'step', agent: { model: 'haiku' } },
      { from: 'workflow', agent: { model: 'sonnet' } },
      { from: 'workflow', agent: outer.agent },
    ]);
    expect(byId.get('release.write')?.[0]?.agent).toEqual({ model: 'opus', effort: 'high' });
  });

  it('round-trips through the stored run and reads old runs with none', () => {
    const stored = expandedWorkflowSchema.parse(JSON.parse(JSON.stringify({ ...outer, steps })));
    expect(stored.steps.find((step) => step.id === 'warden')?.agents).toHaveLength(2);
    const old = expandedWorkflowSchema.parse({
      id: 'old',
      name: 'Old',
      steps: [{ id: 'aa', sparkId: SPARK }],
    });
    expect(old.steps[0]?.agents).toBeUndefined();
  });
});

describe('workflowAgentProblems', () => {
  it('refuses a mode or model the named agent does not offer', () => {
    const problems = workflowAgentProblems(
      {
        agent: { provider: 'codex' },
        steps: [
          { id: 'aa', agent: { model: 'opus' } },
          { id: 'bb', agent: { provider: 'claude', agentMode: 'agent' } },
          { id: 'cc', agent: { model: 'gpt-5.5', agentMode: 'workspace-write' } },
        ],
      },
      models,
    );
    expect(problems.map((problem) => problem.stepId)).toEqual(['aa', 'bb']);
  });

  it('leaves an agent it can’t check to run time', () => {
    const problems = workflowAgentProblems(
      { steps: [{ id: 'aa', agent: { model: 'anything', agentMode: 'whatever' } }] },
      models,
    );
    expect(problems).toEqual([]);
  });

  it('lists each mode with the agent it belongs to', () => {
    expect(
      agentModes({
        agent: { provider: 'codex', agentMode: 'agent' },
        steps: [{ agent: { agentMode: 'agent-full-access' } }, {}],
      }),
    ).toEqual([
      { provider: 'codex', mode: 'agent' },
      { provider: 'codex', mode: 'agent-full-access' },
    ]);
  });
});
