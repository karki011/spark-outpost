import { useLayoutEffect, useRef, useState, type KeyboardEvent, type MouseEvent } from 'react';
import { GITHUB_REPO_PIN_LIMIT, type GithubInboxItem } from '@spark-outpost/contracts';
import { MenuItem, MenuShell, type MenuAnchor } from '../conversations/MenuShell.tsx';
import { Glyph } from '../tickets/ticket-icons.tsx';
import { ChevronIcon, XIcon } from '../ui/icons.tsx';
import { repoName } from './github-views.ts';
import { Highlight } from './Highlight.tsx';
import { canMovePin, filterRepos, repoRows, sideBarRepos, type RepoRow } from './repo-pins.ts';
import type { RepoPins } from './use-repo-pins.ts';
import './github-repos.css';

interface GithubReposProps {
  items: readonly GithubInboxItem[];
  linked: readonly string[];
  repoPins: RepoPins;
  repo: string | null;
  onRepo: (repo: string | null) => void;
}

interface OpenMenu {
  repo: string;
  anchor: MenuAnchor;
}

function StarIcon({ filled }: { filled: boolean }) {
  return (
    <svg
      width="15"
      height="15"
      viewBox="0 0 24 24"
      fill={filled ? 'currentColor' : 'none'}
      stroke="currentColor"
      strokeWidth="2"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="m12 3.5 2.6 5.4 5.9.8-4.3 4.1 1 5.9-5.2-2.8-5.2 2.8 1-5.9-4.3-4.1 5.9-.8z" />
    </svg>
  );
}

function menuAnchor(event: MouseEvent<HTMLElement>): MenuAnchor {
  const rect = event.currentTarget.getBoundingClientRect();
  const byKeyboard = event.clientX === 0 && event.clientY === 0;
  return {
    x: byKeyboard ? rect.left + 24 : event.clientX,
    y: byKeyboard ? rect.bottom : event.clientY,
    above: byKeyboard ? rect.top : event.clientY,
    focusBack: event.currentTarget.querySelector<HTMLElement>('.gh-nav-item'),
  };
}

interface RepoItemProps {
  row: RepoRow;
  label: string;
  terms: readonly string[];
  active: boolean;
  note: string | null;
  onRepo: () => void;
  onPin: () => void;
  onMenu: (anchor: MenuAnchor) => void;
}

function RepoItem({ row, label, terms, active, note, onRepo, onPin, onMenu }: RepoItemProps) {
  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (event.key.toLowerCase() !== 'p' || event.metaKey || event.ctrlKey || event.altKey) return;
    event.preventDefault();
    onPin();
  };
  return (
    <>
      <div
        className="gh-repo-row"
        data-repo={row.repo}
        data-pinned={row.pinned || undefined}
        data-filtering={terms.length > 0 || undefined}
        onContextMenu={(event) => {
          event.preventDefault();
          onMenu(menuAnchor(event));
        }}
      >
        <button
          type="button"
          className={row.count === 0 ? 'gh-nav-item zero' : 'gh-nav-item'}
          aria-pressed={active}
          aria-keyshortcuts="P"
          tabIndex={-1}
          title={row.repo}
          onClick={onRepo}
          onKeyDown={onKeyDown}
        >
          <Glyph name="repo" size={15} />
          <span className="l">
            <Highlight text={label} terms={terms} />
          </span>{' '}
          {row.ready > 0 && (
            <span className="gh-nav-ready">
              <Glyph name="check" size={13} />
              {row.ready}
              <span className="sr-only"> ready to merge,</span>{' '}
            </span>
          )}
          <span className="n">{row.count}</span>
        </button>
        <button
          type="button"
          className="icon-btn gh-pin"
          aria-pressed={row.pinned}
          aria-label={`${row.pinned ? 'Unpin' : 'Pin'} ${row.repo}`}
          title={`${row.pinned ? 'Unpin' : 'Pin'} · P`}
          tabIndex={-1}
          onClick={onPin}
        >
          <StarIcon filled={row.pinned} />
        </button>
      </div>
      {note && (
        <p className="gh-pin-note" role="status">
          <Glyph name="warn" size={14} />
          <span>{note}</span>
        </p>
      )}
    </>
  );
}

interface FilterProps {
  query: string;
  onQuery: (query: string) => void;
}

