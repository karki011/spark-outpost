import { describe, expect, it } from 'vitest';
import type { ConversationAttention, ConversationSummary } from '@spark-outpost/contracts';
import { attention, attentionLine, rowFaceState, rowState } from './row-state.ts';

function chat(overrides: Partial<ConversationSummary> = {}): ConversationSummary {
  return {
    id: '00000000-0000-4000-8000-000000000001',
    title: 'Chat',
    updatedAt: '2026-09-26T10:00:00.000Z',
    projectIds: [],
    latestRun: null,
    archivedAt: null,
    pinnedAt: null,
    pinnedOrder: null,
    projectOrder: null,
    unread: false,
    needsInput: false,
    attention: null,
    titleSource: 'message',
    category: null,
    ...overrides,
  };
}

const run = (
  status: string,
  extra: { error?: string | null; step?: string | null; needsYou?: string } = {},
) =>
  ({
    id: '00000000-0000-4000-8000-000000000002',
    status,
    error: extra.error ?? null,
    step: extra.step ?? null,
    needsYou: extra.needsYou ?? null,
  }) as ConversationSummary['latestRun'];

describe('rowState', () => {
  it('asks for input before anything else', () => {
    expect(rowState(chat({ needsInput: true, latestRun: run('running') }), false)).toMatchObject({
      tone: 'asking',
      sub: 'Needs your input',
    });
  });

  it('says a run waits for the usage limit and when it resumes', () => {
    const until = new Date();
    until.setHours(23, 59, 0, 0);
    const waiting = { ...run('queued')!, usageWaitUntil: until.toISOString() };
    const state = rowState(chat({ latestRun: waiting }), false);
    expect(state).toMatchObject({ tone: 'running', label: 'Waiting for usage limit' });
    expect(state.sub).toMatch(/^Waiting for usage limit · resumes at \S/);
  });

  it('shows the running step, or a starting hint', () => {
    expect(rowState(chat({ latestRun: run('queued') }), false).sub).toBe('Starting');
    expect(rowState(chat({ latestRun: run('running', { step: 'Reading files' }) }), false)).toEqual(
      { tone: 'running', label: 'Running', sub: 'Reading files' },
    );
  });

  it('marks a finished reply until the chat is open', () => {
    const finished = chat({ unread: true, latestRun: run('succeeded') });
    expect(rowState(finished, false)).toMatchObject({
      tone: 'done',
      sub: 'Finished · open to review',
    });
    expect(rowState(finished, true).tone).toBe('idle');
    expect(rowState(chat({ latestRun: run('succeeded') }), false).tone).toBe('idle');
  });

  it('says what a finished turn still needs instead of calling it ready to review', () => {
    const needsYou = 'Needs you: Stopped after 2 retries.';
    const finished = chat({ unread: true, latestRun: run('succeeded', { needsYou }) });
    expect(rowState(finished, false)).toEqual({
      tone: 'done',
      label: 'Finished, needs you',
      sub: needsYou,
    });
    expect(rowState(finished, true).tone).toBe('idle');
  });

  it('explains why a run stopped', () => {
    expect(
      rowState(chat({ latestRun: run('failed', { error: 'Rate limit reached.' }) }), false),
    ).toMatchObject({ tone: 'error', sub: 'Stopped: rate limit reached' });
    expect(rowState(chat({ latestRun: run('failed') }), false).sub).toBe('Stopped with an error');
    expect(rowState(chat({ latestRun: run('outcome_unknown') }), false).tone).toBe('error');
    expect(rowState(chat({ latestRun: run('cancelled') }), false).tone).toBe('idle');
  });

  it('asks about an interrupted run until the user starts fresh', () => {
    expect(rowState(chat({ latestRun: run('outcome_unknown') }), false)).toEqual({
      tone: 'error',
      label: 'Interrupted',
      sub: 'Interrupted: continue or start fresh',
    });
    const fresh = { ...run('outcome_unknown')!, interruptionChoice: 'fresh' as const };
    expect(rowState(chat({ latestRun: fresh }), false).tone).toBe('idle');
  });
});

const APPROVAL = '00000000-0000-4000-8000-0000000000a1';

function ask(overrides: Partial<ConversationAttention>): ConversationAttention {
  return {
    kind: 'input',
    title: '',
    agentName: null,
    provider: 'claude',
    approvalId: APPROVAL,
    ...overrides,
  };
}

