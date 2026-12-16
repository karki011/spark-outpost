import { useId, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  GITHUB_REVIEW_ON_LIMIT,
  REVIEW_ON_LIMIT_LINE,
  type GithubReviewRepo,
  type GithubReviewSettings,
} from '@spark-outpost/contracts';
import './review-repos.css';
import { ChoicePicker } from '../ui/ChoicePicker.tsx';
import { Glyph } from '../tickets/ticket-icons.tsx';
import { FolderIcon, PlusIcon, XIcon } from '../ui/icons.tsx';
import { Switch } from '../ui/Switch.tsx';
import {
  canSwitchOn,
  checkoutWord,
  onCount,
  repoParts,
  repoToAdd,
  visibleRepos,
  type SettingsChange,
} from './review-settings-model.ts';

interface ReviewReposProps {
  settings: GithubReviewSettings;
  describedBy: string;
  onChange: (change: SettingsChange) => void;
}

interface RepoRowProps {
  entry: GithubReviewRepo;
  full: boolean;
  onChange: (change: SettingsChange) => void;
}

function RepoRow({ entry, full, onChange }: RepoRowProps) {
  const { owner, name } = repoParts(entry.repo);
  const camp = entry.camp !== null;
  return (
    <li className="rv-repo">
      <Glyph name="repo" size={14} />
      <div className="rv-repo-text">
        <div className="rv-repo-name" title={entry.repo}>
          <span>{owner}</span>
          {name}
        </div>
        <div className="rv-repo-how">
          {camp ? `${entry.camp} camp` : 'No camp'} ·{' '}
          {camp ? <FolderIcon /> : <Glyph name="list" size={13} />}
          {checkoutWord(entry)}
        </div>
      </div>
      {!camp && (
        <button
          type="button"
          className="icon-btn"
          aria-label={`Remove ${name}`}
          title={`Remove ${name}`}
          onClick={() => onChange({ remove: entry.repo })}
        >
          <XIcon />
        </button>
      )}
      <Switch
        label={`Review ${name} automatically`}
        size="sm"
        checked={entry.on}
        disabled={!entry.on && full}
        onChange={(on) => onChange({ repo: entry.repo, on })}
      />
    </li>
  );
}

interface AddRepositoryProps {
  settings: GithubReviewSettings;
  onAdd: (repo: string) => void;
}

export function AddRepository({ settings, onAdd }: AddRepositoryProps) {
  const inputId = useId();
  const errorId = useId();
  const buttonRef = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const [error, setError] = useState<string | null>(null);

  const close = () => {
    setOpen(false);
    setText('');
    setError(null);
    requestAnimationFrame(() => buttonRef.current?.focus());
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const result = repoToAdd(text, settings);
    if ('error' in result) {
      setError(result.error);
      return;
    }
    onAdd(result.repo);
    close();
  };

  if (!open) {
    return (
      <button ref={buttonRef} type="button" className="btn line sm" onClick={() => setOpen(true)}>
        <PlusIcon />
        Add repository…
      </button>
    );
  }
  return (
    <form className="rv-add" onSubmit={submit}>
      <label className="sr-only" htmlFor={inputId}>
        Repository, as owner/name
      </label>
      <input
        id={inputId}
        className="inp"
        autoFocus
        placeholder="owner/name"
        value={text}
        aria-invalid={error !== null}
        aria-describedby={error ? errorId : undefined}
        onChange={(event) => {
          setText(event.target.value);
          setError(null);
        }}
        onKeyDown={(event) => {
          if (event.key !== 'Escape') return;
          event.preventDefault();
          event.stopPropagation();
          close();
        }}
      />
      <button type="submit" className="btn primary sm" disabled={text.trim() === ''}>
        Add
      </button>
      <button type="button" className="btn line sm" onClick={close}>
        Cancel
      </button>
      {error && (
        <p id={errorId} className="rv-error" role="alert">
          {error}
        </p>
      )}
    </form>
  );
}

const filterChoices = [
  { id: 'all', label: 'All' },
  { id: 'enabled', label: 'Enabled' },
  { id: 'disabled', label: 'Disabled' },
];

export function ReviewRepos({ settings, describedBy, onChange }: ReviewReposProps) {
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState('all');
  const [initiallyOn] = useState(
    () => new Set(settings.repos.filter((entry) => entry.on).map((entry) => entry.repo)),
  );
  const toolbar = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const full = !canSwitchOn(settings);
  const shown = useMemo(
    () => visibleRepos(settings.repos, initiallyOn, search, filter),
    [settings.repos, initiallyOn, search, filter],
  );
  function resetScroll() {
    if (
      box.current &&
      toolbar.current &&
      box.current.getBoundingClientRect().top < toolbar.current.getBoundingClientRect().top
    ) {
      box.current.scrollIntoView({ block: 'start' });
    }
  }

  return (
    <div
      className="rv-wide rv-repos-box"
      data-filtering={!!search || filter !== 'all' || undefined}
      ref={box}
      aria-describedby={describedBy}
    >
      <div ref={toolbar} className="rv-repo-tools">
        <div className="rv-repo-actions">
          <p className="rv-repos-count">
            {onCount(settings)} of {GITHUB_REVIEW_ON_LIMIT} on
          </p>
          <AddRepository
            settings={settings}
            onAdd={(repo) => {
              setFilter('all');
              setSearch(repo);
              onChange({ add: repo });
              resetScroll();
            }}
          />
        </div>
        {settings.repos.length > 0 && (
          <>
            <div className="rv-repo-search">
              <input
                type="search"
                className="inp"
                placeholder="Search owner or repository"
                aria-label="Search owner or repository"
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  resetScroll();
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Escape' && search) {
                    e.stopPropagation();
                    e.preventDefault();
                    setSearch('');
                    resetScroll();
                  }
                }}
              />
              <ChoicePicker
                label="Filter repositories"
                choices={filterChoices}
                showNote={false}
                value={filter}
                onChange={(id) => {
                  setFilter(id);
                  resetScroll();
                }}
              />
            </div>
            <div className="rv-repo-results" role="status">
              <span>
                {full
                  ? REVIEW_ON_LIMIT_LINE
                  : settings.autoReview
                    ? 'Enabled first'
                    : 'Automatic reviews off'}
              </span>
              <span>{shown.length} shown</span>
            </div>
          </>
        )}
      </div>
      {shown.length > 0 ? (
        <ul className="rv-repos" aria-label="Review repositories">
          {shown.map((entry) => (
            <RepoRow
              key={entry.repo}
              entry={entry}
              full={full}
              onChange={(change) => {
                if ('remove' in change && search === change.remove) setSearch('');
                onChange(change);
              }}
            />
          ))}
        </ul>
      ) : (
        <p className="rv-note">
          {settings.repos.length
            ? 'No matching repositories.'
            : 'No repositories yet. Add a camp or a repository.'}
        </p>
      )}
    </div>
  );
}
