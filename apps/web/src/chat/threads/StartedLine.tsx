import type { ThreadsStart } from '@spark-outpost/contracts';
import { ReplyLine } from './ReplyLine.tsx';
import type { StartedThread } from './reply-threads.ts';

function eachOnce(starts: readonly ThreadsStart[]): StartedThread[] {
  const byId = new Map(
    starts.flatMap((start) => start.threads.map((thread) => [thread.id, thread] as const)),
  );
  return [...byId.values()];
}

interface StartedLinesProps {
  parentId: string;
  starts: readonly ThreadsStart[] | undefined;
  runIds: readonly string[];
  onOpenChat: (conversationId: string) => void;
}

export function StartedLines({ parentId, starts, runIds, onOpenChat }: StartedLinesProps) {
  const shown = (starts ?? []).filter((start) => runIds.includes(start.runId));
  if (shown.length === 0) return null;
  const threads = eachOnce(shown);
  const notStarted = shown.flatMap((start) => start.notStarted);
  return (
    <div className="trl">
      {threads.length > 0 && (
        <ReplyLine parentId={parentId} threads={threads} onOpenChat={onOpenChat} />
      )}
      {notStarted.map((piece, index) => (
        <p key={`${index}:${piece.title}`} className="trl-note" role="status">
          Not started: {piece.title}. {piece.reason}
        </p>
      ))}
    </div>
  );
}