describe('attentionLine', () => {
  it('names the sub-agent that asks', () => {
    expect(
      attentionLine(
        ask({
          kind: 'permission',
          title: 'run pnpm test',
          provider: 'claude',
          subagent: 'Explore',
        }),
      ),
    ).toBe("Claude's sub-agent Explore wants to run pnpm test");
  });

  it('says who wants permission for what', () => {
    expect(
      attentionLine(ask({ kind: 'permission', title: 'run pnpm test', agentName: 'Bolt' })),
    ).toBe('Bolt wants to run pnpm test');
    expect(attentionLine(ask({ kind: 'permission', title: 'edit format.ts' }))).toBe(
      'Claude wants to edit format.ts',
    );
    expect(attentionLine(ask({ kind: 'permission', title: 'edit a.ts', provider: null }))).toBe(
      'The agent wants to edit a.ts',
    );
  });

  it('names the plan, the review, and the question', () => {
    expect(attentionLine(ask({ kind: 'plan', agentName: 'Sketch' }))).toBe(
      'Sketch’s plan is ready for review',
    );
    expect(attentionLine(ask({ kind: 'plan' }))).toBe('The plan is ready for review');
    expect(attentionLine(ask({ kind: 'review', agentName: 'Bolt' }))).toBe(
      'Bolt’s changes are ready to review',
    );
    expect(attentionLine(ask({ kind: 'review' }))).toBe('Changes are ready to review');
    expect(attentionLine(ask({ agentName: 'Jev', title: 'Which heading?' }))).toBe(
      'Jev has a question',
    );
    expect(attentionLine(ask({ title: 'Retry one tier up?' }))).toBe('Retry one tier up?');
    expect(attentionLine(ask({}))).toBe('Needs your input');
    expect(attentionLine(null)).toBe('Needs your input');
  });
});

describe('rowState while waiting', () => {
  it('uses a permission tone for tool approvals and an input tone for the rest', () => {
    const permission = chat({
      needsInput: true,
      attention: ask({ kind: 'permission', title: 'run pnpm test', agentName: 'Bolt' }),
    });
    expect(rowState(permission, false)).toEqual({
      tone: 'permission',
      label: 'Asking permission',
      sub: 'Bolt wants to run pnpm test',
    });
    const plan = chat({ needsInput: true, attention: ask({ kind: 'plan', agentName: 'Sketch' }) });
    expect(rowState(plan, true)).toEqual({
      tone: 'asking',
      label: 'Needs your input',
      sub: 'Sketch’s plan is ready for review',
    });
  });

  it('labels a PR follow-up card as PR feedback', () => {
    const feedback = chat({
      needsInput: true,
      attention: ask({ kind: 'permission', title: 'address PR feedback?', prFeedback: true }),
    });
    expect(rowState(feedback, false)).toEqual({
      tone: 'permission',
      label: 'PR feedback',
      sub: 'Spark is ready to push PR fixes and replies',
    });
  });
});

describe('attention', () => {
  const asking = (id: string, title: string, extra: Partial<ConversationSummary> = {}) =>
    chat({ id, title, needsInput: true, ...extra });

  it('lists the waiting chats other than the open one', () => {
    const first = asking('00000000-0000-4000-8000-00000000000a', 'Deploy');
    const second = asking('00000000-0000-4000-8000-00000000000b', 'Migrate', {
      attention: ask({ kind: 'permission', title: 'run ls' }),
    });
    const third = asking('00000000-0000-4000-8000-00000000000c', 'Docs');
    const all = new Set([first.id, second.id, third.id]);
    expect(attention([first], [], all)).toMatchObject({
      count: 1,
      text: 'Deploy needs your input',
    });
    expect(attention([first], [first.id], all)).toEqual({ count: 1, others: [], text: null });
    expect(attention([first, second], [first.id], all)).toEqual({
      count: 2,
      others: [second],
      text: 'Migrate needs your permission',
    });
    expect(attention([first, second], [first.id, second.id], all)).toEqual({
      count: 2,
      others: [],
      text: null,
    });
    expect(attention([first, second, third], [], all)).toMatchObject({
      count: 3,
      text: '3 chats need you',
    });
    const archived = { ...first, archivedAt: '2026-09-26T00:00:00.000Z' };
    expect(attention([archived], [], all).count).toBe(0);
  });

  it('counts only chats with an unread request, as the island and the Dock do', () => {
    const first = asking('00000000-0000-4000-8000-00000000000a', 'Deploy');
    expect(attention([first], [], new Set()).count).toBe(0);
  });
});

