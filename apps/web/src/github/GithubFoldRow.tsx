import type { ReactNode } from 'react';
import type { GithubInboxItem } from '@spark-outpost/contracts';
import { Glyph } from '../tickets/ticket-icons.tsx';
import { ChevronIcon } from '../ui/icons.tsx';
import { ageLabel, foldCounts, isFresh } from './github-model.ts';

interface FoldRowProps {
  items: readonly GithubInboxItem[];
  label: ReactNode;
  meta?: ReactNode;
  kind: 'bots' | 'repo';
  expanded: boolean;
  now?: number;
  onToggle: () => void;
}

function newestUpdate(items: readonly GithubInboxItem[]): string {
  return items.reduce(
    (last, item) => (item.updatedAt > last ? item.updatedAt : last),
    items[0]!.updatedAt,
  );
}

function FoldRow({ items, label, meta, kind, expanded, now, onToggle }: FoldRowProps) {
  const { failing, conflicts } = foldCounts(items);
  const fresh = items.filter(isFresh).length;
  const newest = newestUpdate(items);
  return (
    <li className={`gh-row fold ${kind}`}>
      <button type="button" className="gh-main gh-cols" aria-expanded={expanded} onClick={onToggle}>
        <span className="gh-name">
          <ChevronIcon />
          <Glyph name={kind === 'bots' ? 'box' : 'repo'} size={14} />
          <span className="gh-fold-label">{label}</span>{' '}
          <span className="gh-n">{items.length}</span>
          <span className="sr-only"> pull requests</span>
          {fresh > 0 && (
            <span className="gh-fresh">
              <span className="sr-only">, </span>
              {fresh} new
            </span>
          )}
          {meta && <span className="gh-repo-name">{meta}</span>}
        </span>
        {failing > 0 ? (
          <span className="gh-col-checks gh-checks bad">
            <Glyph name="x-circle" size={14} />
            <span className="gh-word">{failing} failing</span>
          </span>
        ) : (
          <span className="gh-col-checks" />
        )}
        {conflicts > 0 ? (
          <span className="gh-col-status gh-status warn">
            <Glyph name="warn" size={14} />
            {conflicts === 1 ? '1 conflict' : `${conflicts} conflicts`}
          </span>
        ) : (
          <span className="gh-col-status" />
        )}
        <span className="gh-who">{kind === 'bots' ? 'Bots' : ''}</span>
        {now === undefined ? (
          <span className="gh-age" />
        ) : (
          <time className="gh-age" dateTime={newest}>
            {ageLabel(newest, now)}
          </time>
        )}
      </button>
    </li>
  );
}

interface RepoRowProps {
  repo: string;
  items: readonly GithubInboxItem[];
  expanded: boolean;
  onToggle: () => void;
}

export function RepoRow({ repo, items, expanded, onToggle }: RepoRowProps) {
  const slash = repo.indexOf('/');
  const label = (
    <span className="gh-repo">
      <span className="gh-owner">{repo.slice(0, slash + 1)}</span>
      {repo.slice(slash + 1)}
    </span>
  );
  return (
    <FoldRow items={items} label={label} kind="repo" expanded={expanded} onToggle={onToggle} />
  );
}

interface BotsRowProps {
  items: GithubInboxItem[];
  expanded: boolean;
  now: number;
  onToggle: () => void;
}

export function BotsRow({ items, expanded, now, onToggle }: BotsRowProps) {
  const repos = new Set(items.map((item) => item.repo)).size;
  return (
    <FoldRow
      items={items}
      label="Dependency updates"
      meta={repos === 1 ? '1 repository' : `${repos} repositories`}
      kind="bots"
      expanded={expanded}
      now={now}
      onToggle={onToggle}
    />
  );
}
