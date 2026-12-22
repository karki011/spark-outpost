// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import type { CrewAgent } from '../../crew/crew-model.ts';
import { RailCrew } from './RailCrew.tsx';

const CHAT = '7a1f0c1e-6f0e-4d57-9a3e-0d8a53a7b301';

function agent(overrides: Partial<CrewAgent> = {}): CrewAgent {
  return {
    id: '11111111-1111-4111-8111-111111111111',
    role: 'agent',
    name: 'Claude',
    provider: 'claude',
    model: null,
    effort: null,
    state: 'queued',
    line: '',
    tokens: null,
    costUsd: null,
    costSource: null,
    durationMs: null,
    ...overrides,
  };
}

afterEach(cleanup);

describe('the height of an agent’s row', () => {
  const lines = (overrides: Partial<CrewAgent>) => {
    const { container } = render(
      <RailCrew conversationId={CHAT} agents={[agent(overrides)]} mode="auto" />,
    );
    const shown = [...container.querySelectorAll('.crail-agent-line')].map((l) => l.textContent);
    cleanup();
    return shown;
  };

  it('keeps the same lines from the prompt to the end of the turn', () => {
    const states = [
      {},
      { state: 'working' },
      { state: 'thinking', costUsd: 0 },
      { state: 'done', tokens: 1200, costUsd: 0.04, durationMs: 2000 },
      { state: 'done' },
    ] as const;
    expect(states.map((state) => lines(state).length)).toEqual([2, 2, 2, 2, 2]);
    expect(lines({ state: 'working' })[1]).toBe('No usage yet');
    for (const state of ['done', 'failed', 'stopped', 'inactive'] as const) {
      expect(lines({ state })[1]).toBe('no usage reported');
    }
  });
});

describe('the agent panel’s status word', () => {
  it('says Waiting, not Queued, while the run waits for a usage limit', () => {
    const waiting = agent({ usageWait: 'Waiting for usage limit · resumes at 14:05' });
    render(<RailCrew conversationId={CHAT} agents={[waiting]} mode="auto" />);

    expect(screen.getByText('Waiting')).toBeTruthy();
    expect(screen.queryByText('Queued')).toBeNull();
    expect(screen.getByText('Waiting for usage limit · resumes at 14:05')).toBeTruthy();
  });

  it('still says Queued for a run that waits only for its turn', () => {
    render(<RailCrew conversationId={CHAT} agents={[agent()]} mode="auto" />);

    expect(screen.getByText('Queued')).toBeTruthy();
  });
});
