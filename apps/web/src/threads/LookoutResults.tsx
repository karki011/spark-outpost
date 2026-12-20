import { useState } from 'react';
import { shownChatTitle, type CampThreadRow } from '@spark-outpost/contracts';
import { useAttentionItems } from '../attention/use-attention.ts';
import { CheckIcon, ChevronIcon, PullRequestIcon, WarnIcon } from '../ui/icons.tsx';
import { lookoutResults } from './lookout-results.ts';

const PREVIEW_COUNT = 3;

export function LookoutResults({
  rows,
  onOpenChat,
}: {
  rows: readonly CampThreadRow[];
  onOpenChat: (id: string) => void;
}) {
  const { items } = useAttentionItems();
  const [expanded, setExpanded] = useState(false);
  const results = lookoutResults(rows, items);
  if (!results.length) return null;
  return (
    <section className="at-results" aria-label="New results">
      <div className="at-results-head">
        <h2>New results · {results.length}</h2>
        {results.length > PREVIEW_COUNT && (
          <button
            type="button"
            className="btn ghost xs"
            aria-expanded={expanded}
            onClick={() => setExpanded(!expanded)}
          >
            {expanded ? 'Show fewer' : 'Show all'}
          </button>
        )}
      </div>
      {results.slice(0, expanded ? results.length : PREVIEW_COUNT).map(({ chat, kind, label }) => (
        <button
          type="button"
          key={chat.id}
          className="btn ghost at-result"
          data-kind={kind}
          onClick={() => onOpenChat(chat.id)}
        >
          {kind === 'run-failed' ? (
            <WarnIcon />
          ) : kind === 'pr-check' || kind === 'pr-clean' ? (
            <PullRequestIcon />
          ) : (
            <CheckIcon />
          )}
          <span className="at-result-name">{shownChatTitle(chat.title)}</span>
          <span className="at-result-label">{label}</span>
          <ChevronIcon />
        </button>
      ))}
    </section>
  );
}
