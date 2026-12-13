// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { WorkflowRunStep } from '@spark-outpost/contracts';
import { customAgentsKey } from '../api/custom-agents.ts';
import { setupKey } from '../api/setup.ts';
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

function panel(step: WorkflowRunStep) {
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
        member={undefined}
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

    expect(fact('Set by')).toBe("The chat's agent, for this run");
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
