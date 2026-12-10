import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type RefObject,
} from 'react';
import type { GithubInboxItem, GithubInboxProblem } from '@spark-outpost/contracts';
import { requestSettings } from '../settings/settings-request.ts';
import { Glyph } from '../tickets/ticket-icons.tsx';
import { PanelResizer } from '../ui/PanelResizer.tsx';
import { useStoredPanelWidth, type PanelWidthLimits } from '../ui/panel-width.ts';
import { QueryWait } from '../ui/loading/QueryWait.tsx';
import { Skeleton } from '../ui/loading/Skeleton.tsx';
import { useMinuteClock } from '../ui/use-minute-clock.ts';
import { FolderActionsProvider } from './FolderActions.tsx';
import { GithubDetail } from './GithubDetail.tsx';
import { GithubHeader } from './GithubHeader.tsx';
import { GithubList } from './GithubList.tsx';
import { GithubReadyList, ReadyColumnHead } from './GithubReadyList.tsx';
import { ColumnHead } from './GithubRow.tsx';
import { GithubSearchList } from './GithubSearchList.tsx';
import { GithubSections } from './GithubSections.tsx';
import { GithubSettingsPanel } from './GithubSettingsButton.tsx';
import { GithubViews } from './GithubViews.tsx';
import { GROUPS, groupItems, isFresh } from './github-model.ts';
import { searchItems, searchTerms } from './github-search.ts';
import {
  initialPull,
  readRemembered,
  rememberOpen,
  SIDE_BY_SIDE_WIDTH,
} from './github-selection.ts';
import { filterByRepo, inView, viewCounts, type GithubView } from './github-views.ts';
import { readyListRequested, readyListShown, useReadyListRequests } from './ready-request.ts';
import { useGithubInbox } from './use-github-inbox.ts';
import { useRepoPins } from './use-repo-pins.ts';
import './github.css';
import './github-layout.css';
import './github-search.css';
import './github-columns.css';
import './github-nav.css';

const SETTINGS_WIDTH: PanelWidthLimits = {
  key: 'spark.github.settingsWidth',
  min: 420,
  max: 1200,
  fallback: 680,
};

const DETAIL_WIDTH: PanelWidthLimits = {
  key: 'spark.github.detailWidth',
  min: 360,
  max: 820,
  fallback: 460,
};

interface GithubPageProps {
  onOpenChat: (conversationId: string) => void;
}

function ConnectGithub() {
  return (
    <div className="gh-empty">
      <span className="gh-big" aria-hidden="true">
        <Glyph name="pr" size={26} />
      </span>
      <h3>See your pull requests here</h3>
      <p>
        Connect GitHub and Spark sorts the pull requests that need you: reviews you were asked for,
        your own that need fixes, those ready to merge and those waiting on others.
      </p>
      <button type="button" className="btn primary" onClick={() => requestSettings('tools')}>
        Open Connectors
      </button>
    </div>
  );
}

function Problems({ problems }: { problems: GithubInboxProblem[] }) {
  if (problems.length === 0) return null;
  return (
    <p className="gh-problems" role="status">
      <Glyph name="info" size={14} />
      <span>
        {problems
          .map((problem) =>
            problem.repo ? `${problem.repo}: ${problem.message}` : problem.message,
          )
          .join(' · ')}
      </span>
    </p>
  );
}

