// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CrewMember, WorkflowRunStep } from '@spark-outpost/contracts';
import { customAgentsKey } from '../api/custom-agents.ts';
import { setupKey } from '../api/setup.ts';
import { RunStepList } from './RunStepList.tsx';
import { RunStepPanel } from './RunStepPanel.tsx';

afterEach(cleanup);

const AIDER = '7b1d2c3e-4f50-4a61-8b72-9c83d4e5f607';
const NOT_SET_UP = 'Codex isn’t set up on this Mac. Spark doesn’t swap in another agent.';

const failed: WorkflowRunStep = {
  stepId: 'pip',
  sparkId: '3f0c5a52-6f5e-4c0e-9a39-0e5a4a3d7c01',
  dependsOn: [],
  state: 'failed',
  runId: null,
  note: NOT_SET_UP,
  failedAgent: { provider: 'codex', from: 'step' },
  startedAt: null,
  finishedAt: '2026-12-12T19:12:00.000Z',
};

function panel(step: WorkflowRunStep, member?: CrewMember) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity } },
  });
  client.setQueryData(setupKey, { providers: [] });
  client.setQueryData(customAgentsKey, [{ id: AIDER, name: 'Aider' }]);
  render(
    <QueryClientProvider client={client}>
      <RunStepPanel
        step={step}
        label="Pip"
        spark={undefined}
        member={member}
        approvalId={null}
        passedTo={[]}
        now={Date.parse('2026-12-12T19:13:00.000Z')}
        inChat={false}
        onSelect={vi.fn()}
        onOpenTurn={vi.fn()}
        onOpenCard={vi.fn()}
      />
    </QueryClientProvider>,
  );
}

function fact(term: string): string {
  const dt = screen.getAllByRole('term').find((node) => node.textContent === term);
  return dt?.nextElementSibling?.textContent ?? '';
}

describe('a step that failed before its agent started', () => {
  it('names the agent it would have used and who set it, with the reason', () => {
    panel(failed);

    expect(fact('Agent')).toBe('Codex');
    expect(fact('Set by')).toBe('Step override');
    expect(screen.getByRole('status').textContent).toContain(NOT_SET_UP);
  });

  it('names a workflow default and the model it asked for', () => {
    panel({
      ...failed,
      note: 'Codex doesn’t offer the model gpt-9. Spark doesn’t swap in another agent.',
      failedAgent: { provider: 'codex', model: 'gpt-9', effort: 'high', from: 'workflow' },
    });

    expect(fact('Agent')).toBe('Codex · gpt-9 · High');
    expect(fact('Set by')).toBe('Workflow default');
  });

  it('says the chat’s agent chose it for this run', () => {
    panel({ ...failed, failedAgent: { provider: 'codex', from: 'assigned' } });

    expect(fact('Set by')).toBe('Set by the chat’s agent');
  });

  it('names the custom agent a step was set to, not the generic provider', () => {
    panel({ ...failed, failedAgent: { provider: 'acp', acpAgentId: AIDER, from: 'step' } });

    expect(fact('Agent')).toBe('Aider (custom)');
  });

  it('still says Not started for a step that never ran', () => {
    panel({ ...failed, state: 'skipped', note: null, failedAgent: null });

    expect(fact('Agent')).toBe('Not started');
    expect(fact('Set by')).toBe('Not started');
  });
});

describe('the agent a step ran on', () => {
  it('keeps the output when a completed step has no visible chat', () => {
    panel({
      ...failed,
      state: 'succeeded',
      note: 'Ready for review.',
      failedAgent: null,
      startedAt: '2026-12-12T19:11:00.000Z',
    });
    expect(fact('Agent')).toBe('Unavailable');
    expect(fact('Time')).toBe('1m');
    expect(screen.getByText('Ready for review.')).toBeTruthy();
  });
  it('names the model by its display name and shows the effort', () => {
    const member = {
      runId: '11111111-1111-4111-8111-111111111111',
      provider: 'claude',
      model: 'sonnet',
      modelLabel: null,
      effort: 'high',
      mode: 'ask',
    } as CrewMember;
    panel(
      { ...failed, state: 'succeeded', note: 'Done.', failedAgent: null, runId: member.runId },
      member,
    );

    expect(fact('Agent')).toMatch(/^Claude · Sonnet · High/);
  });

  it('names the tier first, then who set it, the agent mode and the access apart', () => {
    const member = {
      runId: '11111111-1111-4111-8111-111111111111',
      provider: 'codex',
      model: 'gpt-6-luna',
      modelLabel: '6 Luna',
      effort: 'low',
      mode: 'chat',
      spark: {
        id: '3f0c5a52-6f5e-4c0e-9a39-0e5a4a3d7c01',
        role: 'Checker',
        only: true,
        agentMode: 'auto',
        agentFrom: 'step',
        modeFrom: 'default',
        tier: 'light',
      },
    } as CrewMember;
    panel(
      { ...failed, state: 'succeeded', note: 'Done.', failedAgent: null, runId: member.runId },
      member,
    );

    expect(fact('Agent')).toBe('Codex · Light (6 Luna) · Low');
    expect(fact('Set by')).toBe('Step override');
    expect(fact('Mode')).toBe('auto mode (your default)');
    expect(fact('Access')).toBe('No tools');
  });

  it('lists a failed step’s agent under All steps', () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    client.setQueryData(setupKey, { providers: [] });
    client.setQueryData(customAgentsKey, []);
    render(
      <QueryClientProvider client={client}>
        <RunStepList
          members={[]}
          steps={[
            { ...failed, failedAgent: { provider: 'codex', model: 'gpt-9', from: 'workflow' } },
          ]}
          labels={new Map([['pip', 'Pip']])}
          sparkById={new Map()}
          asking={new Set()}
          selected={null}
          now={0}
          onSelect={vi.fn()}
        />
      </QueryClientProvider>,
    );

    expect(screen.getByRole('list', { name: 'All steps' }).textContent).toContain('Codex · gpt-9');
  });
});
