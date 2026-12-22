import './threads-pane.css';
import { useEffect, useId, useRef } from 'react';
import { STARTED_BY_YOU, shownChatTitle, type ThreadRow } from '@spark-outpost/contracts';
import { useOpenThread, useThreadOnScreen } from '../chat/split/open-thread.ts';
import { SettleButton } from '../chat/threads/SettleButton.tsx';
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
  settledFact,
  threadGroups,
  type ThreadGroup,
} from './threads-pane.ts';
import { useSkipCheck, useStartAnyway, useThreads } from './use-threads.ts';

interface RowProps {
  row: ThreadRow;
  modelName: ModelNamer;
  starting: boolean;
  onOpen: (threadId: string) => void;
  onSettlePress: (row: ThreadRow) => void;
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
  onOpen,
  onSettlePress,
  onStart,
  skipping,
  onSkipCheck,
}: RowProps) {
  const title = shownChatTitle(row.title);
  const placement = placementFact(row);
  const settled = settledFact(row.settled);
  const onScreen = useThreadOnScreen(row.id);
  const model = threadModelText(row.agent, modelName);
  return (
    <li className="scp-row" data-status={row.status} data-thread={row.id}>
      <div className="scp-head">
        <button
          type="button"
          className="scp-title"
          aria-current={onScreen ? 'true' : undefined}
          onClick={() => onOpen(row.id)}
        >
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
      {settled && <p className="scp-facts">{settled}</p>}
      {row.why && (
        <p className="scp-why">
          <span>{row.why}</span>
          {row.status === 'needs_you' && (
            <button
              type="button"
              className="scp-open"
              aria-label={`Open ${title}`}
              onClick={() => onOpen(row.id)}
            >
              Open ›
            </button>
          )}
        </p>
      )}
      <div className="scp-acts">
        {row.checkRunning && (
          <Button
            tone="line"
            small
            disabled={skipping}
            aria-label={`Skip check: ${title}`}
            onClick={() => onSkipCheck(row.id)}
          >
            Skip check
          </Button>
        )}
        {canStartAnyway(row) && (
          <Button
            tone="line"
            small
            disabled={starting}
            aria-label={`Start anyway: ${title}`}
            onClick={() => onStart(row.id)}
          >
            Start anyway
          </Button>
        )}
        <SettleButton
          row={row}
          className="btn sm ghost scp-settle"
          onPress={() => onSettlePress(row)}
        />
      </div>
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

function useFocusMovedRow(rows: readonly ThreadRow[]) {
  const paneRef = useRef<HTMLDivElement>(null);
  const pressed = useRef<{ id: string; settled: boolean } | null>(null);
  useEffect(() => {
    const before = pressed.current;
    const row = rows.find((each) => each.id === before?.id);
    if (!before || !row || Boolean(row.settled) === before.settled) return;
    pressed.current = null;
    if (document.activeElement !== document.body) return;
    paneRef.current?.querySelector<HTMLElement>(`[data-thread="${row.id}"] .scp-settle`)?.focus();
  }, [rows]);
  const onSettlePress = (row: ThreadRow) => {
    pressed.current = { id: row.id, settled: Boolean(row.settled) };
  };
  return { paneRef, onSettlePress };
}

const NO_ROWS: readonly ThreadRow[] = [];

interface ThreadsPaneProps {
  conversationId: string;
  open: boolean;
  onOpenChat: (conversationId: string) => void;
}

export function ThreadsPane({ conversationId, open, onOpenChat }: ThreadsPaneProps) {
  const threads = useThreads(conversationId, open);
  const start = useStartAnyway(conversationId);
  const skip = useSkipCheck(conversationId);
  const openThread = useOpenThread(conversationId, onOpenChat);
  const rows = threads.data ?? NO_ROWS;
  const { paneRef, onSettlePress } = useFocusMovedRow(rows);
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
    <div className="wsec scp" ref={paneRef}>
      {groups.length === 0 && <p className="wnote first">No threads are left in this chat.</p>}
      {groups.map((group) => (
        <Group
          key={group.status}
          group={group}
          modelName={modelName}
          starting={start.isPending}
          onOpen={openThread}
          onSettlePress={onSettlePress}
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
