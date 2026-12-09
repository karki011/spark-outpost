import { useId, useState } from 'react';
import type { GithubReviewLevel, GithubReviewSettings } from '@spark-outpost/contracts';
import { SettingRow } from '../settings/SettingRow.tsx';
import { FileIcon, FolderIcon, SearchIcon } from '../ui/icons.tsx';
import { ChoicePicker } from '../ui/ChoicePicker.tsx';
import { Segmented } from '../ui/Segmented.tsx';
import { filterRepoRows, type RepoLevelRow } from './auto-review-model.ts';

export const REPOSITORIES = 'Repositories';
export const ADDED_LATER = 'All other repositories';

export const LEVEL_CHOICES: { id: GithubReviewLevel; label: string }[] = [
  { id: 'off', label: 'Off' },
  { id: 'review', label: 'Review' },
  { id: 'comment', label: 'Comment' },
  { id: 'approve', label: 'Approve' },
];

const LEVEL_HINT =
  'Review keeps the result in Spark. Comment may also post a review comment and reply on its threads. Approve may also approve. The reviewer decides whether to post or approve; it never merges, pushes or requests changes.';

const SCROLL_AFTER = 12;

interface RepoLevelsProps {
  settings: GithubReviewSettings;
  rows: readonly RepoLevelRow[];
  onLevel: (repo: string, level: GithubReviewLevel) => void;
  onDefault: (level: GithubReviewLevel) => void;
}

function Reads({ linked }: { linked: boolean }) {
  const full = linked
    ? 'Linked project: the reviewer reads a full checkout'
    : 'Not linked: the reviewer reads the diff only';
  return (
    <span className="ar-reads" data-linked={linked || undefined} title={full}>
      {linked ? <FolderIcon /> : <FileIcon />}
      <span className="ar-reads-word">{linked ? 'Checkout' : 'Diff only'}</span>
    </span>
  );
}

function LevelPicker({
  name,
  value,
  onChange,
}: {
  name: string;
  value: GithubReviewLevel;
  onChange: (level: GithubReviewLevel) => void;
}) {
  const label = `Auto-review for ${name}`;
  const pick = (id: string) => onChange(id as GithubReviewLevel);
  return (
    <span className="ar-level" data-level={value}>
      <span className="ar-level-wide">
        <Segmented ariaLabel={label} options={LEVEL_CHOICES} value={value} onChange={pick} />
      </span>
      <span className="ar-level-narrow">
        <ChoicePicker label={label} choices={LEVEL_CHOICES} value={value} onChange={pick} />
      </span>
    </span>
  );
}

export function RepoLevels({ settings, rows, onLevel, onDefault }: RepoLevelsProps) {
  const hintId = useId();
  const [query, setQuery] = useState('');
  const shown = filterRepoRows(rows, query);
  return (
    <SettingRow label={REPOSITORIES} hint={LEVEL_HINT} hintId={hintId}>
      <div className="ar-repos">
        {(rows.length > SCROLL_AFTER || query !== '') && (
          <label className="ar-find">
            <SearchIcon />
            <input
              type="search"
              value={query}
              aria-label="Filter repositories"
              placeholder="Filter repositories"
              onChange={(event) => setQuery(event.target.value)}
            />
          </label>
        )}
        <ul
          className="ar-repo-list"
          data-scroll={rows.length > SCROLL_AFTER || undefined}
          aria-describedby={hintId}
        >
          {shown.map((row) => (
            <li key={row.repo} className="ar-repo">
              <span className="ar-repo-name" title={row.repo}>
                {row.repo}
              </span>
              <Reads linked={row.linked} />
              <LevelPicker
                name={row.repo}
                value={row.level}
                onChange={(level) => onLevel(row.repo, level)}
              />
            </li>
          ))}
          {shown.length === 0 && (
            <li className="ar-repo-empty">
              {query ? 'No repository matches.' : 'No repositories yet.'}
            </li>
          )}
        </ul>
        <div className="ar-repo ar-repo-default">
          <span className="ar-repo-name">{ADDED_LATER}</span>
          <span className="ar-reads" />
          <LevelPicker name={ADDED_LATER} value={settings.defaultLevel} onChange={onDefault} />
        </div>
      </div>
    </SettingRow>
  );
}
