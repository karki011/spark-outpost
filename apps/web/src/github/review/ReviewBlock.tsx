import {
  reviewLevelAllows,
  reviewLevelFor,
  type GithubInboxItem,
  type GithubReview,
} from '@spark-outpost/contracts';
import { ReviewMarkdown } from '../../chat/markdown/ReviewMarkdown.tsx';
import { requestChat } from '../../app/chat-request.ts';
import { Glyph } from '../../tickets/ticket-icons.tsx';
import { Disclosure } from '../../ui/Disclosure.tsx';
import { useReviewSettings } from '../use-review-settings.ts';
import {
  isStale,
  notPostedNote,
  postedLink,
  reviewAction,
  reviewerLine,
  startedFromLine,
  reviewLabel,
  type ReviewAction,
} from './review-model.ts';
import { ReviewShare } from './ReviewShare.tsx';
import { ReviewSteps } from './ReviewSteps.tsx';
import { usePullReview } from './use-pull-review.ts';
import './review-block.css';

const ACTION_LABEL: Record<Exclude<ReviewAction, 'pick-reviewer'>, string> = {
  now: 'Review now',
  again: 'Review again',
  stop: 'Stop',
};

function StateWord({ review }: { review: GithubReview }) {
  const label = reviewLabel(review);
  return (
    <span className={`gh-review-state ${review.state}`} data-word={label.word} role="status">
      <Glyph name={label.glyph} size={12} />
      {label.word}
    </span>
  );
}

function ReviewText({ review }: { review: GithubReview }) {
  if (!review.body?.trim()) {
    return <p className="gh-review-note">The reviewer returned no text.</p>;
  }
  return (
    <div className="gh-review-body">
      <ReviewMarkdown text={review.body} />
    </div>
  );
}

function Posted({ review }: { review: GithubReview }) {
  const posted = postedLink(review);
  if (!posted) return null;
  if (posted.kind === 'text') return <p className="gh-review-note">Posted to GitHub</p>;
  return (
    <a className="btn line sm gh-review-btn" href={posted.href} target="_blank" rel="noreferrer">
      <Glyph name="pr" size={13} />
      View on GitHub
    </a>
  );
}

function Outcome({ review, headSha }: { review: GithubReview; headSha: string }) {
  if (review.state === 'failed') {
    return (
      <p className="gh-review-error">{review.error ?? 'The reviewer stopped with an error.'}</p>
    );
  }
  if (review.state !== 'done') return null;
  return (
    <>
      {isStale(review, headSha) && (
        <p className="gh-review-note">
          <Glyph name="redo" size={13} />
          Reviewed an earlier commit
        </p>
      )}
      <ReviewText review={review} />
    </>
  );
}

interface ReviewBlockProps {
  item: GithubInboxItem;
  onOpenChat: (conversationId: string) => void;
}

export function ReviewBlock({ item, onOpenChat }: ReviewBlockProps) {
  const { settings } = useReviewSettings();
  const { reviews, latest, busy, actionError, start, stop } = usePullReview(item.id);
  const chosen = settings ? settings.reviewer !== null : undefined;
  const action = reviewAction(latest, chosen);
  const notPosted = latest
    ? notPostedNote(
        latest,
        settings ? reviewLevelAllows(reviewLevelFor(settings, item.repo), 'comment') : undefined,
      )
    : null;
  const run = () => {
    if (busy || !action || action === 'pick-reviewer') return;
    if (action !== 'stop') start();
    else if (latest) stop(latest.id);
  };
  const finished = latest?.state === 'done' || latest?.state === 'failed';
  const summary = latest
    ? reviewerLine(latest)
    : action === 'pick-reviewer'
      ? 'No reviewer picked'
      : reviews.isSuccess
        ? 'No review yet'
        : null;

  return (
    <Disclosure
      title="Review"
      className="gh-review"
      summary={summary}
      attention={actionError ?? finished}
      actions={
        <>
          {latest && <StateWord review={latest} />}
          {action && action !== 'pick-reviewer' && (
            <button
              type="button"
              className="btn line sm gh-review-btn"
              aria-disabled={busy || undefined}
              onClick={run}
            >
              {ACTION_LABEL[action]}
            </button>
          )}
          {latest?.chatId && (
            <button
              type="button"
              className="btn line sm gh-review-btn"
              onClick={() => requestChat(latest.chatId!)}
            >
              <Glyph name="chat" size={13} />
              Open chat
            </button>
          )}
        </>
      }
    >
      {latest && (
        <p className="gh-review-by">
          {[reviewerLine(latest), startedFromLine(latest)].filter(Boolean).join(' · ')}
        </p>
      )}
      {latest?.folderNote && <p className="gh-review-note">{latest.folderNote}</p>}
      {latest && <ReviewSteps review={latest} />}
      {latest && <Outcome review={latest} headSha={item.headSha} />}
      {notPosted && <p className="gh-review-note">{notPosted}</p>}
      {actionError && (
        <p className="gh-review-error" role="alert">
          {actionError}
        </p>
      )}
      {action === 'pick-reviewer' && (
        <p className="gh-review-note">
          Pick a reviewer in GitHub settings (the gear at the top of the page) to review here.
        </p>
      )}
      <div className="gh-review-actions">
        {latest && <Posted review={latest} />}
        {latest && <ReviewShare item={item} review={latest} onOpenChat={onOpenChat} />}
      </div>
    </Disclosure>
  );
}
