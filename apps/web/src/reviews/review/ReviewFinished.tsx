import type { ReactNode } from 'react';
import type { GithubReview } from '@spark-outpost/contracts';
import { Markdown } from '../../chat/markdown/Markdown.tsx';
import { openWorkflowRun } from '../../crew-flows/run-route.ts';
import { Disclosure } from '../../ui/Disclosure.tsx';
import type { PullRow } from '../pull-rows.ts';
import { ReviewIcon } from '../review-icons.tsx';
import { FindingCounts, FindingGroups } from './Findings.tsx';
import {
  dayTime,
  parsedReview,
  postedViews,
  reviewVerdict,
  reviewedEarlierCommit,
  reviewerFacts,
  shortSha,
} from './review-model.ts';
import { SendToChat } from './SendToChat.tsx';

interface HistoryProps {
  reviews: readonly GithubReview[];
  selectedId: string;
  now: number;
  onSelect: (id: string) => void;
}

export function ReviewHistory({ reviews, selectedId, now, onSelect }: HistoryProps) {
  return (
    <section aria-label="Reviews of this pull request">
      <h3 className="rv-sech">
        Reviews of this pull request <span className="rv-n">{reviews.length}</span>
      </h3>
      <div className="rv-hist">
        {reviews.map((entry) => {
          const verdict = reviewVerdict(entry);
          return (
            <button
              key={entry.id}
              type="button"
              className="rv-hist-one"
              aria-pressed={entry.id === selectedId}
              onClick={() => onSelect(entry.id)}
            >
              <code>{shortSha(entry.headSha)}</code>
              {dayTime(entry.finishedAt ?? entry.requestedAt, now)}
              <span className="rv-st" data-tone={verdict.tone}>
                <ReviewIcon name={verdict.icon} />
                {verdict.chip}
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
}

function NotChecked({ items }: { items: readonly string[] }) {
  if (items.length === 0) return null;
  return (
    <section aria-label="Not checked">
      <h3 className="rv-sech">
        Not checked <span className="rv-n">{items.length}</span>
      </h3>
      <ul className="rv-plain rv-missed">
        {items.map((item, index) => (
          <li key={index}>
            <ReviewIcon name="half" />
            <span>{item}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

function Posted({ review, now }: { review: GithubReview; now: number }) {
  const posts = postedViews(review);
  if (posts.length === 0) return null;
  const approved = posts.some((post) => post.approval);
  return (
    <section aria-label="Posted to GitHub">
      <h3 className="rv-sech">Posted to GitHub</h3>
      <ul className="rv-plain rv-posted">
        {posts.map((post, index) => (
          <li key={index}>
            <ReviewIcon name="msg" size={16} />
            <div>
              <div>{post.text}</div>
              <div className="rv-posted-sub">
                {dayTime(post.at, now)} ·{' '}
                {post.approval ? 'approved' : approved ? 'comment' : 'no approval given'}
              </div>
            </div>
            {post.href && (
              <a className="btn line xs" href={post.href} target="_blank" rel="noreferrer">
                <ReviewIcon name="out" />
                View
              </a>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

interface ReviewFinishedProps {
  row: PullRow;
  review: GithubReview;
  now: number;
  actions: ReactNode;
  onOpenChat: (conversationId: string) => void;
}

export function ReviewFinished({ row, review, now, actions, onOpenChat }: ReviewFinishedProps) {
  const verdict = reviewVerdict(review);
  const parsed = parsedReview(review);
  const body = review.body?.trim() ?? '';
  const runId = review.workflowRunId;
  return (
    <>
      <section className="rv-card" aria-label="Review result">
        <div className="rv-verdict">
          <div>
            <div className="rv-verdict-line rv-st" data-tone={verdict.tone}>
              <ReviewIcon name={verdict.icon} size={16} />
              {verdict.line}
            </div>
            {reviewedEarlierCommit(review, row) && (
              <div className="rv-st rv-earlier" data-tone="warn">
                <ReviewIcon name="half" />
                Reviewed an earlier commit
              </div>
            )}
            <div className="rv-who-sub">
              {reviewerFacts(review)} · commit <code>{shortSha(review.headSha)}</code>
            </div>
          </div>
        </div>
        {review.state === 'done' && parsed.findings.length > 0 && (
          <FindingCounts counts={parsed.counts} />
        )}
        {review.state === 'done' &&
          review.startedFrom === 'github_auto' &&
          review.posted.length === 0 && (
            <p className="rv-note rv-card-note">No GitHub post recorded</p>
          )}
        {review.error && (
          <p className="rv-error rv-card-note" role="alert">
            {review.error}
          </p>
        )}
        {review.folderNote && <p className="rv-note rv-card-note">{review.folderNote}</p>}
        <div className="rv-acts rv-card-acts">
          {actions}
          {runId && (
            <button type="button" className="btn line xs" onClick={() => openWorkflowRun(runId)}>
              <ReviewIcon name="run" />
              Open run
            </button>
          )}
          {review.state === 'done' && body && (
            <SendToChat row={row} review={review} onOpenChat={onOpenChat} />
          )}
        </div>
      </section>
      {parsed.findings.length > 0 && (
        <FindingGroups
          findings={parsed.findings}
          row={row}
          review={review}
          onOpenChat={onOpenChat}
        />
      )}
      {body && parsed.findings.length === 0 && (
        <section aria-label="Review">
          <h3 className="rv-sech">Review</h3>
          <div className="rv-plain rv-prose">
            <Markdown text={body} />
          </div>
        </section>
      )}
      {body && parsed.findings.length > 0 && (
        <Disclosure title="Full reply" className="rv-fold">
          <div className="rv-prose">
            <Markdown text={body} />
          </div>
        </Disclosure>
      )}
      <div className="rv-two">
        <NotChecked items={parsed.notChecked} />
        <Posted review={review} now={now} />
      </div>
    </>
  );
}
