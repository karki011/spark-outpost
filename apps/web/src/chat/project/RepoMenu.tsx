import { Skeleton } from '../../ui/loading/Skeleton.tsx';
import { useEffect, useId, useRef, type RefObject } from 'react';
import type { Project } from '@spark-outpost/contracts';
import { usePhone } from '../../ui/breakpoints.ts';
import {
  FolderIcon,
  FolderPlusIcon,
  BranchIcon,
  SearchIcon,
  TickIcon,
  XIcon,
} from '../../ui/icons.tsx';
import { AllowlistEditor } from './AllowlistEditor.tsx';
import type { PickerAction } from '../../ui/ChoicePicker.tsx';
import type { RepoChange } from './repo-list.ts';

interface ProjectSearch {
  query: string;
  searching: boolean;
  onQuery: (query: string) => void;
}

interface RepoMenuProps {
  id: string;
  open: boolean;
  onClose: () => void;
  panelRef: RefObject<HTMLDivElement | null>;
  linked: Project[];
  shown: Project[];
  loading: boolean;
  search: ProjectSearch | null;
  busy: boolean;
  error: string | null;
  actions: readonly PickerAction[];
  onChange: (request: RepoChange) => void;
}

function RepoText({ project }: { project: Project }) {
  return (
    <span className="repo-text">
      <b>{project.name}</b>
      <small title={project.rootPath}>{project.displayPath}</small>
    </span>
  );
}

function LinkedRepo({
  project,
  primary,
  busy,
  onChange,
}: {
  project: Project;
  primary: boolean;
  busy: boolean;
  onChange: (request: RepoChange) => void;
}) {
  return (
    <li className="repo-row" title={project.rootPath}>
      <span className="mi">
        <FolderIcon />
      </span>
      <RepoText project={project} />
      {primary ? (
        <span className="repo-tag">Primary</span>
      ) : (
        <button
          type="button"
          className="repo-act"
          aria-label={`Make ${project.name} primary`}
          disabled={busy}
          onClick={() => onChange({ type: 'primary', projectId: project.id })}
        >
          Make primary
        </button>
      )}
      <button
        type="button"
        className="chip-x"
        aria-label={`Remove ${project.name}`}
        disabled={busy}
        onClick={() => onChange({ type: 'remove', projectId: project.id })}
      >
        <XIcon />
      </button>
    </li>
  );
}

export function RepoMenu({
  id,
  open,
  onClose,
  panelRef,
  linked,
  shown,
  loading,
  search,
  busy,
  error,
  actions,
  onChange,
}: RepoMenuProps) {
  const searchId = useId();
  const searching = search?.searching ?? false;
  const phone = usePhone();
  const names = new Set<string>();
  const duplicates = new Set<string>();
  for (const { name } of [...linked, ...shown]) {
    if (names.has(name)) duplicates.add(name);
    names.add(name);
  }
  const inputRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (open && !phone) inputRef.current?.focus({ preventScroll: true });
  }, [open, phone]);
  return (
    <div
      ref={panelRef}
      id={id}
      className={open ? 'mpop left repopop open' : 'mpop left repopop'}
      role="dialog"
      aria-label="Camp folders"
    >
      {linked.length > 0 && (
        <>
          <div className="mgroup">In this chat</div>
          <ul className="repo-list" aria-label="Linked repos">
            {linked.map((project, index) => (
              <LinkedRepo
                key={project.id}
                project={project}
                primary={index === 0}
                busy={busy}
                onChange={onChange}
              />
            ))}
          </ul>
          <AllowlistEditor project={linked[0]!} />
        </>
      )}
      {search && (
        <>
          <div className="repo-find">
            <SearchIcon />
            <label htmlFor={searchId} className="sr-only">
              Find a camp
            </label>
            <input
              ref={inputRef}
              id={searchId}
              type="search"
              className="inp repo-search"
              placeholder="Search camps…"
              autoComplete="off"
              spellCheck={false}
              value={search.query}
              onKeyDown={(event) => {
                if (
                  event.key === 'Enter' &&
                  !event.nativeEvent.isComposing &&
                  !busy &&
                  searching &&
                  shown.length === 1
                ) {
                  event.preventDefault();
                  onChange({ type: 'add', projectId: shown[0]!.id });
                }
              }}
              onChange={(event) => search.onQuery(event.target.value)}
            />
            {phone && (
              <button type="button" className="btn sm" onClick={onClose}>
                Done
              </button>
            )}
          </div>
        </>
      )}
      {(shown.length > 0 || searching) && (
        <div className="mgroup">{searching ? 'Camps' : 'Recent camps'}</div>
      )}
      {open && loading && <Skeleton label="Loading camps" shape="list" rows={4} />}
      {!loading && !error && searching && shown.length === 0 && (
        <p className="eff-note repo-empty" role="status">
          No camp matches “{search?.query.trim()}”.
        </p>
      )}
      {shown.map((project) => (
        <button
          key={project.id}
          title={project.rootPath}
          data-disambiguate={duplicates.has(project.name) || undefined}
          type="button"
          className="mopt"
          disabled={busy}
          onClick={() => onChange({ type: 'add', projectId: project.id })}
        >
          <span className="mi">
            <FolderIcon />
          </span>
          <RepoText project={project} />
        </button>
      ))}
      <div className="repo-sep" />
      {actions.map((action) => (
        <button
          key={action.id}
          type="button"
          className="mopt"
          disabled={busy || action.disabled}
          onClick={action.onSelect}
        >
          <span className="mi">
            {action.id === 'add-folder' ? <FolderPlusIcon /> : <BranchIcon />}
          </span>
          <span className="repo-text">
            <b>{action.label}</b>
            {action.description && <small>{action.description}</small>}
          </span>
        </button>
      ))}
      <button
        type="button"
        className="mopt"
        aria-pressed={linked.length === 0}
        disabled={busy}
        onClick={() => onChange({ type: 'clear' })}
      >
        <span className="mi">
          <svg width="14" height="14" viewBox="0 0 24 24" aria-hidden="true">
            <path
              d="M5 6h14v9H9l-4 4z"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinejoin="round"
            />
          </svg>
        </span>
        <b>{linked.length ? 'No camp folder' : 'Without a project'}</b>
        <TickIcon />
      </button>
      {error && (
        <p className="mpop-error" role="alert">
          {error}
        </p>
      )}
      <p className="eff-note repo-note">
        Plan and read-only modes only read these folders. Other agent modes can also change them,
        asking first as the mode you picked says.
      </p>
    </div>
  );
}
