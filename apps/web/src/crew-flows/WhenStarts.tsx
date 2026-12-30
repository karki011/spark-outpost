import { useId, useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { BRANCH_GLOB_MAX } from '@spark-outpost/contracts';
import { queryKeys, useApi } from '../api/client.ts';
import { FieldProblem } from './FieldProblem.tsx';
import { FoldRow } from './FoldRow.tsx';
import { ScheduleRow } from './ScheduleRow.tsx';
import { FixedRow, StartRow } from './StartRow.tsx';
import { matchingBranches } from './triggers-model.ts';
import { foldedStartsLine, START_ORDER, startIsOn, type StartKey } from './when-summary.ts';
import {
  problemOf,
  type DraftProblem,
  type ScheduleDraft,
  type TriggersDraft,
} from './workflow-draft.ts';

type TriggerKey = Exclude<StartKey, 'schedule'>;

const TRIGGERS: Record<TriggerKey, { label: string; hint: string; tip: string }> = {
  chatStarted: {
    label: 'A chat starts',
    hint: 'After a new chat’s first turn',
    tip: 'Once per chat, after the first message you send in a new chat, when that first turn succeeds.',
  },
  turnChanged: {
    label: 'A turn changes files',
    hint: 'After a Do turn keeps changes',
    tip: 'After a Do turn in a chat keeps changes.',
  },
  commit: {
    label: 'A new commit on the branch',
    hint: 'Including commits Spark made',
    tip: 'When a chat’s branch has a new commit after a turn, including one Spark made.',
  },
  pullRequest: {
    label: 'A pull request opens or updates',
    hint: 'Pull requests Spark opened',
    tip: 'For pull requests Spark opened, when one opens or gets a new head.',
  },
  beforePublish: {
    label: 'Before publish',
    hint: 'At Full auto → PR, before the push',
    tip: 'At Full auto → PR, before Spark pushes the branch and opens the pull request. These runs only read.',
  },
};

const WAITS: readonly TriggerKey[] = ['chatStarted', 'turnChanged', 'commit', 'pullRequest'];

interface WhenStartsProps {
  schedule: ScheduleDraft;
  triggers: TriggersDraft;
  problems: readonly DraftProblem[];
  lastRunCostUsd: number | null;
  onSchedule: (schedule: ScheduleDraft) => void;
  onTriggers: (triggers: TriggersDraft) => void;
}

function BranchPattern({ triggers, problems, onTriggers }: WhenStartsProps) {
  const id = useId();
  const api = useApi();
  const chats = useQuery({ queryKey: queryKeys.conversations, queryFn: api.listConversations });
  const problem = problemOf(problems, 'branch');
  const matches = matchingBranches(
    triggers.branchGlob,
    (chats.data ?? []).filter((chat) => chat.archivedAt === null).map((chat) => chat.branch),
  );
  return (
    <div className="wf-sched-field">
      <label htmlFor={`${id}-branch`}>Only on branches</label>
      <input
        id={`${id}-branch`}
        className="inp wf-trigger-branch"
        maxLength={BRANCH_GLOB_MAX}
        value={triggers.branchGlob}
        placeholder="spark/*, main"
        aria-invalid={problem !== null || undefined}
        aria-describedby={`${id}-problem ${id}-matches`}
        onChange={(event) => onTriggers({ ...triggers, branchGlob: event.target.value })}
      />
      <FieldProblem id={`${id}-problem`} text={problem} />
      <p id={`${id}-matches`} className="wf-hint" role="status">
        {matches}
      </p>
      <p className="wf-hint">
        Leave empty for every branch. * stays inside one part, ** crosses /.
      </p>
    </div>
  );
}

function WaitField({ triggers, problems, onTriggers }: WhenStartsProps) {
  const ids = useId();
  const waitProblem = problemOf(problems, 'wait');
  return (
    <div className="wf-start-wait">
      <div className="wf-sched-line">
        <label htmlFor={`${ids}-wait`}>Wait</label>
        <input
          id={`${ids}-wait`}
          className="inp wf-sched-num"
          inputMode="numeric"
          value={triggers.debounceMinutes}
          aria-invalid={waitProblem !== null || undefined}
          aria-describedby={`${ids}-wait-problem ${ids}-wait-hint`}
          onChange={(event) => onTriggers({ ...triggers, debounceMinutes: event.target.value })}
        />
        <span>minutes after the last trigger</span>
      </div>
      <FieldProblem id={`${ids}-wait-problem`} text={waitProblem} />
      <p id={`${ids}-wait-hint`} className="wf-hint">
        Triggers in the same chat during the wait start one run. A run is skipped when nothing
        changed since the last one. Before publish does not wait.
      </p>
    </div>
  );
}

function startRow(key: StartKey, props: WhenStartsProps): ReactNode {
  const { triggers, onTriggers } = props;
  if (key === 'schedule') {
    return (
      <ScheduleRow
        key={key}
        schedule={props.schedule}
        problems={props.problems}
        lastRunCostUsd={props.lastRunCostUsd}
        onChange={props.onSchedule}
      />
    );
  }
  const words = TRIGGERS[key];
  const onChange = (checked: boolean) =>
    onTriggers(
      key === 'beforePublish'
        ? {
            ...triggers,
            beforePublish: checked,
            holdOnFindings: checked && triggers.holdOnFindings,
          }
        : { ...triggers, [key]: checked },
    );
  return (
    <StartRow key={key} {...words} checked={triggers[key]} onChange={onChange}>
      {key === 'commit' && <BranchPattern {...props} />}
      {key === 'beforePublish' && (
        <label className="wf-check">
          <input
            type="checkbox"
            checked={triggers.holdOnFindings}
            onChange={(event) => onTriggers({ ...triggers, holdOnFindings: event.target.checked })}
          />
          Hold the publish while Critical or High findings are open
        </label>
      )}
    </StartRow>
  );
}

export function WhenStarts(props: WhenStartsProps) {
  const state = { schedule: props.schedule, triggers: props.triggers };
  const needsFix = (key: StartKey) =>
    key === 'schedule' &&
    (problemOf(props.problems, 'every') !== null || problemOf(props.problems, 'hours') !== null);
  const [shown] = useState(() =>
    START_ORDER.filter((key) => startIsOn(state, key) || needsFix(key)),
  );
  const folded = START_ORDER.filter((key) => !shown.includes(key));
  const waits =
    WAITS.some((key) => props.triggers[key]) || problemOf(props.problems, 'wait') !== null;
  return (
    <section className="wf-card-box" role="group" aria-label="Starts">
      <header className="wf-card-head">
        <h3>Starts</h3>
      </header>
      <ul className="wf-starts">
        <FixedRow label="By hand" hint="Run, or @ the workflow in a chat" value="Always on" />
        {shown.map((key) => startRow(key, props))}
      </ul>
      {folded.length > 0 && (
        <FoldRow
          title="More ways to start"
          preview={foldedStartsLine(folded, state)}
          initiallyOpen={false}
        >
          <ul className="wf-starts">{folded.map((key) => startRow(key, props))}</ul>
        </FoldRow>
      )}
      {waits && <WaitField {...props} />}
      <p className="wf-hint">
        Each one starts a run in the chat it happened in, on that chat’s worktree and branch, or on
        its own for a schedule. It isn’t your message: it can’t ask for a push, a pull request or a
        Spark action.
      </p>
    </section>
  );
}
