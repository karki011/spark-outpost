import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { parsePullLink, type GithubInboxProblem } from '@spark-outpost/contracts';
import { requestSettings } from '../settings/settings-request.ts';
import { Glyph } from '../tickets/ticket-icons.tsx';
import { GearIcon, PlusIcon, SparkleIcon, XIcon } from '../ui/icons.tsx';
import { QueryWait } from '../ui/loading/QueryWait.tsx';
import { Skeleton } from '../ui/loading/Skeleton.tsx';
import { PageTabs } from '../ui/PageTabs.tsx';
import { useMinuteClock } from '../ui/use-minute-clock.ts';
import { ListResizer, useListWidth } from './ListResizer.tsx';
import { PullDetail } from './PullDetail.tsx';
import { PullList } from './PullList.tsx';
import { rowCount, resultsLine, type PullRow, type ReviewsTab } from './pull-rows.ts';
import { useGithubSettingsPanel } from './github-settings-request.ts';
import { readyListRequested, readyListShown, useReadyListRequests } from './ready-request.ts';
import { ReviewIcon } from './review-icons.tsx';
import { autoLine, checkoutWord } from './review-settings-model.ts';
import { ReviewSettingsPanel, SETTINGS_PANEL_ID } from './ReviewSettingsPanel.tsx';
import { useLinkedPulls, useLinkReview } from './review/use-pull-review.ts';
import { SearchField, useFindShortcut } from './SearchField.tsx';
import { useGithubInbox } from './use-github-inbox.ts';
import { useReviewSettings } from './use-review-settings.ts';
import { QueueNav, QueueTools } from './QueueTools.tsx';
import { useReviewQueue } from './use-review-queue.ts';
import './reviews.css';
import './reviews-list.css';
import './reviews-findings.css';
import './reviews-detail.css';
import './reviews-layout.css';
import './github-ready.css';

const TAB_LABEL: Record<ReviewsTab, string> = {
  review: 'Inbox',
  mine: 'My PRs',
  bots: 'Bots',
  history: 'Reviewed',
};

interface ReviewsPageProps {
  pull?: { id: string; mine: boolean } | null;
  onOpened?: () => void;
  onOpenChat: (conversationId: string) => void;
}

function WaitingForSync({
  refresh,
  failed,
}: {
  refresh: ReturnType<typeof useGithubInbox>['refresh'];
  failed: boolean;
}) {
  const [delayed, setDelayed] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setDelayed(true), 5000);
    return () => clearTimeout(timer);
  }, []);
  return (
    <div className="rv-wait">
      {delayed || failed ? (
        <>
          <p role="status">
            {refresh.isError || failed
              ? 'Spark couldn’t load your pull requests. Check your GitHub connection.'
              : 'Still waiting for GitHub. Spark will keep trying in the background.'}
          </p>
          <button
            type="button"
            className="btn line xs"
            disabled={refresh.isPending}
            onClick={() => refresh.mutate()}
          >
            {refresh.isPending ? 'Refreshing…' : 'Refresh now'}
          </button>
        </>
      ) : (
        <Skeleton label="Loading pull requests" shape="list" rows={6} />
      )}
    </div>
  );
}

function ConnectGithub() {
  return (
    <div className="rv-empty">
      <span className="rv-empty-mark" aria-hidden="true">
        <Glyph name="pr" size={24} />
      </span>
      <h2>Connect GitHub to review pull requests</h2>
      <p>
        Spark lists the pull requests you were asked to review and your own, and a Spark or a
        workflow you pick reviews them.
      </p>
      <button type="button" className="btn primary" onClick={() => requestSettings('tools')}>
        Open Connectors
      </button>
    </div>
  );
}

function NoRepositories({ onAdd }: { onAdd: () => void }) {
  return (
    <div className="rv-empty">
      <span className="rv-empty-mark" aria-hidden="true">
        <Glyph name="repo" size={24} />
      </span>
      <h2>No repositories yet</h2>
      <p>Add a camp or a repository to review its pull requests.</p>
      <button type="button" className="btn primary" onClick={onAdd}>
        <PlusIcon />
        Add repository…
      </button>
      <p className="rv-empty-or">Or paste a pull request link above to review just that one.</p>
    </div>
  );
}