function RepoFilter({ query, onQuery }: FilterProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Escape' && query) {
      event.preventDefault();
      event.stopPropagation();
      onQuery('');
    }
    if (event.key !== 'ArrowDown') return;
    const first = event.currentTarget
      .closest('.gh-repos')
      ?.querySelector<HTMLElement>('.gh-repo-row .gh-nav-item');
    if (!first) return;
    event.preventDefault();
    event.stopPropagation();
    first.focus();
  };
  return (
    <div className="gh-find gh-repo-filter">
      <Glyph name="search" size={14} />
      <input
        ref={inputRef}
        type="search"
        value={query}
        aria-label="Filter repositories"
        placeholder="Filter repositories"
        onChange={(event) => onQuery(event.target.value)}
        onKeyDown={onKeyDown}
      />
      {query && (
        <button
          type="button"
          className="icon-btn"
          aria-label="Clear repository filter"
          onClick={() => {
            onQuery('');
            inputRef.current?.focus();
          }}
        >
          <XIcon />
        </button>
      )}
    </div>
  );
}

export function GithubRepos({ items, linked, repoPins, repo, onRepo }: GithubReposProps) {
  const { pins, note, clearNote, toggle, move } = repoPins;
  const [query, setQuery] = useState('');
  const [showAll, setShowAll] = useState(false);
  const [menu, setMenu] = useState<OpenMenu | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const refocus = useRef<string | null>(null);

  useLayoutEffect(() => {
    const wanted = refocus.current;
    if (wanted === null) return;
    refocus.current = null;
    listRef.current
      ?.querySelector<HTMLElement>(`[data-repo="${CSS.escape(wanted)}"] .gh-nav-item`)
      ?.focus();
  }, [pins, note]);

  const rows = repoRows(items, linked, pins);
  if (rows.length === 0) return null;
  const terms = query.trim() ? [query.trim().toLowerCase()] : [];
  const filtering = terms.length > 0;
  const matches = filterRepos(rows, query);
  const side = sideBarRepos(rows, pins, showAll, repo);
  const pin = (name: string) => {
    refocus.current = name;
    toggle(name);
  };
  const closeMenu = () => {
    menu?.anchor.focusBack?.focus();
    setMenu(null);
  };
  const act = (action: () => void) => {
    closeMenu();
    refocus.current = menu?.repo ?? null;
    action();
  };

  const item = (row: RepoRow) => (
    <RepoItem
      key={row.repo}
      row={row}
      label={filtering ? row.repo : repoName(row.repo, rows)}
      terms={terms}
      active={repo === row.repo}
      note={note?.repo === row.repo ? note.text : null}
      onRepo={() => onRepo(repo === row.repo ? null : row.repo)}
      onPin={() => pin(row.repo)}
      onMenu={(anchor) => setMenu({ repo: row.repo, anchor })}
    />
  );
  const menuRow = menu ? rows.find((row) => row.repo === menu.repo) : undefined;

  return (
    <div ref={listRef} className="gh-repos">
      <p className="gh-nav-sec gh-nav-count">
        <span>Repositories</span>
        <span className="n" role="status">
          {filtering ? `${matches.length} of ${rows.length}` : rows.length}
        </span>
      </p>
      <RepoFilter
        query={query}
        onQuery={(next) => {
          clearNote();
          setQuery(next);
        }}
      />
      {filtering ? (
        matches.length > 0 ? (
          matches.map(item)
        ) : (
          <p className="gh-repo-none" role="status">
            No repository matches
          </p>
        )
      ) : (
        <>
          {side.pinned.length > 0 && (
            <p className="gh-nav-sec gh-nav-count">
              <span>Pinned</span>
              <span className="n">
                {side.pinned.length} of {GITHUB_REPO_PIN_LIMIT}
              </span>
            </p>
          )}
          {side.pinned.map(item)}
          {side.pinned.length > 0 && side.others.length > 0 && <p className="gh-nav-sec">Others</p>}
          {side.others.map(item)}
          {(side.folded > 0 || showAll) && (
            <button
              type="button"
              className="gh-nav-item gh-nav-more"
              aria-expanded={side.folded === 0}
              tabIndex={-1}
              onClick={() => setShowAll(side.folded > 0)}
            >
              <ChevronIcon />
              <span className="l">
                {side.folded > 0 ? `Show ${side.folded} more` : 'Show fewer'}
              </span>
            </button>
          )}
        </>
      )}
      {menu && menuRow && (
        <MenuShell
          anchor={menu.anchor}
          label={`Options for ${menu.repo}`}
          page="main"
          onClose={closeMenu}
        >
          <MenuItem
            label={menuRow.pinned ? 'Unpin' : 'Pin'}
            onSelect={() => act(() => toggle(menu.repo))}
          />
          {menuRow.pinned && (
            <>
              <MenuItem
                label="Move up"
                disabled={!canMovePin(pins, menu.repo, -1)}
                onSelect={() => act(() => move(menu.repo, -1))}
              />
              <MenuItem
                label="Move down"
                disabled={!canMovePin(pins, menu.repo, 1)}
                onSelect={() => act(() => move(menu.repo, 1))}
              />
            </>
          )}
        </MenuShell>
      )}
    </div>
  );
}
