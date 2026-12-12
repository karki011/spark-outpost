import { useId, useRef, useState, type FormEvent } from 'react';
import {
  GITHUB_REVIEW_ON_LIMIT,
  REVIEW_ON_LIMIT_LINE,
  type GithubReviewRepo,
  type GithubReviewSettings,
} from '@spark-outpost/contracts';
import { Glyph } from '../tickets/ticket-icons.tsx';
import { FolderIcon, PlusIcon, XIcon } from '../ui/icons.tsx';
import { Switch } from '../ui/Switch.tsx';
import {
  campRepos,
  canSwitchOn,
  checkoutWord,
  onCount,
  otherRepos,
  repoParts,
  repoToAdd,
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
        <div className="rv-repo-name">
          <span>{owner}</span>
          {name}
        </div>
        <div className="rv-repo-how">
          {camp ? `${entry.camp} camp` : 'No camp'} ·{' '}
          {camp ? <FolderIcon /> : <Glyph name="list" size={13} />}
          {checkoutWord(entry)}
        </div>
      </div>
      <Switch
        label={`Review ${name} automatically`}
        size="sm"
        checked={entry.on}
        disabled={!entry.on && full}
        onChange={(on) => onChange({ repo: entry.repo, on })}
      />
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

export function ReviewRepos({ settings, describedBy, onChange }: ReviewReposProps) {
  const camps = campRepos(settings);
  const others = otherRepos(settings);
  const full = !canSwitchOn(settings);
  return (
    <div className="rv-wide rv-repos-box" aria-describedby={describedBy}>
      <p className="rv-repos-count">
        {onCount(settings)} of {GITHUB_REVIEW_ON_LIMIT} on
        {full && <span role="status"> · {REVIEW_ON_LIMIT_LINE}</span>}
      </p>
      {camps.length > 0 && (
        <ul className="rv-repos" aria-label="Camp repositories">
          {camps.map((entry) => (
            <RepoRow key={entry.repo} entry={entry} full={full} onChange={onChange} />
          ))}
        </ul>
      )}
      {others.length > 0 && (
        <>
          <p className="rv-repos-sub">Other repositories</p>
          <ul className="rv-repos" aria-label="Other repositories">
            {others.map((entry) => (
              <RepoRow key={entry.repo} entry={entry} full={full} onChange={onChange} />
            ))}
          </ul>
        </>
      )}
      {camps.length === 0 && others.length === 0 && (
        <p className="rv-note">No repositories yet. Add a camp or a repository.</p>
      )}
      <AddRepository settings={settings} onAdd={(repo) => onChange({ add: repo })} />
    </div>
  );
}
