import { useId, useState } from 'react';
import type { Compaction, Continuation } from '@spark-outpost/contracts';
import { Markdown } from '../markdown/Markdown.tsx';
import { compactionTitle, tokensLine } from './compaction-text.ts';
import { DividerLine } from './DividerLine.tsx';

interface CompactionDividerProps {
  compaction: Compaction;
  initiallyOpen?: boolean;
  onOpenChat: (conversationId: string) => void;
}

export function CompactionDivider(props: CompactionDividerProps) {
  return <SummaryDivider key={props.compaction.id} {...props} />;
}

function SummaryDivider({ compaction, onOpenChat, initiallyOpen = false }: CompactionDividerProps) {
  const [open, setOpen] = useState(initiallyOpen);
  const summaryId = useId();
  const tokens = tokensLine(compaction);
  const from = compaction.fromConversationId;
  return (
    <div className="compact-divider" role="group" aria-label={compactionTitle(compaction)}>
      <DividerLine>
        <b>{compactionTitle(compaction)}</b>
        {tokens && <span className="compact-tokens">{tokens}</span>}
      </DividerLine>
      <div className="compact-acts">
        {compaction.summary && (
          <button
            type="button"
            className="btn ghost sm"
            aria-expanded={open}
            aria-controls={summaryId}
            onClick={() => setOpen((shown) => !shown)}
          >
            {open ? 'Hide summary' : 'View summary'}
          </button>
        )}
        {from && (
          <button type="button" className="btn ghost sm" onClick={() => onOpenChat(from)}>
            Open the earlier chat
          </button>
        )}
      </div>
      {compaction.summary && (
        <div id={summaryId} className="compact-summary" hidden={!open}>
          {open && <Markdown text={compaction.summary} />}
        </div>
      )}
    </div>
  );
}

interface ContinuedDividerProps {
  continuation: Continuation;
  onOpenChat: (conversationId: string) => void;
}

export function ContinuedDivider({ continuation, onOpenChat }: ContinuedDividerProps) {
  return (
    <div className="compact-divider" role="group" aria-label="Continued in a fresh chat">
      <DividerLine>
        <b>Continued in a fresh chat</b>
        <span className="compact-tokens">{continuation.title}</span>
      </DividerLine>
      <div className="compact-acts">
        <button
          type="button"
          className="btn ghost sm"
          onClick={() => onOpenChat(continuation.conversationId)}
        >
          Open the fresh chat
        </button>
      </div>
    </div>
  );
}
