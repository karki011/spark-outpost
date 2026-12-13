import './schedule.css';
import type { ExpandedStep } from '@spark-outpost/contracts';
import { ForwardIcon } from '../ui/icons.tsx';
import { ActivityList } from './ActivityList.tsx';
import type { CrewSpark } from './spark-lookup.ts';
import type { WorkflowActivity } from './use-activity.ts';
import { MoreSettings, WhereCard } from './WhenSide.tsx';
import { WhenStarts } from './WhenStarts.tsx';
import { whenSummary } from './when-summary.ts';
import type { DraftProblem, WorkflowDraft } from './workflow-draft.ts';

const RECENT_SHOWN = 3;

interface WhenTabProps {
  draft: WorkflowDraft;
  runSteps: readonly ExpandedStep[];
  runLabels: ReadonlyMap<string, string>;
  problems: readonly DraftProblem[];
  sparkById: ReadonlyMap<string, CrewSpark>;
  lastRunCostUsd: number | null;
  activity: WorkflowActivity;
  releasing: boolean;
  onChange: (draft: WorkflowDraft) => void;
  onOpenRun: (runId: string) => void;
  onRelease: (holdId: string) => void;
  onAllRuns: () => void;
}

export function WhenTab(props: WhenTabProps) {
  const { draft, problems, activity, onChange } = props;
  const recent = activity.rows.slice(0, RECENT_SHOWN);
  return (
    <div className="wf-when" role="tabpanel" aria-label="When it runs">
      <div className="wf-when-main">
        <p className="wf-when-summary" role="status">
          {whenSummary(draft)}
        </p>
        <WhenStarts
          schedule={draft.schedule}
          triggers={draft.triggers}
          problems={problems}
          lastRunCostUsd={props.lastRunCostUsd}
          onSchedule={(schedule) => onChange({ ...draft, schedule })}
          onTriggers={(triggers) => onChange({ ...draft, triggers })}
        />
      </div>
      <div className="wf-when-side">
        <WhereCard draft={draft} onChange={onChange} />
        <MoreSettings
          steps={props.runSteps}
          labels={props.runLabels}
          sparkById={props.sparkById}
          triggers={draft.triggers}
          onTriggers={(triggers) => onChange({ ...draft, triggers })}
        />
        <section className="wf-card-box" aria-label="Recent">
          <header className="wf-card-head">
            <h3>Recent</h3>
            <button type="button" className="btn ghost sm" onClick={props.onAllRuns}>
              All runs
              <ForwardIcon />
            </button>
          </header>
          {recent.length === 0 && <p className="wf-hint">Nothing has run yet.</p>}
          <ActivityList
            rows={recent}
            label="Recent runs"
            releasing={props.releasing}
            onOpenRun={props.onOpenRun}
            onRelease={props.onRelease}
          />
        </section>
      </div>
    </div>
  );
}
