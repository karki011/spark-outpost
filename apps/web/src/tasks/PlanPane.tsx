import './plan-pane.css';
import { useId, useState } from 'react';
import type { AgreedPlans } from '@spark-outpost/contracts';
import { Markdown } from '../chat/markdown/Markdown.tsx';
import { FileIcon } from '../ui/icons.tsx';
import { Segmented } from '../ui/Segmented.tsx';
import { usePlanAsked } from './plan-shown.ts';
import {
  currentPlanView,
  planBar,
  planVersionOptions,
  planViewOf,
  type PlanView,
} from './plan-view.ts';

const STALE_FILES_SHOWN = 4;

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

interface Choice {
  id: string;
  asked: number;
}

interface PlanPaneProps {
  plans: AgreedPlans;
  conversationId: string;
}

export function PlanPane({ plans, conversationId }: PlanPaneProps) {
  const [choice, setChoice] = useState<Choice | null>(null);
  const headingId = useId();
  const asked = usePlanAsked(conversationId);
  const current = currentPlanView(plans);
  const picked = choice?.asked === asked.count;
  const chosen = picked ? choice.id : asked.documentId;
  const onCard: PlanView | null =
    !picked && chosen !== null && asked.body !== null && !holds(plans, chosen)
      ? { kind: 'card', id: chosen, body: asked.body }
      : null;
  const view = onCard ?? planViewOf(plans, chosen) ?? current;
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
              onChange={(id) => setChoice({ id, asked: asked.count })}
            />
          </div>
        )}
      </div>
      {stale && <p className="pstale">{staleText(plans.staleFiles)}</p>}
      <div className="plan-doc" aria-busy={view.kind === 'draft' && view.writing}>
        <Markdown text={view.body} html={false} />
      </div>
    </section>
  );
}