function useSideBySide(ref: RefObject<HTMLElement | null>): boolean | null {
  const [wide, setWide] = useState<boolean | null>(null);
  useLayoutEffect(() => {
    const node = ref.current;
    if (!node) return;
    const measure = () => {
      if (node.clientWidth > 0) setWide(node.clientWidth > SIDE_BY_SIDE_WIDTH);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, [ref]);
  return wide;
}

function useSlashToSearch(searchRef: RefObject<HTMLInputElement | null>) {
  useEffect(() => {
    const onKey = (event: globalThis.KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (event.key !== '/' || event.metaKey || event.ctrlKey || event.altKey) return;
      if (target?.closest('input, textarea, select, [contenteditable="true"]')) return;
      if (document.querySelector('[aria-modal="true"]')) return;
      if (!searchRef.current) return;
      event.preventDefault();
      searchRef.current.focus();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [searchRef]);
}

function focusRow(id: string) {
  document.querySelector<HTMLElement>(`.gh-main[data-id="${CSS.escape(id)}"]`)?.focus();
}

export function GithubPage({ onOpenChat }: GithubPageProps) {
  const { inbox, refresh, seen, windowDays } = useGithubInbox();
  const [view, setView] = useState<GithubView>(() =>
    readyListRequested() ? 'ready_to_merge' : 'all',
  );
  const showReadyList = useCallback(() => {
    setView('ready_to_merge');
    readyListShown();
  }, []);
  useReadyListRequests(showReadyList);
  useEffect(readyListShown, []);
  const [repo, setRepo] = useState<string | null>(null);
  const [openId, setOpenId] = useState<string | null | undefined>(undefined);
  const [query, setQuery] = useState('');
  const [remembered] = useState(readRemembered);
  const pageRef = useRef<HTMLElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const gearRef = useRef<HTMLButtonElement>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const sideBySide = useSideBySide(pageRef);
  useSlashToSearch(searchRef);
  const [detailWidth, setDetailWidth] = useStoredPanelWidth(DETAIL_WIDTH);
  const [settingsWidth, setSettingsWidth] = useStoredPanelWidth(SETTINGS_WIDTH);
  const settingsShownWidth = {
    '--gh-settings-w': `${settingsWidth ?? SETTINGS_WIDTH.fallback}px`,
  } as CSSProperties;
  const shownWidth = {
    '--gh-detail-w': `${detailWidth ?? DETAIL_WIDTH.fallback}px`,
  } as CSSProperties;
  const now = useMinuteClock();
  const data = inbox.data;

  const everything = useMemo(() => data?.items ?? [], [data]);
  const linked = useMemo(() => data?.repos ?? [], [data]);
  const repoPins = useRepoPins();
  const known = (name: string) =>
    everything.some((item) => item.repo === name) ||
    linked.includes(name) ||
    repoPins.pins.includes(name);
  const activeRepo = repo && known(repo) ? repo : null;
  if (repo !== activeRepo && data) setRepo(null);
  const items = useMemo(() => filterByRepo(everything, activeRepo), [everything, activeRepo]);
  const grouped = useMemo(() => groupItems(items), [items]);
  const terms = useMemo(() => searchTerms(query), [query]);
  const matches = useMemo(() => searchItems(items, terms), [items, terms]);
  const searching = terms.length > 0;
  const counts = viewCounts(searching ? matches.map((match) => match.item) : items);
  if (openId === undefined && data && sideBySide !== null) {
    setOpenId(sideBySide ? (initialPull(groupItems(everything), remembered)?.id ?? null) : null);
  }
  const openItem = openId
    ? items.find((item) => item.id === openId && inView(item, view))
    : undefined;

  const closeSettings = () => {
    setSettingsOpen(false);
    gearRef.current?.focus();
  };
  const open = (item: GithubInboxItem) => {
    setSettingsOpen(false);
    setOpenId(item.id);
    rememberOpen(item.id);
    if (isFresh(item)) seen.mutate({ id: item.id, headSha: item.headSha });
  };
  const close = () => {
    if (!openItem) return;
    const id = openItem.id;
    setOpenId(null);
    rememberOpen(null);
    focusRow(id);
  };
  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key !== 'Escape' || event.defaultPrevented) return;
    if (!settingsOpen && !openItem) return;
    if (document.querySelector('[aria-modal="true"], .choice-menu.open')) return;
    event.preventDefault();
    if (settingsOpen) closeSettings();
    else close();
  };
  const onQuery = (next: string) => {
    if (!searching && searchTerms(next).length > 0) setView('all');
    setQuery(next);
  };
  const openRowId = openItem?.id ?? null;
  const readyView = view === 'ready_to_merge' && !searching;

  return (
    <FolderActionsProvider>
      <main ref={pageRef} className="page gh" aria-labelledby="gh-title" onKeyDown={onKeyDown}>
        <GithubHeader
          connected={data?.connected ?? false}
          windowDays={data?.windowDays ?? 14}
          fetchedAt={data?.fetchedAt ?? null}
          refreshing={refresh.isPending}
          now={now}
          onWindow={(days) => windowDays.mutate(days)}
          onRefresh={() => refresh.mutate()}
          query={query}
          searchRef={searchRef}
          onQuery={onQuery}
          settingsOpen={settingsOpen}
          gearRef={gearRef}
          onSettings={() => (settingsOpen ? closeSettings() : setSettingsOpen(true))}
        />
        {data === undefined ? (
          <div className="gh-wait">
            <QueryWait query={inbox} what="the pull request list">
              <Skeleton label="Loading groups" shape="cards" rows={4} className="gh-skel-tiles" />
              <Skeleton label="Loading pull requests" shape="list" rows={6} />
            </QueryWait>
          </div>
        ) : !data.connected ? (
          <ConnectGithub />
        ) : (
          <>
            <Problems problems={data.problems} />
            <div className="gh-frame">
              <GithubViews
                counts={counts}
                fresh={grouped.review_requested.filter((item) => item.unseen).length}
                searching={searching}
                view={view}
                everything={everything}
                linked={linked}
                repoPins={repoPins}
                repo={activeRepo}
                onView={setView}
                onRepo={setRepo}
              />
              <div className="gh-split" data-open={openItem || settingsOpen ? '' : undefined}>
                <section className="gh-list" aria-label="Pull requests">
                  {searching && (
                    <p className="gh-search-note" role="status">
                      {matches.length === 1
                        ? '1 pull request matches'
                        : `${matches.length} pull requests match`}{' '}
                      “{query.trim()}”
                    </p>
                  )}
                  {readyView ? <ReadyColumnHead /> : <ColumnHead />}
                  {searching ? (
                    <GithubSearchList
                      matches={matches}
                      groups={view === 'all' ? GROUPS : [view]}
                      showRepo={activeRepo === null}
                      terms={terms}
                      openId={openRowId}
                      now={now}
                      onOpen={open}
                    />
                  ) : readyView ? (
                    <GithubReadyList items={items} openId={openRowId} now={now} onOpen={open} />
                  ) : view === 'all' ? (
                    <GithubSections
                      showRepo={activeRepo === null}
                      grouped={grouped}
                      openId={openRowId}
                      now={now}
                      onOpen={open}
                    />
                  ) : (
                    <GithubList
                      key={view}
                      group={view}
                      items={grouped[view]}
                      openId={openRowId}
                      now={now}
                      onOpen={open}
                    />
                  )}
                </section>
                {settingsOpen && (
                  <div className="gh-settings-wrap" style={settingsShownWidth}>
                    <PanelResizer
                      className="gh-resize gh-settings-resize"
                      label="Resize GitHub settings"
                      panelSelector=".gh-settings-wrap"
                      variable="--gh-settings-w"
                      cap="--gh-settings-cap"
                      side="left"
                      limits={SETTINGS_WIDTH}
                      width={settingsWidth}
                      onWidth={setSettingsWidth}
                    />
                    <GithubSettingsPanel onClose={closeSettings} />
                  </div>
                )}
                {!settingsOpen && openItem && (
                  <div className="gh-detail-wrap" style={shownWidth}>
                    <PanelResizer
                      className="gh-resize"
                      label="Resize pull request details"
                      panelSelector=".gh-detail-wrap"
                      variable="--gh-detail-w"
                      cap="--gh-detail-cap"
                      side="left"
                      limits={DETAIL_WIDTH}
                      width={detailWidth}
                      onWidth={setDetailWidth}
                    />
                    <GithubDetail
                      item={openItem}
                      now={now}
                      onClose={close}
                      onOpenChat={onOpenChat}
                    />
                  </div>
                )}
              </div>
            </div>
          </>
        )}
      </main>
    </FolderActionsProvider>
  );
}
