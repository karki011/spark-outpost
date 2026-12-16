import { useEffect, useRef, useState } from 'react';
import type { GithubReview } from '@spark-outpost/contracts';
import { webLink } from '../links/web-link.ts';
import { Glyph } from '../tickets/ticket-icons.tsx';
import { Skeleton } from '../ui/loading/Skeleton.tsx';
import { sizeLine } from './github-model.ts';
import { ReadyBlock } from './GithubReady.tsx';
import { MissingFolder } from './MissingFolder.tsx';
import { PullDetails } from './PullDetails.tsx';
import type { PullRow } from './pull-rows.ts';
import { ReviewIcon } from './review-icons.tsx';
import { ReviewFinished, ReviewHistory } from './review/ReviewFinished.tsx';
import { ReviewLive } from './review/ReviewLive.tsx';
import { isWorking } from './review/review-model.ts';
import { usePullReview, useReviewLive } from './review/use-pull-review.ts';
import { StartChat } from './StartChat.tsx';
import { useReviewSettings } from './use-review-settings.ts';

const SECOND = 1000;

function useSecondClock(running: boolean): number {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!running) return;
    const timer = setInterval(() => setNow(Date.now()), SECOND);
    return () => clearInterval(timer);
  }, [running]);
  return now;
}

interface PullDetailProps {
  row: PullRow;
  backLabel: string;
  onBack: () => void;
  onSettings: () => void;
  onOpenChat: (conversationId: string) => void;
}

function Head({ row, backLabel, onBack }: Pick<PullDetailProps, 'row' | 'backLabel' | 'onBack'>) {
  const item = row.item;
  const size = item ? sizeLine(item) : null;
  return (
    <header className="rv-head">
      <button type="button" className="btn ghost sm rv-back" onClick={onBack}>
        <ReviewIcon name="back" />
        {backLabel}
      </button>
      <h2 id="rv-detail-title" tabIndex={-1}>
        {row.title}
      </h2>
      <p className="rv-head-meta">
        <span>
          {row.repo} #{row.number}
        </span>
        <span>{row.mine ? 'You' : row.author}</span>
        {item?.headRef && (
          <span>
            <code>{item.headRef}</code>
            <span aria-label="into"> → </span>
            <code>{item.baseRef || 'base'}</code>
          </span>
        )}
        {size && <span>{size}</span>}
        {row.diffOnly && <span>Diff only</span>}
      </p>
    </header>
  );
}

function PullLinks({ row, onOpenChat }: Pick<PullDetailProps, 'row' | 'onOpenChat'>) {
  const href = webLink(row.url);
  const chatId = row.item?.conversationId;
  return (
    <>
      {href && (
        <a className="btn line xs" href={href} target="_blank" rel="noreferrer">
          <ReviewIcon name="out" />
          View on GitHub
        </a>
      )}
      {chatId && (
        <button type="button" className="btn line xs" onClick={() => onOpenChat(chatId)}>
          <Glyph name="chat" size={13} />
          Open chat
        </button>
      )}
      <StartChat key={row.id} row={row} onOpenChat={onOpenChat} />
    </>
  );
}

interface StartButtonProps {
  again: boolean;
  busy: boolean;
  onStart: () => void;
  onSettings: () => void;
}

function StartButton({ again, busy, onStart, onSettings }: StartButtonProps) {
  const { settings } = useReviewSettings();
  if (settings === undefined) return null;
  if (!settings.reviewer) {
    return (
      <button type="button" className="btn line xs" onClick={onSettings}>
        Choose who reviews…
      </button>
    );
  }
  return (
    <button
      type="button"
      className={again ? 'btn line xs' : 'btn primary xs'}
      disabled={busy}
      onClick={onStart}
    >
      <ReviewIcon name={again ? 'again' : 'reviews'} />
      {again ? 'Review again' : 'Review now'}
    </button>
  );
}

function selectedReview(reviews: readonly GithubReview[], id: string | null): GithubReview | null {
  return reviews.find((entry) => entry.id === id) ?? reviews[0] ?? null;
}

export function PullDetail({ row, backLabel, onBack, onSettings, onOpenChat }: PullDetailProps) {
  const { reviews, busy, actionError, start, stop } = usePullReview(row.id);
  const detail = useRef<HTMLElement>(null);
  const [pickedId, setPickedId] = useState<string | null>(null);
  const list = reviews.data ?? [];
  const review = selectedReview(list, pickedId);
  const working = review !== null && isWorking(review.state);
  const live = useReviewLive(working ? review : null);
  const now = useSecondClock(review?.state === 'running');
  const links = <PullLinks row={row} onOpenChat={onOpenChat} />;
  const pickReview = (id: string) => {
    setPickedId(id);
    detail.current?.focus();
    detail.current?.scrollIntoView({ block: 'start', inline: 'nearest' });
  };
  const startReview = () => {
    setPickedId(null);
    start();
  };

  return (
    <article ref={detail} tabIndex={-1} className="rv-detail" aria-labelledby="rv-detail-title">
      <Head row={row} backLabel={backLabel} onBack={onBack} />
      {reviews.isPending && <Skeleton label="Loading reviews" shape="lines" rows={4} />}
      {reviews.error && (
        <p className="rv-error" role="alert">
          {reviews.error.message}
        </p>
      )}
      {actionError && (
        <p className="rv-error" role="alert">
          {actionError}
        </p>
      )}
      {reviews.data && !review && (
        <section className="rv-card" aria-label="Review">
          <div className="rv-verdict">
            <div>
              <div className="rv-verdict-line">Not reviewed yet</div>
              <div className="rv-who-sub">
                {row.diffOnly
                  ? 'A review here reads the diff only and posts nothing to GitHub.'
                  : 'A review here runs in a full checkout of the pull request.'}
              </div>
            </div>
          </div>
          <div className="rv-acts rv-card-acts">
            <StartButton again={false} busy={busy} onStart={startReview} onSettings={onSettings} />
            {links}
          </div>
        </section>
      )}
      {review && working && (
        <>
          <div className="rv-acts">{links}</div>
          <ReviewLive
            review={review}
            live={live.data}
            liveError={live.error?.message}
            now={now}
            busy={busy}
            onStop={review.chatId ? null : () => stop(review.id)}
          />
        </>
      )}
      {review && !working && (
        <ReviewFinished
          row={row}
          review={review}
          now={now}
          onOpenChat={onOpenChat}
          actions={
            <>
              <StartButton again busy={busy} onStart={startReview} onSettings={onSettings} />
              {links}
            </>
          }
        />
      )}
      {review && !working && list.length > 1 && (
        <ReviewHistory reviews={list} selectedId={review.id} now={now} onSelect={pickReview} />
      )}
      {row.item && <MissingFolder item={row.item} />}
      {row.item?.mine && <ReadyBlock item={row.item} now={now} />}
      {row.item && <PullDetails key={row.id} item={row.item} />}
    </article>
  );
}
