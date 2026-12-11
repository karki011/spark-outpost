import './threads.css';
import { createContext, useContext } from 'react';
import { startedThreadsLine, type ThreadsStart } from '@spark-outpost/contracts';
import { BranchIcon } from '../../ui/icons.tsx';

export const OpenThreadsContext = createContext<(() => void) | null>(null);

function startedText(start: ThreadsStart): string | null {
  if (start.threads.length === 0) return null;
  return startedThreadsLine(start.threads.map((chat) => chat.title));
}

function heldText(start: ThreadsStart): string | null {
  const held = start.threads.filter((chat) => chat.held);
  if (held.length === 0) return null;
  return `Held until what they wait for has reported: ${held.map((chat) => chat.title).join(', ')}`;
}

interface StartedLinesProps {
  starts: readonly ThreadsStart[] | undefined;
  runIds: readonly string[];
}

export function StartedLines({ starts, runIds }: StartedLinesProps) {
  const openThreads = useContext(OpenThreadsContext);
  const shown = (starts ?? []).filter((start) => runIds.includes(start.runId));
  return shown.map((start, index) => {
    const text = startedText(start);
    const held = heldText(start);
    return (
      <div key={`${start.runId}:${index}`} className="sc-started">
        {text && (
          <p className="sc-started-line">
            <BranchIcon />
            <span>{text}</span>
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
          </p>
        )}
        {held && <p className="sc-started-note">{held}</p>}
        {start.notStarted.map((piece) => (
          <p key={piece.title} className="sc-started-note" role="status">
            Not started: {piece.title}. {piece.reason}
          </p>
        ))}
      </div>
    );
  });
}