describe('rowState for a chat Spark flagged', () => {
  it('shows the flag as a status that never counts as waiting', () => {
    const flag: ConversationAttention = {
      kind: 'flag',
      title: 'Claude sent data to example.com after reading .env',
      agentName: null,
      provider: null,
      approvalId: null,
    };
    const flagged = chat({ attention: flag, latestRun: run('succeeded') });
    expect(rowState(flagged, false)).toEqual({
      tone: 'done',
      label: 'Flagged by Spark',
      sub: flag.title,
      flag: true,
    });
    expect(attention([flagged], [], new Set()).count).toBe(0);
    expect(rowState({ ...flagged, latestRun: run('running') }, false).tone).toBe('running');
  });
});

describe('rowState for a chat whose shell tab sent an alert', () => {
  it('shows the alert as an update that never counts as waiting', () => {
    const alerted = chat({ shellAlert: 'Build: done', latestRun: run('succeeded') });
    expect(rowState(alerted, false)).toEqual({
      tone: 'done',
      label: 'Shell tab: Build: done',
      sub: 'Build: done',
      flag: true,
    });
    expect(attention([alerted], [], new Set()).count).toBe(0);
    expect(rowState({ ...alerted, latestRun: run('running') }, false).tone).toBe('running');
  });
});

describe('rowState for a Builder the loop guard stopped', () => {
  it('says the Builder was repeating itself and still asks for you', () => {
    const stuck = chat({
      needsInput: true,
      attention: ask({ kind: 'stuck', title: 'Bolt was repeating itself', agentName: 'Bolt' }),
    });
    expect(rowState(stuck, false)).toEqual({
      tone: 'asking',
      label: 'Repeating itself',
      sub: 'Bolt was repeating itself',
    });
    expect(attentionLine(ask({ kind: 'stuck' }))).toBe('The Builder was repeating itself');
  });
});

describe('rowFaceState', () => {
  it('gives the blob a face for every row tone', () => {
    expect(rowFaceState(chat(), 'idle')).toBe('idle');
    expect(rowFaceState(chat(), 'running')).toBe('working');
    expect(rowFaceState(chat(), 'asking')).toBe('needs_you');
    expect(rowFaceState(chat(), 'permission')).toBe('needs_you');
    expect(rowFaceState(chat(), 'done')).toBe('done');
    expect(rowFaceState(chat(), 'error')).toBe('failed');
  });

  it('looks unsure when a finished turn still needs the user', () => {
    const finished = chat({
      latestRun: run('succeeded', { needsYou: 'Needs you: which region?' }),
    });
    expect(rowFaceState(finished, 'done')).toBe('needs_you');
  });

  it('sleeps in History unless the chat still has something to say', () => {
    const archived = chat({ archivedAt: '2026-09-26T10:00:00.000Z' });
    expect(rowFaceState(archived, 'idle')).toBe('archived');
    expect(rowFaceState(archived, 'error')).toBe('failed');
  });
});

describe('a chat that plans', () => {
  it('reads Planning while the agent plans, as a running chat', () => {
    const planning = chat({ latestRun: run('running', { step: 'Read' }), planPhase: 'planning' });
    expect(rowState(planning, false)).toEqual({
      tone: 'running',
      label: 'Planning',
      sub: 'Planning · no files change',
      plan: 'planning',
    });
    expect(rowFaceState(planning, 'running')).toBe('working');
  });

  it('reads Plan ready while the plan waits, and still needs you', () => {
    const ready = chat({
      needsInput: true,
      latestRun: run('awaiting_approval'),
      attention: {
        kind: 'plan',
        title: 'Approve Plan',
        agentName: null,
        provider: 'claude',
        approvalId: null,
      },
      planPhase: 'ready',
    });
    expect(rowState(ready, false)).toEqual({
      tone: 'asking',
      label: 'Plan ready',
      sub: 'The plan is ready for review',
      plan: 'ready',
    });
    expect(rowFaceState(ready, 'asking')).toBe('needs_you');
    expect(attention([ready], [], new Set([ready.id])).count).toBe(1);
  });
});
