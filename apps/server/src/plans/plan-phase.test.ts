import { describe, expect, it } from 'vitest';
import { planPhase, type PlanPhaseFacts } from './plan-phase.ts';

const claudePlanning: PlanPhaseFacts = {
  ordinaryChat: true,
  hasProject: true,
  status: 'running',
  provider: 'claude',
  runMode: 'do',
  agentMode: 'plan',
  request: 'Add CSV export',
  pendingPlan: false,
};

const codexPlanning: PlanPhaseFacts = {
  ...claudePlanning,
  provider: 'codex',
  runMode: 'ask',
  agentMode: 'read-only',
  request: '/plan Add CSV export',
};

describe('planPhase', () => {
  it('is planning while a Claude session is in Plan mode during a running turn', () => {
    expect(planPhase(claudePlanning)).toBe('planning');
    expect(planPhase({ ...claudePlanning, status: 'awaiting_approval' })).toBe('planning');
  });

  it('is ready while the plan waits on its approval card', () => {
    expect(planPhase({ ...claudePlanning, pendingPlan: true })).toBe('ready');
    expect(planPhase({ ...claudePlanning, status: 'awaiting_approval', pendingPlan: true })).toBe(
      'ready',
    );
  });

  it('ends when the session leaves Plan mode or the turn ends', () => {
    expect(planPhase({ ...claudePlanning, agentMode: 'acceptEdits' })).toBeNull();
    for (const status of ['succeeded', 'failed', 'cancelled', 'outcome_unknown'] as const) {
      expect(planPhase({ ...claudePlanning, status })).toBeNull();
      expect(planPhase({ ...claudePlanning, status, pendingPlan: true })).toBeNull();
    }
    expect(planPhase({ ...claudePlanning, status: null })).toBeNull();
    expect(planPhase({ ...claudePlanning, status: 'queued' })).toBeNull();
  });

  it('does not call a read-only Claude turn planning', () => {
    expect(planPhase({ ...claudePlanning, runMode: 'ask' })).toBeNull();
  });

  it('is planning for a Codex turn the user started with /plan', () => {
    expect(planPhase(codexPlanning)).toBe('planning');
    expect(planPhase({ ...codexPlanning, request: 'Add CSV export' })).toBeNull();
    expect(planPhase({ ...codexPlanning, runMode: 'do' })).toBeNull();
  });

  it('never shows for a Terminal session, Ask Spark, a crew chat or a chat with no project', () => {
    expect(planPhase({ ...claudePlanning, ordinaryChat: false })).toBeNull();
    expect(planPhase({ ...claudePlanning, ordinaryChat: false, pendingPlan: true })).toBeNull();
    expect(planPhase({ ...claudePlanning, hasProject: false })).toBeNull();
    expect(planPhase({ ...codexPlanning, hasProject: false })).toBeNull();
  });
});
