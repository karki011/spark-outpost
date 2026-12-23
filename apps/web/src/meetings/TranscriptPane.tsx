import { memo, useEffect, useLayoutEffect, useRef, useState, type UIEvent } from 'react';
import {
  MEETING_SPEAKER_LABELS,
  type Meeting,
  type MeetingLine,
  type MeetingLiveWords,
} from '@spark-outpost/contracts';
import { ArrowDownIcon, SpinnerIcon } from '../ui/icons.tsx';
import { QueryWait } from '../ui/loading/QueryWait.tsx';
import { Skeleton } from '../ui/loading/Skeleton.tsx';
import { formatOffset } from './meeting-format.ts';
import { useMeetingLines } from './use-meeting-lines.ts';
import { useMeetingLive } from './use-meeting-live.ts';
import '../voice/paper.css';
import './transcript.css';

const BOTTOM_SLACK_PX = 48;
const TOP_TRIGGER_PX = 80;
const RECENT_LINES = 20;

const Line = memo(function Line({
  line,
  live,
}: {
  line: MeetingLine | MeetingLiveWords;
  live?: boolean;
}) {
  return (
    <li className={live ? 'mt-line mt-line-live' : 'mt-line'} data-speaker={line.speaker}>
      <span className="mt-label">
        <span className="mt-who">{MEETING_SPEAKER_LABELS[line.speaker]}</span>
        <time className="mt-time">{formatOffset(line.startMs)}</time>
      </span>
      <span className="mt-text">{line.text}</span>
    </li>
  );
});

function stillOpen(words: MeetingLiveWords, lines: MeetingLine[]): boolean {
  if (words.text.length === 0) return false;
  return !lines
    .slice(-RECENT_LINES)
    .some((line) => line.speaker === words.speaker && line.startMs >= words.startMs);
}

export function TranscriptPane({ meeting }: { meeting: Meeting }) {
  const { lines, query, hasEarlier, loadingEarlier, loadEarlier } = useMeetingLines(
    meeting.id,
    meeting.lineCount,
  );
  const heard = useMeetingLive(meeting.id, meeting.state === 'recording');
  const live = heard.filter((words) => stillOpen(words, lines));
  const liveText = live.map((words) => words.text).join('\n');
  const scroller = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLOListElement>(null);
  const [following, setFollowing] = useState(meeting.state === 'recording');
  const followNow = useRef(following);
  const anchor = useRef<{ firstSeq: number; height: number } | null>(null);
  const firstSeq = lines[0]?.seq;
  const lastSeq = lines.at(-1)?.seq;

  useLayoutEffect(() => {
    const element = scroller.current;
    if (!element) return;
    const pending = anchor.current;
    if (pending && firstSeq !== undefined && firstSeq < pending.firstSeq) {
      element.scrollTop += element.scrollHeight - pending.height;
      anchor.current = null;
      return;
    }
    if (following) element.scrollTop = element.scrollHeight;
  }, [firstSeq, lastSeq, liveText, following]);

  const shown = lines.length > 0 || live.length > 0;
  useEffect(() => {
    const element = scroller.current;
    const content = list.current;
    if (!shown || !element || !content || typeof ResizeObserver !== 'function') return;
    const observer = new ResizeObserver(() => {
      if (followNow.current && !anchor.current) element.scrollTop = element.scrollHeight;
    });
    observer.observe(content);
    return () => observer.disconnect();
  }, [shown]);

  function requestEarlier() {
    const element = scroller.current;
    if (!element || !hasEarlier || loadingEarlier) return;
    anchor.current = { firstSeq: firstSeq ?? 0, height: element.scrollHeight };
    void loadEarlier();
  }

  function onScroll(event: UIEvent<HTMLDivElement>) {
    const element = event.currentTarget;
    followNow.current =
      element.scrollHeight - element.scrollTop - element.clientHeight <= BOTTOM_SLACK_PX;
    setFollowing(followNow.current);
    if (element.scrollTop < TOP_TRIGGER_PX) requestEarlier();
  }

  function jumpToLive() {
    anchor.current = null;
    followNow.current = true;
    setFollowing(true);
    scroller.current?.focus({ preventScroll: true });
  }

  if (query.data === undefined) {
    return (
      <QueryWait query={query} what="the transcript">
        <Skeleton label="Loading the transcript" rows={5} />
      </QueryWait>
    );
  }
  if (!shown) {
    return (
      <p className="mt-transcript-empty spark-paper" role="status">
        {meeting.state === 'recording'
          ? 'Listening. Lines appear here as people speak.'
          : 'No speech was transcribed.'}
      </p>
    );
  }

  return (
    <div className="mt-transcript-frame">
      <div
        className="mt-transcript spark-paper"
        role="region"
        aria-label="Meeting transcript"
        tabIndex={0}
        ref={scroller}
        onScroll={onScroll}
      >
        {hasEarlier && (
          <button
            type="button"
            className="btn ghost sm mt-earlier"
            disabled={loadingEarlier}
            onClick={requestEarlier}
          >
            {loadingEarlier && <SpinnerIcon />}
            Load earlier lines
          </button>
        )}
        <ol className="mt-lines" aria-label="Transcript" ref={list}>
          {lines.map((line) => (
            <Line key={line.seq} line={line} />
          ))}
          {live.map((words) => (
            <Line key={words.speaker} line={words} live />
          ))}
        </ol>
      </div>
      {meeting.state === 'recording' && !following && (
        <button className="btn primary sm mt-jump" type="button" onClick={jumpToLive}>
          <ArrowDownIcon /> Jump to live
        </button>
      )}
    </div>
  );
}
