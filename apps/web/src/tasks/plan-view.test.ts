import { describe, expect, it } from 'vitest';
import type { AgreedPlans, Approval, PlanDocument } from '@spark-outpost/contracts';
import { approval } from '../chat/approvals/test-approval.ts';
import {
  DRAFT_ID,
  askedPlanId,
  currentPlanView,
  planAnswer,
  planBar,
  planVersionOptions,
  planViewOf,
} from './plan-view.ts';

const RUN = '00000000-0000-4000-8000-0000000000bb';

function plan(version: number, overrides: Partial<PlanDocument> = {}): PlanDocument {
  return {
    id: `00000000-0000-4000-8000-00000000000${version}`,
    conversationId: '00000000-0000-4000-8000-0000000000aa',
    taskId: null,
    version,
    status: 'proposed',
    source: 'claude_plan_mode',
    body: `# Plan ${version}`,
    sourceRunId: null,
    sourceMessageId: null,
    approvedAt: null,
    approvedBy: null,
    approvedOption: null,
    approvedCommit: null,
    createdAt: '2026-10-11T03:56:00.000Z',
    ...overrides,
  };
}

const approved = {
  status: 'approved',
  approvedAt: '2026-10-11T03:57:00.000Z',
  approvedBy: 'user',
} as const;

function plans(documents: PlanDocument[], draft: string | null = null): AgreedPlans {
  return { documents, staleFiles: [], draft: draft ? { runId: RUN, body: draft } : null };
}

const when = () => 'Oct 11, 03:57';

describe('which plan the Plan tab shows', () => {
  it('shows nothing for a chat with no plan', () => {
    expect(currentPlanView(plans([]))).toBeNull();
  });

  it('shows the draft while the agent writes it, over every stored version', () => {
    const view = currentPlanView(plans([plan(1, approved)], '# Draft'));
    expect(view).toMatchObject({ kind: 'draft', id: DRAFT_ID, body: '# Draft' });
    expect(planBar(view!, when)).toEqual({ name: 'Draft', note: 'the agent is writing' });
  });

  it('shows the version waiting for approval, even over an earlier agreed plan', () => {
    const view = currentPlanView(plans([plan(1, approved), plan(2)]));
    expect(view).toMatchObject({ kind: 'review', body: '# Plan 2' });
    expect(planBar(view!, when)).toEqual({ name: 'Version 2', note: 'waiting for your review' });
  });

  it('shows the agreed plan once it is approved', () => {
    const view = currentPlanView(plans([plan(1, { status: 'superseded' }), plan(2, approved)]));
    expect(view).toMatchObject({ kind: 'agreed', body: '# Plan 2' });
    expect(planBar(view!, when)).toEqual({
      name: 'Agreed plan',
      note: 'version 2 · approved Oct 11, 03:57 · Claude plan mode',
    });
  });

  it('goes back to the agreed plan when a later version was turned down', () => {
    const view = currentPlanView(plans([plan(1, approved), plan(2, { status: 'rejected' })]));
    expect(view).toMatchObject({ kind: 'agreed', body: '# Plan 1' });
  });

  it('shows the last version, named as not approved, when nothing was agreed', () => {
    const view = currentPlanView(plans([plan(1, { status: 'rejected', source: 'codex' })]));
    expect(view).toMatchObject({ kind: 'earlier', body: '# Plan 1' });
    expect(planBar(view!, when)).toEqual({
      name: 'Version 1',
      note: 'not approved · Codex plan',
    });
  });
});

describe('the version switch', () => {
  it('is absent with a single version', () => {
    expect(planVersionOptions(plans([plan(1)]))).toEqual([]);
    expect(planVersionOptions(plans([], '# Draft'))).toEqual([]);
  });

  it('lists every version in order, with the draft last', () => {
    const options = planVersionOptions(plans([plan(1, { status: 'rejected' }), plan(2)], 'Draft'));
    expect(options.map((option) => option.label)).toEqual(['v1', 'v2', 'Draft']);
  });

  it('shows a chosen earlier version read-only, and the current one for an unknown choice', () => {
    const all = plans([plan(1, { status: 'superseded' }), plan(2, approved)]);
    const first = planViewOf(all, all.documents[0]!.id);
    expect(first).toMatchObject({ kind: 'earlier', body: '# Plan 1' });
    expect(planBar(first!, when).note).toBe('replaced by a later plan · Claude plan mode');
    expect(planViewOf(all, 'gone')).toMatchObject({ kind: 'agreed', body: '# Plan 2' });
    expect(planViewOf(all, null)).toMatchObject({ kind: 'agreed', body: '# Plan 2' });
  });
});

describe('answering the plan from the Plan tab', () => {
  const waiting: Approval = {
    ...approval,
    kind: 'other',
    payload: { ...approval.payload, command: null, plan: '# Plan 2' },
  };
  const two = plan(2);
  const cards = [{ approvalId: waiting.id, documentId: two.id }];
  const facts = { shownId: two.id, askedId: null, cards, approvals: [waiting], remote: false };

  it('offers the answers of the approval that waits on the plan shown', () => {
    expect(planAnswer(facts)).toBe(waiting);
  });

  it('offers them on the card’s own text, before its version is known', () => {
    expect(planAnswer({ ...facts, shownId: waiting.id, cards: [] })).toBe(waiting);
  });

  it('opens the card’s saved version once known, and lets go of a card that was answered', () => {
    expect(askedPlanId(null, cards, [waiting])).toBeNull();
    expect(askedPlanId(waiting.id, [], [])).toBe(waiting.id);
    expect(askedPlanId(waiting.id, cards, [waiting])).toBe(two.id);
    expect(askedPlanId(two.id, cards, [waiting])).toBe(two.id);
    expect(askedPlanId(waiting.id, [], [{ ...waiting, status: 'denied' }])).toBeNull();
  });

  it('answers the approval under review when two wait on the same plan', () => {
    const second: Approval = { ...waiting, id: '00000000-0000-4000-8000-0000000000e2' };
    const both = {
      ...facts,
      cards: [...cards, { approvalId: second.id, documentId: two.id }],
      approvals: [waiting, second],
    };
    expect(planAnswer({ ...both, askedId: second.id })).toBe(second);
    expect(planAnswer({ ...both, askedId: waiting.id })).toBe(waiting);
    expect(planAnswer({ ...both, askedId: second.id, shownId: plan(1).id })).toBeNull();
  });

  it('offers none on another version or the draft', () => {
    expect(planAnswer({ ...facts, shownId: plan(1).id })).toBeNull();
    expect(planAnswer({ ...facts, shownId: DRAFT_ID })).toBeNull();
  });

  it('offers none once answered, for a card that is not a plan, or on a paired device', () => {
    expect(planAnswer({ ...facts, approvals: [{ ...waiting, status: 'allowed' }] })).toBeNull();
    expect(planAnswer({ ...facts, approvals: [{ ...approval, id: waiting.id }] })).toBeNull();
    expect(planAnswer({ ...facts, approvals: [] })).toBeNull();
    expect(planAnswer({ ...facts, remote: true })).toBeNull();
  });
});
