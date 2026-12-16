import {
  reviewFindingsIn,
  type GithubReview,
  type GithubReviewLive,
  type GithubReviewStep,
  type ReviewActivity,
} from '@spark-outpost/contracts';
import { useMemo } from 'react';
import { Skeleton } from '../../ui/loading/Skeleton.tsx';
import { openWorkflowRun } from '../../crew-flows/run-route.ts';
import { ReviewIcon, type ReviewIconName } from '../review-icons.tsx';
import { FindingsSoFar, PathText } from './Findings.tsx';
import {
  activityTime,
  clockText,
  liveFacts,
  nameParts,
  shortSha,
  stepView,
} from './review-model.ts';

const KIND_ICON: Record<string, ReviewIconName> = {
  read: 'file',
  edit: 'file',
  execute: 'term',
  search: 'search',
  fetch: 'out',
};

function ActivityRow({ entry, startedAt }: { entry: ReviewActivity; startedAt: string | null }) {
  const icon = entry.done ? (KIND_ICON[entry.kind ?? ''] ?? 'check') : 'spin';
  return (
    <li className="rv-act" data-now={entry.done ? undefined : ''}>
      <ReviewIcon name={icon} />
      <span className="rv-act-text">
        {nameParts(entry.name).map((part, index) =>
          part.code ? (
            <PathText key={index} place={part.text} />
          ) : (
            <span key={index} className="rv-act-verb">
              {part.text.trim()}
            </span>
          ),
        )}
      </span>
      <span className="rv-time">{entry.done ? activityTime(entry.at, startedAt) : 'now'}</span>
    </li>
  );
}

interface StepRowProps {
  step: GithubReviewStep;
  activity: readonly ReviewActivity[];
  startedAt: string | null;
  now: number;
}

function StepRow({ step, activity, startedAt, now }: StepRowProps) {
  const view = stepView(step, now);
  const shown = step.state === 'running' ? activity.slice(-8) : [];
  return (
    <li className="rv-step" data-state={step.state}>
      <span className="rv-step-mark rv-st" data-tone={view.tone}>
        <ReviewIcon name={view.icon} size={16} />
      </span>
      <span className="rv-step-name">{step.label}</span>
      <span className="rv-time">
        <span className="rv-st" data-tone={view.tone}>
          {view.word}
        </span>
        {view.time && ` · ${view.time}`}
      </span>
      {shown.length > 0 && (
        <ul className="rv-feed" aria-label={`What ${step.label} is doing`}>
          {shown.map((entry, index) => (
            <ActivityRow key={`${index}:${entry.name}`} entry={entry} startedAt={startedAt} />
          ))}
        </ul>
      )}
    </li>
  );
}

interface ReviewLiveProps {
  review: GithubReview;
  live: GithubReviewLive | undefined;
  liveError?: string | undefined;
  now: number;
  busy: boolean;
  onStop: (() => void) | null;
}

export function ReviewLive({ review, live, liveError, now, busy, onStop }: ReviewLiveProps) {
  const findings = useMemo(() => reviewFindingsIn(live?.text), [live?.text]);
  const runId = review.workflowRunId;
  const queued = review.state === 'queued';
  const activityOf = (stepId: string) =>
    live?.steps.find((entry) => entry.stepId === stepId)?.activity ?? [];
  return (
    <>
      <section className="rv-card" aria-label="Review in progress">
        <div className="rv-who">
          <div className="rv-who-text">
            <div className="rv-who-name">
              {queued
                ? `${review.reviewer.name} will review soon`
                : `${review.reviewer.name} is reviewing`}
            </div>
            <div className="rv-who-sub">
              {liveFacts(review)} · commit <code>{shortSha(review.headSha)}</code>
            </div>
          </div>
          <div className="rv-who-acts">
            {review.startedAt && (
              <span className="rv-elapsed" role="timer" aria-label="Elapsed time">
                {clockText(now - Date.parse(review.startedAt))}
              </span>
            )}
            {runId && (
              <button type="button" className="btn line xs" onClick={() => openWorkflowRun(runId)}>
                <ReviewIcon name="run" />
                Open run
              </button>
            )}
            {onStop && (
              <button type="button" className="btn line xs" disabled={busy} onClick={onStop}>
                <ReviewIcon name="stop" />
                Stop
              </button>
            )}
          </div>
        </div>
        {review.steps.length > 0 && (
          <ol className="rv-steps">
            {review.steps.map((step) => (
              <StepRow
                key={step.stepId}
                step={step}
                activity={activityOf(step.stepId)}
                startedAt={review.startedAt}
                now={now}
              />
            ))}
          </ol>
        )}
        {review.chatId && <p className="rv-note rv-card-note">Started in a chat. Stop it there.</p>}
      </section>
      {liveError && (
        <p className="rv-error" role="alert">
          Couldn't refresh review activity. {liveError}
        </p>
      )}
      {!queued && !live && !liveError && <Skeleton label="Loading review activity" rows={2} />}
      <FindingsSoFar findings={findings} />
    </>
  );
}
