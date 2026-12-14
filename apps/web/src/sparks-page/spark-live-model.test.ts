import { describe, expect, it } from 'vitest';
import type { SparkRequestedBy } from '@spark-outpost/contracts';
import {
  agentLine,
  moreWorkLine,
  needsYouLine,
  requestedByLine,
  shownWork,
  stateLine,
  statusLine,
  workLine,
} from './spark-live-model.ts';
import { sparkView, work } from './spark-test-support.ts';

const NOW = Date.parse('2026-12-13T12:00:00Z');
const many = (count: number) => Array.from({ length: count }, (_, index) => work(index));

describe('the state word with other running work beside it', () => {
  it('is the bare word with nothing else running', () => {
    expect(stateLine({ state: 'idle', running: 0 })).toBe('Idle');
    expect(stateLine({ state: 'working', running: 1 })).toBe('Working');
    expect(stateLine({ state: 'needs_you', running: 0 })).toBe('Needs you');
  });

  it('counts every running piece beside the primary state', () => {
    expect(stateLine({ state: 'needs_you', running: 2 })).toBe('Needs you · 2 running');
    expect(stateLine({ state: 'working', running: 2 })).toBe('Working · 2 running');
    expect(stateLine({ state: 'failed', running: 1 })).toBe('Failed · 1 running');
    expect(stateLine({ state: 'working', running: 25 })).toBe('Working · 25 running');
  });
});

describe('the status line', () => {
  it('speaks in the first person for what the Spark is doing', () => {
    const one = sparkView('Pip', { state: 'working', running: 1, workingIn: [work(1)] });
    const two = sparkView('Pip', { state: 'working', running: 2, workingIn: many(2) });
    expect(statusLine(one, NOW)).toBe('I’m working in Chat 1.');
    expect(statusLine(two, NOW)).toBe('I’m working in 2 places.');
    expect(statusLine(sparkView('Pip', { state: 'needs_you', needsYou: 1 }), NOW)).toBe(
      'I’m waiting for you.',
    );
    expect(statusLine(sparkView('Pip', { state: 'needs_you', needsYou: 3 }), NOW)).toBe(
      'I’m waiting for you in 3 places.',
    );
    expect(statusLine(sparkView('Pip', { state: 'failed' }), NOW)).toBe('My last run failed.');
    expect(statusLine(sparkView('Pip', { state: 'done' }), NOW)).toBe(
      'I finished. The result is waiting to be read.',
    );
  });

  it('states plain facts when nothing is running', () => {
    expect(statusLine(sparkView('Pip'), NOW)).toBe('Nothing running.');
    const used = sparkView('Pip', {
      lastActivity: {
        conversationId: work(1).conversationId,
        title: 'Fix the crash',
        at: '2026-12-13T10:00:00Z',
      },
    });
    expect(statusLine(used, NOW)).toBe('Nothing running. Last chat: Fix the crash, 2 h ago.');
  });
});

describe('where a Spark is working', () => {
  it('names the kind, its workflow and the camp', () => {
    expect(workLine(work(1))).toBe('Chat · spark-outpost');
    expect(workLine(work(1, { kind: 'job', projectName: null }))).toBe('@ job · No camp');
    expect(workLine(work(1, { kind: 'step', workflowName: 'Risk review' }))).toBe(
      'Workflow step in Risk review · spark-outpost',
    );
    expect(workLine(work(1, { kind: 'check', workflowName: 'Morning check' }))).toBe(
      'Scheduled check: Morning check · spark-outpost',
    );
  });

  it('lists at most 20 and says how many more are running', () => {
    const busy = { running: 25, workingIn: many(20) };
    expect(shownWork(busy)).toHaveLength(20);
    expect(moreWorkLine(busy)).toBe('and 5 more');
    expect(moreWorkLine({ running: 2, workingIn: many(2) })).toBeNull();
  });

  it('counts waiting items in words', () => {
    expect(needsYouLine(1)).toBe('1 item is waiting for you');
    expect(needsYouLine(2)).toBe('2 items are waiting for you');
  });
});

describe('who asked, and the agent and model that ran', () => {
  it('names each requester in words', () => {
    const words: Record<SparkRequestedBy, string> = {
      user: 'Asked by you',
      agent: 'Asked by a chat’s agent',
      assistant: 'Asked by Ask Spark',
      workflow: 'Asked by a workflow',
      trigger: 'Asked by a trigger',
      schedule: 'Asked by a schedule',
    };
    for (const [requestedBy, line] of Object.entries(words)) {
      expect(requestedByLine(requestedBy as SparkRequestedBy)).toBe(line);
    }
  });

  it('names the agent with its model, or the agent’s default model', () => {
    const namer = (_provider: string, model: string | null) => model ?? 'Default model';
    expect(agentLine({ provider: 'codex', model: 'GPT-5' }, namer)).toBe('Codex · GPT-5');
    expect(agentLine({ provider: 'claude', model: null }, namer)).toBe('Claude · Default model');
    expect(agentLine({ provider: null, model: null }, namer)).toBe('Default agent');
  });
});
