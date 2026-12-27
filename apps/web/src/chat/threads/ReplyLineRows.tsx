import './threads.css';
import { providerName, DELEGATION_TIER_LABELS } from '@spark-outpost/contracts';
import { useTooltip } from '../../ui/Tooltip.tsx';
import { useContext } from 'react';
import { ThreadStatusWord } from '../../conversations/ThreadStatusWord.tsx';
import { pullRequestFact } from '../../tasks/threads-pane.ts';
import { useOpenThread, useThreadOnScreen } from '../split/open-thread.ts';
import { heldLine, type ReplyThread, type StartedThread } from './reply-threads.ts';
import { SettleButton } from './SettleButton.tsx';
import { OpenThreadsContext } from './threads-tab-context.ts';

interface RowProps {
  thread: ReplyThread;
  gone: boolean;
  onOpen: (threadId: string) => void;
}

function Row({ thread: { id, title, row }, gone, onOpen }: RowProps) {
  const onScreen = useThreadOnScreen(id);
  const pull = row?.pullRequest;
  const route = row?.startedWith.routing;
  const detail =
    route && row
      ? [
          providerName(row.startedWith.provider),
          row.ranModel ?? row.startedWith.model,
          DELEGATION_TIER_LABELS[route.tier],
        ]
          .filter(Boolean)
          .join(' · ')
      : null;
  const { triggerProps, tooltip } = useTooltip(route?.reason ?? '');
  if (gone) {
    return (
      <li className="trl-row">
        <span className="trl-gone">{title}</span>
      </li>
    );
  }
  return (
    <li className="trl-row" data-on-screen={onScreen}>
      <button
        type="button"
        className="trl-open"
        {...(route ? triggerProps : {})}
        aria-current={onScreen ? 'true' : undefined}
        onClick={() => onOpen(id)}
      >
        <span className="trl-mark" data-status={row?.status} aria-hidden="true" />
        <span className="trl-assignment">
          <span className="trl-title">{title}</span>
          {detail && <small>{detail}</small>}
        </span>
        {row && <ThreadStatusWord status={row.status} />}
      </button>
      {route && tooltip}
      {pull && (
        <a
          className="trl-pr"
          href={pull.url}
          target="_blank"
          rel="noreferrer"
          aria-label={`PR #${pull.number}, ${pullRequestFact(pull)}`}
        >
          PR #{pull.number}
        </a>
      )}
      {row && <SettleButton row={row} className="btn xs ghost" />}
    </li>
  );
}

interface ReplyLineRowsProps {
  parentId: string;
  started: readonly StartedThread[];
  threads: readonly ReplyThread[];
  goneIds: readonly string[];
  onOpenChat: (conversationId: string) => void;
}

export function ReplyLineRows({
  parentId,
  started,
  threads,
  goneIds,
  onOpenChat,
}: ReplyLineRowsProps) {
  const openThread = useOpenThread(parentId, onOpenChat);
  const openThreads = useContext(OpenThreadsContext);
  const held = heldLine(started, threads);
  return (
    <>
      <ul className="trl-rows" aria-label="Threads started here">
        {threads.map((thread) => (
          <Row
            key={thread.id}
            thread={thread}
            gone={goneIds.includes(thread.id)}
            onOpen={openThread}
          />
        ))}
      </ul>
      {held && <p className="trl-note">{held}</p>}
      {openThreads && (
        <button
          type="button"
          className="sc-link"
          aria-label="Open the Threads tab"
          onClick={openThreads}
        >
          Threads ›
        </button>
      )}
    </>
  );
}
