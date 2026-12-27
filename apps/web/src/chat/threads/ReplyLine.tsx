import './reply-line.css';
import { Fragment, useId, useState } from 'react';
import { liveThreadCounts } from '@spark-outpost/contracts';
import { ThreadStatusWord } from '../../conversations/ThreadStatusWord.tsx';
import { FoldButton } from '../../ui/FoldButton.tsx';
import { usePaneId } from '../split/chat-pane.ts';
import { ReplyLineRows } from './ReplyLineRows.tsx';
import type { ReplyThread, StartedThread } from './reply-threads.ts';
import { useReplyThreads } from './use-reply-threads.ts';

const MARKS_SHOWN = 5;

function Marks({ threads }: { threads: readonly ReplyThread[] }) {
  return (
    <span className="trl-marks" aria-hidden="true">
      {threads.slice(0, MARKS_SHOWN).map((thread) => (
        <span key={thread.id} className="trl-mark" data-status={thread.row?.status} />
      ))}
    </span>
  );
}

function OneThread({ thread }: { thread: ReplyThread }) {
  const pull = thread.row?.pullRequest;
  return (
    <>
      <span className="trl-title">{thread.title}</span>
      {thread.row && (
        <>
          {' · '}
          <ThreadStatusWord status={thread.row.status} />
        </>
      )}
      {pull && ` · PR #${pull.number}`}
    </>
  );
}

function Counts({ threads }: { threads: readonly ReplyThread[] }) {
  const counts = liveThreadCounts(threads.flatMap(({ row }) => (row ? [row.status] : [])));
  return counts.map((count, index) => (
    <Fragment key={count.status}>
      {index > 0 && ' · '}
      <span className="trl-count" data-status={count.status}>
        {count.text}
      </span>
    </Fragment>
  ));
}

interface ReplyLineProps {
  parentId: string;
  threads: readonly StartedThread[];
  onOpenChat: (conversationId: string) => void;
}

export function ReplyLine({ parentId, threads: started, onOpenChat }: ReplyLineProps) {
  const [override, setOpen] = useState<{ active: boolean; open: boolean } | null>(null);
  const listId = usePaneId(useId());
  const { threads, goneIds } = useReplyThreads(parentId, started);
  const [only] = threads;
  const active = threads.some(({ row }) => row?.startedWith.routing && row.status === 'working');
  const open = override?.active === active ? override.open : active;
  return (
    <>
      <FoldButton
        open={open}
        controls={listId}
        className="trl-line"
        onToggle={() => setOpen({ active, open: !open })}
      >
        <Marks threads={threads} />
        <span className="trl-text">
          <b>{threads.length === 1 ? '1 thread' : `${threads.length} threads`}</b>{' '}
          {threads.length === 1 && only ? (
            <OneThread thread={only} />
          ) : (
            <Counts threads={threads} />
          )}
        </span>
      </FoldButton>
      {open && (
        <div id={listId} className="trl-fold">
          <ReplyLineRows
            parentId={parentId}
            started={started}
            threads={threads}
            goneIds={goneIds}
            onOpenChat={onOpenChat}
          />
        </div>
      )}
    </>
  );
}
