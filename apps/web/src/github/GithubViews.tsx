import type { KeyboardEvent, ReactNode } from 'react';
import type { GithubInboxGroup } from '@spark-outpost/contracts';
import { Glyph, type GlyphName } from '../tickets/ticket-icons.tsx';
import { nextViewIndex } from '../tickets/ticket-views.ts';
import { GROUP_LABEL, GROUPS } from './github-model.ts';
import { repoName, type GithubView, type RepoCount } from './github-views.ts';

interface GithubViewsProps {
  counts: Record<GithubView, number>;
  fresh: number;
  searching: boolean;
  view: GithubView;
  repos: readonly RepoCount[];
  repo: string | null;
  onView: (view: GithubView) => void;
  onRepo: (repo: string | null) => void;
}

const GLYPHS: Record<GithubInboxGroup, GlyphName> = {
  review_requested: 'eye',
  needs_fixes: 'warn',
  ready_to_merge: 'pr',
  waiting: 'clock',
  reviewed: 'chat',
  approved: 'check',
};

function moveFocus(event: KeyboardEvent<HTMLElement>) {
  const buttons = [...event.currentTarget.querySelectorAll<HTMLButtonElement>('.gh-nav-item')];
  const at = buttons.indexOf(event.target as HTMLButtonElement);
  const next = at < 0 ? null : nextViewIndex(event.key, at, buttons.length);
  if (next === null) return;
  event.preventDefault();
  buttons[next]?.focus();
}

interface ItemProps {
  glyph: GlyphName;
  label: string;
  count: number;
  pressed: boolean;
  focusable: boolean;
  searching: boolean;
  title?: string;
  extra?: ReactNode;
  onClick: () => void;
}

function NavItem({ glyph, label, count, pressed, focusable, searching, ...rest }: ItemProps) {
  return (
    <button
      type="button"
      className={count === 0 ? 'gh-nav-item zero' : 'gh-nav-item'}
      aria-pressed={pressed}
      tabIndex={focusable ? 0 : -1}
      title={rest.title}
      onClick={rest.onClick}
    >
      <Glyph name={glyph} size={15} />
      <span className="l">{label}</span> {rest.extra}{' '}
      <span className="n">
        {count}
        {searching && <span className="sr-only"> {count === 1 ? 'match' : 'matches'}</span>}
      </span>
    </button>
  );
}

export function GithubViews(props: GithubViewsProps) {
  const { counts, view, repo, searching } = props;
  return (
    <nav className="gh-nav" aria-label="Pull request views" onKeyDown={moveFocus}>
      <NavItem
        glyph="list"
        label="All pull requests"
        count={counts.all}
        pressed={view === 'all'}
        focusable={view === 'all'}
        searching={searching}
        onClick={() => props.onView('all')}
      />
      <p className="gh-nav-sec">Views</p>
      {GROUPS.map((group) => (
        <NavItem
          key={group}
          glyph={GLYPHS[group]}
          label={GROUP_LABEL[group]}
          count={counts[group]}
          pressed={view === group}
          focusable={view === group}
          searching={searching}
          extra={
            group === 'review_requested' && props.fresh > 0 ? (
              <span className="gh-nav-new">{props.fresh} new</span>
            ) : null
          }
          onClick={() => props.onView(group)}
        />
      ))}
      {props.repos.length > 0 && <p className="gh-nav-sec">Repositories</p>}
      {props.repos.map((entry) => (
        <NavItem
          key={entry.repo}
          glyph="repo"
          label={repoName(entry.repo, props.repos)}
          title={entry.repo}
          count={entry.count}
          pressed={repo === entry.repo}
          focusable={false}
          searching={false}
          onClick={() => props.onRepo(repo === entry.repo ? null : entry.repo)}
        />
      ))}
    </nav>
  );
}
