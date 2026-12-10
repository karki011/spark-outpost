import type { GithubInboxItem } from '@spark-outpost/contracts';
import { ageLabel, fullDate } from './github-model.ts';
import { Highlight } from './Highlight.tsx';
import { rowSignals } from './row-status.ts';

interface FactsProps {
  item: GithubInboxItem;
  showRepo: boolean;
  now: number;
  terms: readonly string[];
}

export function Signal({ tone, text }: { tone: 'bad' | 'warn'; text: string }) {
  return (
    <span className={`gh-meta-item gh-signal ${tone}`}>
      <i className="gh-signal-dot" aria-hidden="true" />
      {text}
    </span>
  );
}

export function RowFacts({ item, showRepo, now, terms }: FactsProps) {
  const repoName = item.repo.slice(item.repo.indexOf('/') + 1);
  return (
    <span className="gh-meta-item gh-facts-run">
      <span className="gh-num">
        <Highlight text={`#${item.number}`} terms={terms} />
      </span>
      {showRepo && (
        <>
          {' · '}
          <span className="gh-repo-name" title={item.repo}>
            <Highlight text={repoName} terms={terms} />
          </span>
        </>
      )}
      {' · '}
      <time
        className="gh-age"
        dateTime={item.updatedAt}
        title={`Updated ${fullDate(item.updatedAt)}`}
      >
        {ageLabel(item.updatedAt, now)}
      </time>
    </span>
  );
}

export function RowSignals({ item }: { item: GithubInboxItem }) {
  const { attention, quiet } = rowSignals(item);
  return (
    <>
      {attention && <Signal tone={attention.tone} text={attention.text} />}
      {quiet.map((word) => (
        <span key={word} className="gh-meta-item gh-calm-word">
          {word}
        </span>
      ))}
    </>
  );
}

export function RowExtras({ item, terms }: { item: GithubInboxItem; terms: readonly string[] }) {
  const labels = item.labels.length;
  if (!item.ticket && labels === 0) return null;
  const count = labels === 1 ? '1 label' : `${labels} labels`;
  return (
    <span
      className="gh-meta-item gh-extras"
      title={item.labels.map((label) => label.name).join(', ')}
    >
      {item.ticket && <Highlight text={item.ticket.key} terms={terms} />}
      {item.ticket && labels > 0 && ' · '}
      {labels > 0 && count}
    </span>
  );
}
