import {
  PLAN_SOURCE_LABELS,
  type AgreedPlans,
  type Approval,
  type PlanDocument,
  type PlanOnCard,
} from '@spark-outpost/contracts';
import { reviewTarget } from '../chat/plans/plan-card.ts';

export const DRAFT_ID = 'draft';

export type PlanView =
  | { kind: 'draft'; id: typeof DRAFT_ID; body: string; writing: boolean }
  | { kind: 'card'; id: string; body: string }
  | { kind: 'review' | 'agreed' | 'earlier'; id: string; body: string; document: PlanDocument };

export interface PlanBar {
  name: string;
  note: string;
}

export interface PlanVersionOption {
  id: string;
  label: string;
}

function documentView(plans: AgreedPlans, document: PlanDocument): PlanView {
  const latest = plans.documents.at(-1);
  const kind =
    document.status === 'approved'
      ? 'agreed'
      : document.status === 'proposed' && document.id === latest?.id
        ? 'review'
        : 'earlier';
  return { kind, id: document.id, body: document.body, document };
}

export function currentPlanView(plans: AgreedPlans): PlanView | null {
  if (plans.draft) {
    const { body, writing } = plans.draft;
    return { kind: 'draft', id: DRAFT_ID, body, writing: writing !== false };
  }
  const latest = plans.documents.at(-1);
  if (!latest) return null;
  if (latest.status === 'proposed') return documentView(plans, latest);
  const agreed = plans.documents.findLast((document) => document.status === 'approved');
  return documentView(plans, agreed ?? latest);
}

export function planViewOf(plans: AgreedPlans, id: string | null): PlanView | null {
  const current = currentPlanView(plans);
  if (id === null || id === current?.id) return current;
  const chosen = plans.documents.find((document) => document.id === id);
  return chosen ? documentView(plans, chosen) : current;
}

export function planVersionOptions(plans: AgreedPlans): PlanVersionOption[] {
  const versions = plans.documents.map((document) => ({
    id: document.id,
    label: `v${document.version}`,
  }));
  const options = plans.draft ? [...versions, { id: DRAFT_ID, label: 'Draft' }] : versions;
  return options.length > 1 ? options : [];
}

const EARLIER_NOTES: Record<PlanDocument['status'], string> = {
  approved: 'agreed',
  proposed: 'not answered',
  rejected: 'not approved',
  superseded: 'replaced by a later plan',
};

export function planBar(view: PlanView, when: (iso: string) => string): PlanBar {
  if (view.kind === 'draft') {
    const note = view.writing
      ? 'the agent is writing'
      : 'the turn ended before the plan was proposed';
    return { name: 'Draft', note };
  }
  if (view.kind === 'card') return { name: 'Plan', note: 'waiting for your review' };
  const { document } = view;
  const source = PLAN_SOURCE_LABELS[document.source];
  if (view.kind === 'review') {
    return { name: `Version ${document.version}`, note: 'waiting for your review' };
  }
  if (view.kind === 'agreed') {
    const approved = document.approvedAt ? ` · approved ${when(document.approvedAt)}` : '';
    return { name: 'Agreed plan', note: `version ${document.version}${approved} · ${source}` };
  }
  return {
    name: `Version ${document.version}`,
    note: `${EARLIER_NOTES[document.status]} · ${source}`,
  };
}

export function askedPlanId(
  askedId: string | null,
  cards: readonly PlanOnCard[],
  approvals: readonly Approval[],
): string | null {
  if (askedId === null) return null;
  const answered = approvals.some(
    (approval) => approval.id === askedId && approval.status !== 'pending',
  );
  return answered ? null : reviewTarget(askedId, cards);
}

export interface PlanAnswerFacts {
  shownId: string;
  askedId: string | null;
  cards: readonly PlanOnCard[];
  approvals: readonly Approval[];
  remote: boolean;
}

export function planAnswer({
  shownId,
  askedId,
  cards,
  approvals,
  remote,
}: PlanAnswerFacts): Approval | null {
  if (remote) return null;
  const waiting = approvals.filter(
    (approval) => approval.status === 'pending' && Boolean(approval.payload.plan),
  );
  const asked = waiting.find((approval) => approval.id === askedId);
  if (asked && reviewTarget(asked.id, cards) === shownId) return asked;
  const onCard = cards.find((card) => card.documentId === shownId);
  return (
    waiting.find((approval) => approval.id === shownId || approval.id === onCard?.approvalId) ??
    null
  );
}
