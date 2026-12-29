import '../threads/reply-line.css';
import '../threads/threads.css';
import { useContext } from 'react';
import type { ConversationDetail, ThreadRow } from '@spark-outpost/contracts';
import { ThreadStatusWord } from '../../conversations/ThreadStatusWord.tsx';
import { useThreads } from '../../tasks/use-threads.ts';
import { useOpenThread } from '../split/open-thread.ts';
import { ThreadMarks } from '../threads/ReplyLine.tsx';
import { OpenThreadsContext } from '../threads/threads-tab-context.ts';
import { useFocusLoss } from './band-focus.ts';
import {
  bandThreads,
  mayHaveThreads,
  needsCount,
  needsNamed,
  NO_BAND_THREADS,
  readyText,
  threadAction,
  threadsGoingText,
  threadsText,
  threadTitle,
  type BandThreads,
} from './band-threads.ts';

export function useBandThreads(detail: ConversationDetail): BandThreads {
  const rows = useThreads(detail.conversation.id, mayHaveThreads(detail)).data;
  return rows ? bandThreads(rows) : NO_BAND_THREADS;
}

function Need({ text }: { text: string | null }) {
  if (!text) return null;
  return (
    <>
      {' · '}
      <span className="nb-need">{text}</span>
    </>
  );
}

interface SummaryProps {
  live: readonly ThreadRow[];
  alone: boolean;
  open: boolean;
}

export function ThreadsSummary({ live, alone, open }: SummaryProps) {
  const [only] = live;
  if (!alone) {
    return (
      <span className="nb-threads">
        <ThreadMarks marks={live} />
        <span className="nb-threads-text">
          {threadsText(live.length)}
          <Need text={needsCount(live)} />
        </span>
      </span>
    );
  }
  return (
    <>
      <ThreadMarks marks={live} />
      {live.length === 1 && only && !open ? (
        <span className="nb-text" title={threadTitle(only)}>
          <b>{threadTitle(only)}</b>
          {' · '}
          <ThreadStatusWord status={only.status} />
        </span>
      ) : (
        <span className="nb-text">
          <b>{threadsGoingText(live.length)}</b>
          <Need text={needsNamed(live)} />
        </span>
      )}
    </>
  );
}

interface ThreadLineProps {
  row: ThreadRow;
  onOpen: (threadId: string) => void;
  onFocusLost: () => void;
}

function ThreadLine({ row, onOpen, onFocusLost }: ThreadLineProps) {
  const button = useFocusLoss(onFocusLost);
  const title = threadTitle(row);
  const action = threadAction(row.status);
  return (
    <li className="nb-row" data-kind="thread">
      <span className="trl-mark" data-status={row.status} aria-hidden="true" />
      <span className="nb-text" title={row.why ? `${title} · ${row.why}` : title}>
        <b>{title}</b>
        {' · '}
        <ThreadStatusWord status={row.status} />
        {row.why && <span className="nb-detail"> · {row.why}</span>}
      </span>
      <button
        ref={button}
        type="button"
        className={
          action === 'Answer' ? 'btn line xs nb-thread-open' : 'btn ghost xs nb-thread-open'
        }
        aria-label={`${action}: ${title}`}
        onClick={() => onOpen(row.id)}
      >
        {action}
      </button>
    </li>
  );
}

interface ThreadRowsProps {
  parentId: string;
  threads: BandThreads;
  onOpenChat: (conversationId: string) => void;
  onFocusLost: () => void;
}

function ThreadsTabLink({ open, onFocusLost }: { open: () => void; onFocusLost: () => void }) {
  const button = useFocusLoss(onFocusLost);
  return (
    <button
      ref={button}
      type="button"
      className="sc-link"
      aria-label="Open the Threads tab"
      onClick={open}
    >
      Threads tab ›
    </button>
  );
}

export function ThreadRows({ parentId, threads, onOpenChat, onFocusLost }: ThreadRowsProps) {
  const openThread = useOpenThread(parentId, onOpenChat);
  const openThreadsTab = useContext(OpenThreadsContext);
  return (
    <>
      <ul className="nb-rows" aria-label="Live threads">
        {threads.live.map((row) => (
          <ThreadLine key={row.id} row={row} onOpen={openThread} onFocusLost={onFocusLost} />
        ))}
      </ul>
      {threads.ready > 0 && (
        <p className="nb-ready">
          <span>{readyText(threads.ready)}</span>
          {openThreadsTab && (
            <>
              {' · '}
              <ThreadsTabLink open={openThreadsTab} onFocusLost={onFocusLost} />
            </>
          )}
        </p>
      )}
    </>
  );
}
