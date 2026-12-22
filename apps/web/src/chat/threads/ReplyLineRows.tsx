import './threads.css';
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
        aria-current={onScreen ? 'true' : undefined}
        onClick={() => onOpen(id)}
      >
        <span className="trl-mark" data-status={row?.status} aria-hidden="true" />
        <span className="trl-title">{title}</span>
        {row && <ThreadStatusWord status={row.status} />}
      </button>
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
  listLoaded: boolean;
  onOpenChat: (conversationId: string) => void;
}

export function ReplyLineRows({
  parentId,
  started,
  threads,
  listLoaded,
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
            gone={listLoaded && thread.row === null}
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
