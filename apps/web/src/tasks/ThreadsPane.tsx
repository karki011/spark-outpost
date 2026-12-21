import './threads-pane.css';
import { useId } from 'react';
import { STARTED_BY_YOU, shownChatTitle, type ThreadRow } from '@spark-outpost/contracts';
import { ThreadStatusWord } from '../conversations/ThreadStatusWord.tsx';
import { Button } from '../ui/Button.tsx';
import { QueryWait } from '../ui/loading/QueryWait.tsx';
import { Skeleton } from '../ui/loading/Skeleton.tsx';
import { threadModelText } from '../threads/all-threads-model.ts';
import { useModelNamer, type ModelNamer } from './model-names.ts';
import {
  THREADS_FOOTER,
  canStartAnyway,
  placementFact,
  pullRequestFact,
  threadGroups,
  type ThreadGroup,
} from './threads-pane.ts';
import { useSkipCheck, useStartAnyway, useThreads } from './use-threads.ts';

interface RowProps {
  row: ThreadRow;
  modelName: ModelNamer;
  starting: boolean;
  onOpenChat: (conversationId: string) => void;
  onStart: (threadChatId: string) => void;
  skipping: boolean;
  onSkipCheck: (threadChatId: string) => void;
}

function PullRequestFact({ row }: { row: ThreadRow }) {
  const pull = row.pullRequest;
  if (!pull) return <span>{pullRequestFact(null)}</span>;
  return (
    <span>
      <a
        href={pull.url}
        target="_blank"
        rel="noreferrer"
        aria-label={`Pull request ${pull.number}`}
      >
        #{pull.number}
      </a>{' '}
      · {pullRequestFact(pull)}
    </span>
  );
}

function ThreadCard({
  row,
  modelName,
  starting,
  onOpenChat,
  onStart,
  skipping,
  onSkipCheck,
}: RowProps) {
  const title = shownChatTitle(row.title);
  const placement = placementFact(row);
  const model = threadModelText(row.agent, modelName);
  return (
    <li className="scp-row" data-status={row.status}>
      <div className="scp-head">
        <button type="button" className="scp-title" onClick={() => onOpenChat(row.id)}>
          {title}
        </button>
        <ThreadStatusWord status={row.status} />
      </div>
      <p className="scp-facts">
        {row.branch && (
          <>
            <code>{row.branch}</code>
            <span aria-hidden="true"> · </span>
          </>
        )}
        <PullRequestFact row={row} />
        {placement && <span> · {placement}</span>}
        <span> · {model}</span>
      </p>
      <p className="scp-facts">{row.startedByYou ? STARTED_BY_YOU : 'Started by this chat'}</p>
      {row.why && (
        <p className="scp-why">
          <span>{row.why}</span>
          {row.status === 'needs_you' && (
            <button
              type="button"
              className="scp-open"
              aria-label={`Open ${title}`}
              onClick={() => onOpenChat(row.id)}
            >
              Open ›
            </button>
          )}
        </p>
      )}
      {row.checkRunning && (
        <div className="scp-acts">
          <Button
            tone="line"
            small
            disabled={skipping}
            aria-label={`Skip check: ${title}`}
            onClick={() => onSkipCheck(row.id)}
          >
            Skip check
          </Button>
        </div>
      )}
      {canStartAnyway(row) && (
        <div className="scp-acts">
          <Button
            tone="line"
            small
            disabled={starting}
            aria-label={`Start anyway: ${title}`}
            onClick={() => onStart(row.id)}
          >
            Start anyway
          </Button>
        </div>
      )}
    </li>
  );
}

interface GroupProps extends Omit<RowProps, 'row'> {
  group: ThreadGroup;
}

function Group({ group, ...rest }: GroupProps) {
  const headingId = useId();
  return (
    <section className="scp-group" aria-labelledby={headingId}>
      <h3 id={headingId} className="section-label">
        {group.label} <span aria-hidden="true">· </span>
        {group.rows.length}
      </h3>
      <ul>
        {group.rows.map((row) => (
          <ThreadCard key={row.id} row={row} {...rest} />
        ))}
      </ul>
    </section>
  );
}

interface ThreadsPaneProps {
  conversationId: string;
  open: boolean;
  onOpenChat: (conversationId: string) => void;
}

export function ThreadsPane({ conversationId, open, onOpenChat }: ThreadsPaneProps) {
  const threads = useThreads(conversationId, open);
  const start = useStartAnyway(conversationId);
  const skip = useSkipCheck(conversationId);
  const rows = threads.data ?? [];
  const modelName = useModelNamer(
    rows.flatMap((row) => (row.agent.provider ? [row.agent.provider] : [])),
  );
  if (!threads.data) {
    return (
      <div className="wsec">
        <QueryWait query={threads} what="the threads">
          <Skeleton label="Opening Threads" shape="cards" />
        </QueryWait>
      </div>
    );
  }
  const groups = threadGroups(rows).filter((group) => group.rows.length > 0);
  return (
    <div className="wsec scp">
      {groups.length === 0 && <p className="wnote first">No threads are left in this chat.</p>}
      {groups.map((group) => (
        <Group
          key={group.status}
          group={group}
          modelName={modelName}
          starting={start.isPending}
          onOpenChat={onOpenChat}
          onStart={(id) => {
            skip.reset();
            start.mutate(id);
          }}
          skipping={skip.isPending}
          onSkipCheck={(id) => {
            start.reset();
            skip.mutate(id);
          }}
        />
      ))}
      {(start.error ?? skip.error) && (
        <p className="wnote bad" role="alert">
          {(start.error ?? skip.error)?.message}
        </p>
      )}
      <p className="wnote">{THREADS_FOOTER}</p>
    </div>
  );
}
