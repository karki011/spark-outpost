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
