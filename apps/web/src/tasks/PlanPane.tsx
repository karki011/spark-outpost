import { ActivityScout } from '../brand/ActivityMark.tsx';
import './plan-pane.css';
import { useContext, useId, useLayoutEffect, useState } from 'react';
import type { AgreedPlans } from '@spark-outpost/contracts';
import { Markdown } from '../chat/markdown/Markdown.tsx';
import { PlanCardsContext } from '../chat/plans/CardPlan.tsx';
import { PlanAnswer } from '../chat/plans/PlanAnswer.tsx';
import { PlanReviewContext } from '../chat/plans/plan-review.ts';
import { FileIcon } from '../ui/icons.tsx';
import { Segmented } from '../ui/Segmented.tsx';
import { usePlanAsked } from './plan-shown.ts';
import {
  askedPlanId,
  currentPlanView,
  planAnswer,
  planBar,
  planVersionOptions,
  planViewOf,
  type PlanView,
} from './plan-view.ts';

const STALE_FILES_SHOWN = 4;
const SCROLL_REGION = { role: 'group', 'aria-label': 'Plan text', tabIndex: 0 } as const;

function when(iso: string): string {
  return new Date(iso).toLocaleString([], {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function staleText(files: readonly string[]): string {
  const shown = files.slice(0, STALE_FILES_SHOWN).join(', ');
  const more =
    files.length > STALE_FILES_SHOWN ? ` and ${files.length - STALE_FILES_SHOWN} more` : '';
  return `May be out of date: ${shown}${more} changed since it was approved.`;
}

function holds(plans: AgreedPlans, id: string): boolean {
  return plans.documents.some((document) => document.id === id);
}

function WritingLine({ text }: { text: string }) {
  return (
    <p className="plan-writing" role="status">
      <ActivityScout action="edit" />
      {text}
    </p>
  );
}

function PlanWriting({ headingId }: { headingId: string }) {
  return (
    <section
      className="wsec plan-pane"
      aria-labelledby={headingId}
      aria-busy="true"
      data-plan="writing"
    >
      <div className="plan-bar">
        <FileIcon />
        <p className="plan-bar-text">
          <b id={headingId}>Plan</b>
          <span> · no files change until you approve it</span>
        </p>
      </div>
      <div className="plan-scroll">
        <WritingLine text="The agent is writing the plan" />
      </div>
    </section>
  );
}

interface Choice {
  id: string;
  asked: number;
  newest: boolean;
}

function pickHolds(choice: Choice | null, asked: number, newest: string | null): choice is Choice {
  if (choice?.asked !== asked) return false;
  return !choice.newest || choice.id === newest;
}

interface PlanPaneProps {
  plans: AgreedPlans;
  conversationId: string;
  onAnswering?: ((approvalId: string | null) => void) | undefined;
  fills?: boolean;
}

export function PlanPane({ plans, conversationId, onAnswering, fills = false }: PlanPaneProps) {
  const [choice, setChoice] = useState<Choice | null>(null);
  const headingId = useId();
  const asked = usePlanAsked(conversationId);
  const current = currentPlanView(plans);
  const newest = planVersionOptions(plans).at(-1)?.id ?? null;
  const picked = pickHolds(choice, asked.count, newest);
  const review = useContext(PlanReviewContext);
  const cards = useContext(PlanCardsContext);
  const writing = review.phase === 'planning';
  const askedId = choice?.asked === asked.count ? null : asked.documentId;
  const chosen = picked ? choice.id : askedPlanId(askedId, cards, review.approvals);
  const onCard: PlanView | null =
    !picked && chosen !== null && asked.body !== null && !holds(plans, chosen)
      ? { kind: 'card', id: chosen, body: asked.body }
      : null;
  const view = onCard ?? planViewOf(plans, chosen) ?? current;
  const awaiting = view
    ? planAnswer({
        shownId: view.id,
        askedId,
        cards,
        ...review,
      })
    : null;
  const answering = awaiting?.id ?? null;
  useLayoutEffect(() => {
    onAnswering?.(answering);
    return () => onAnswering?.(null);
  }, [answering, onAnswering]);
  if (!view && writing) return <PlanWriting headingId={headingId} />;
  if (!view) return <p className="wsec wnote">No plan yet.</p>;
  const bar = planBar(view, when);
  const versions = planVersionOptions(plans);
  const agreed = plans.documents.findLast((document) => document.status === 'approved');
  const stale = view.id === agreed?.id && plans.staleFiles.length > 0;

  return (
    <section className="wsec plan-pane" aria-labelledby={headingId} data-plan={view.kind}>
      <div className="plan-bar">
        <FileIcon />
        <p className="plan-bar-text">
          <b id={headingId}>{bar.name}</b>
          <span> · {bar.note}</span>
        </p>
        {versions.length > 0 && (
          <div className="plan-versions">
            <Segmented
              ariaLabel="Plan version"
              options={versions}
              value={view.id}
              onChange={(id) => setChoice({ id, asked: asked.count, newest: id === newest })}
            />
          </div>
        )}
        {awaiting && (
          <PlanAnswer key={awaiting.id} approval={awaiting} conversationId={conversationId} />
        )}
      </div>
      <div className="plan-scroll" {...(fills ? SCROLL_REGION : {})}>
        {writing && view.kind !== 'draft' && <WritingLine text="The agent is writing a new plan" />}
        {stale && <p className="pstale">{staleText(plans.staleFiles)}</p>}
        <div className="plan-doc" aria-busy={view.kind === 'draft' && view.writing}>
          <Markdown text={view.body} html={false} />
        </div>
      </div>
    </section>
  );
}