function Problems({ problems }: { problems: GithubInboxProblem[] }) {
  if (problems.length === 0) return null;
  return (
    <p className="rv-problems" role="status">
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

function focusRow(id: string) {
  requestAnimationFrame(() =>
    document.querySelector<HTMLElement>(`.rv-row[data-id="${CSS.escape(id)}"]`)?.focus(),
  );
}

function focusBackWhenListHides() {
  requestAnimationFrame(() => {
    const active = document.activeElement;
    const kept = active instanceof HTMLElement && active !== document.body;
    if (kept && active.getClientRects().length > 0) return;
    document.querySelector<HTMLElement>('.rv-back')?.focus();
  });
}

export function ReviewsPage({ onOpenChat, pull, onOpened }: ReviewsPageProps) {
  const { inbox, seen, refresh } = useGithubInbox();
  const linked = useLinkedPulls();
  const { settings } = useReviewSettings();
  const [tab, setTab] = useState<ReviewsTab>(() => (readyListRequested() ? 'mine' : 'review'));
  const showMine = useCallback(() => {
    setTab('mine');
    readyListShown();
  }, []);
  useReadyListRequests(showMine);
  useEffect(readyListShown, []);
  const [query, setQuery] = useState('');
  const [openId, setOpenId] = useState<string | null>(null);
  const [desk, setDesk] = useState(false);
  const {
    open: settingsOpen,
    setOpen: setSettingsOpen,
    tab: settingsTab,
    setTab: setSettingsTab,
  } = useGithubSettingsPanel();
  const searchRef = useRef<HTMLInputElement>(null);
  const gearRef = useRef<HTMLButtonElement>(null);
  useFindShortcut(searchRef);
  const list = useListWidth();
  const now = useMinuteClock();
  const data = inbox.data;
  const waitingForSync = data?.connected && data.fetchedAt === null;
  const {
    sections,
    terms,
    searching,
    groups,
    shown,
    openRow,
    index,
    rows,
    setFilter,
    scroll,
    compact,
    filter,
    toggleDensity,
  } = useReviewQueue(data?.items, linked.data, tab, query, openId);
  const [lastPull, setLastPull] = useState<ReviewsPageProps['pull']>(null);
  if (pull && pull !== lastPull) {
    setLastPull(pull);
    setTab(pull.mine ? 'mine' : 'review');
    setFilter('all');
    setQuery('');
    setOpenId(pull.id);
    setSettingsOpen(false);
  }
  useEffect(() => {
    if (pull) onOpened?.();
  }, [pull, onOpened]);
  const waiting = linked.data === undefined && (searching || tab !== 'mine');
  const detail = useRef<HTMLDivElement>(null);
  const selectTab = (next: ReviewsTab) => {
    setTab(next);
    setFilter('all');
    setDesk(false);
    setOpenId(null);
  };
  const linkReview = useLinkReview((review) => {
    setQuery('');
    setTab('review');
    setFilter('all');
    setSettingsOpen(false);
    setOpenId(review.pull);
  });
  const onQuery = (next: string) => {
    if (linkReview.isError) linkReview.reset();
    setQuery(next);
    setFilter('all');
  };
  const pasted = parsePullLink(query);
  const pastedRepo = settings?.repos.find(
    (entry) => entry.repo.toLowerCase() === pasted?.repo.toLowerCase(),
  );

  const closeSettings = () => {
    setSettingsOpen(false);
    gearRef.current?.focus();
  };
  const open = (row: PullRow) => {
    setSettingsOpen(false);
    if (row.id !== openId) detail.current?.scrollTo(0, 0);
    setOpenId(row.id);
    focusBackWhenListHides();
    if (row.item && row.fresh) seen.mutate({ id: row.id, headSha: row.headSha });
  };
  const back = () => {
    if (!openRow) return;
    setDesk(false);
    setOpenId(null);
    focusRow(openRow.id);
  };
  const move = (step: number) => {
    const row = rows[index + step];
    if (row) {
      open(row);
      focusRow(row.id);
    }
  };
  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.defaultPrevented || event.nativeEvent.isComposing) return;
    if (
      !settingsOpen &&
      !event.altKey &&
      !event.ctrlKey &&
      !event.metaKey &&
      !event.shiftKey &&
      (event.key === 'j' || event.key === 'k') &&
      event.target instanceof HTMLElement &&
      !event.target.closest('input,textarea,select,[contenteditable],[role="menu"],[aria-haspopup]')
    ) {
      event.preventDefault();
      move(event.key === 'j' ? 1 : -1);
      return;
    }
    if (event.key !== 'Escape') return;
    if (!settingsOpen && !openRow) return;
    if (document.querySelector('[aria-modal="true"], .choice-menu.open')) return;
    event.preventDefault();
    if (settingsOpen) closeSettings();
    else if (desk) setDesk(false);
    else back();
  };

  const auto = autoLine(settings);
  const empty =
    data?.connected &&
    settings !== undefined &&
    settings.repos.length === 0 &&
    data.items.length === 0 &&
    linked.data?.length === 0;
  const pane = openRow ? 'detail' : 'none';

  return (
    <main
      className="page rv"
      aria-label="GitHub"
      data-desk={(!!openRow && desk) || undefined}
      data-pane={pane}
      onKeyDown={onKeyDown}
    >
      <header className="rv-top">
        <h1>GitHub</h1>
        <div className="rv-top-end">
          {openRow && (
            <button
              className="btn line xs rv-desk"
              aria-pressed={desk}
              type="button"
              onClick={() => setDesk(!desk)}
            >
              {desk ? 'Show list' : 'Review desk'}
            </button>
          )}
          {data?.connected && (
            <SearchField
              query={query}
              inputRef={searchRef}
              linkMode={pasted ? checkoutWord(pastedRepo) : null}
              busy={linkReview.isPending}
              error={linkReview.error ? linkReview.error.message : null}
              onQuery={onQuery}
              onReviewLink={(text) => linkReview.mutate(text)}
            />
          )}
          {auto && (
            <span className="rv-auto" title={auto}>
              <SparkleIcon />
              <span className="rv-auto-text">{auto}</span>
            </span>
          )}
          <button
            ref={gearRef}
            type="button"
            className="icon-btn"
            aria-label="GitHub settings"
            title="GitHub settings"
            aria-expanded={settingsOpen}
            aria-controls={settingsOpen ? SETTINGS_PANEL_ID : undefined}
            data-on={settingsOpen || undefined}
            onClick={() => (settingsOpen ? closeSettings() : setSettingsOpen(true))}
          >
            <GearIcon />
          </button>
        </div>
      </header>
      {data === undefined ? (
        <div className="rv-wait">
          <QueryWait query={inbox} what="the pull request list">
            <Skeleton label="Loading pull requests" shape="list" rows={6} />
          </QueryWait>
        </div>
      ) : waitingForSync ? (
        <WaitingForSync refresh={refresh} failed={inbox.isError} />
      ) : !data.connected ? (
        <ConnectGithub />
      ) : (
        <>
          {searching ? (
            <div className="rv-results" role="status">
              <span>
                <b>{waiting ? 'Search' : resultsLine(rowCount(groups))}</b> for “{query.trim()}”
              </span>
              <button type="button" className="btn line xs" onClick={() => onQuery('')}>
                <XIcon />
                Clear
              </button>
            </div>
          ) : (
            <div className="rv-tabs">
              <PageTabs
                ariaLabel="Pull requests"
                options={[
                  {
                    id: 'review',
                    label: TAB_LABEL.review,
                    count: linked.data === undefined ? null : rowCount(sections.review),
                  },
                  { id: 'mine', label: TAB_LABEL.mine, count: rowCount(sections.mine) },
                  { id: 'bots', label: TAB_LABEL.bots, count: rowCount(sections.bots) },
                  {
                    id: 'history',
                    label: TAB_LABEL.history,
                    count: linked.data === undefined ? null : rowCount(sections.history),
                  },
                ]}
                value={tab}
                onChange={(id) => selectTab(id as ReviewsTab)}
              />
            </div>
          )}
          <Problems problems={data.problems} />
          {empty ? (
            <NoRepositories onAdd={() => setSettingsOpen(true)} />
          ) : (
            <div className="rv-body">
              <section
                className="rv-list"
                aria-label={searching ? 'Search results' : TAB_LABEL[tab]}
                style={list.style}
                data-compact={compact || undefined}
              >
                {!searching && !waiting && groups.length > 0 && (
                  <QueueTools
                    groups={groups}
                    filter={filter}
                    onFilter={(value) => {
                      setFilter(value);
                      setDesk(false);
                      setOpenId(null);
                    }}
                    compact={compact}
                    onDensity={toggleDensity}
                  />
                )}
                <div className="rv-list-scroll" ref={scroll}>
                  {waiting && (
                    <QueryWait query={linked} what="linked reviews">
                      <Skeleton label="Loading linked reviews" shape="lines" rows={2} />
                    </QueryWait>
                  )}
                  {(!waiting || shown.length > 0) && (
                    <PullList
                      key={tab + filter}
                      groups={shown}
                      openId={openRow?.id ?? null}
                      terms={terms}
                      query={query}
                      now={now}
                      empty={
                        filter !== 'all'
                          ? 'No pull requests match this status.'
                          : !searching && (tab === 'bots' || tab === 'history')
                            ? tab === 'bots'
                              ? 'No bot pull requests.'
                              : 'No completed reviews yet.'
                            : searching
                              ? 'No pull request here matches.'
                              : tab === 'review'
                                ? 'Nothing is waiting for your review.'
                                : 'You have no open pull requests.'
                      }
                      onOpen={open}
                    />
                  )}
                </div>
                <ListResizer width={list.width} onWidth={list.setWidth} />
              </section>
              <div className="rv-pane" ref={detail}>
                {!waiting && index >= 0 && rows.length > 1 && (
                  <QueueNav index={index} total={rows.length} move={move} />
                )}
                {openRow ? (
                  <PullDetail
                    key={openRow.id}
                    row={openRow}
                    backLabel={searching ? 'Results' : TAB_LABEL[tab]}
                    onBack={back}
                    onSettings={() => setSettingsOpen(true)}
                    onOpenChat={onOpenChat}
                  />
                ) : (
                  <div className="rv-pick">
                    <ReviewIcon name="reviews" size={22} />
                    <p>Choose a pull request</p>
                  </div>
                )}
              </div>
            </div>
          )}
        </>
      )}
      {settingsOpen && (
        <ReviewSettingsPanel tab={settingsTab} onTab={setSettingsTab} onClose={closeSettings} />
      )}
    </main>
  );
}
