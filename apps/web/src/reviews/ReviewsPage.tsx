import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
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
import {
  findRow,
  mineGroups,
  queryTerms,
  resultsLine,
  rowCount,
  searchGroups,
  toReviewGroups,
  type PullRow,
  type ReviewsTab,
} from './pull-rows.ts';
import { readyListRequested, readyListShown, useReadyListRequests } from './ready-request.ts';
import { ReviewIcon } from './review-icons.tsx';
import { autoLine, checkoutWord } from './review-settings-model.ts';
import { ReviewSettingsPanel, SETTINGS_PANEL_ID } from './ReviewSettingsPanel.tsx';
import { useLinkedPulls, useLinkReview } from './review/use-pull-review.ts';
import { SearchField, useFindShortcut } from './SearchField.tsx';
import { useGithubInbox } from './use-github-inbox.ts';
import { useReviewSettings } from './use-review-settings.ts';
import './reviews.css';
import './reviews-list.css';
import './reviews-findings.css';
import './reviews-detail.css';
import './reviews-layout.css';
import './github-ready.css';

const TAB_LABEL: Record<ReviewsTab, string> = {
  review: 'To review',
  mine: 'Your pull requests',
};

interface ReviewsPageProps {
  onOpenChat: (conversationId: string) => void;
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

export function ReviewsPage({ onOpenChat }: ReviewsPageProps) {
  const { inbox, seen } = useGithubInbox();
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
  const [settingsOpen, setSettingsOpen] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);
  const gearRef = useRef<HTMLButtonElement>(null);
  useFindShortcut(searchRef);
  const list = useListWidth();
  const now = useMinuteClock();
  const data = inbox.data;

  const items = useMemo(() => data?.items ?? [], [data]);
  const reviewGroups = useMemo(
    () => toReviewGroups(items, linked.data ?? []),
    [items, linked.data],
  );
  const ownGroups = useMemo(() => mineGroups(items), [items]);
  const terms = useMemo(() => queryTerms(query), [query]);
  const searching = terms.length > 0;
  const found = useMemo(
    () => searchGroups(reviewGroups, ownGroups, terms),
    [reviewGroups, ownGroups, terms],
  );
  const shown = searching ? found : tab === 'review' ? reviewGroups : ownGroups;
  const openRow = findRow(reviewGroups, openId) ?? findRow(ownGroups, openId);

  const linkReview = useLinkReview((review) => {
    setQuery('');
    setTab('review');
    setSettingsOpen(false);
    setOpenId(review.pull);
  });
  const onQuery = (next: string) => {
    if (linkReview.isError) linkReview.reset();
    setQuery(next);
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
    setOpenId(row.id);
    focusBackWhenListHides();
    if (row.item && row.fresh) seen.mutate({ id: row.id, headSha: row.headSha });
  };
  const back = () => {
    if (!openRow) return;
    setOpenId(null);
    focusRow(openRow.id);
  };
  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key !== 'Escape' || event.defaultPrevented) return;
    if (!settingsOpen && !openRow) return;
    if (document.querySelector('[aria-modal="true"], .choice-menu.open')) return;
    event.preventDefault();
    if (settingsOpen) closeSettings();
    else back();
  };

  const auto = autoLine(settings);
  const empty =
    data?.connected &&
    settings !== undefined &&
    settings.repos.length === 0 &&
    items.length === 0 &&
    (linked.data ?? []).length === 0;
  const pane = settingsOpen ? 'settings' : openRow ? 'detail' : 'none';

  return (
    <main className="page rv" aria-labelledby="rv-title" data-pane={pane} onKeyDown={onKeyDown}>
      <header className="rv-top">
        <h1 id="rv-title">Reviews</h1>
        <div className="rv-top-end">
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
            aria-label="Review settings"
            title="Review settings"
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
      ) : !data.connected ? (
        <ConnectGithub />
      ) : (
        <>
          {searching ? (
            <div className="rv-results" role="status">
              <span>
                <b>{resultsLine(rowCount(found))}</b> for “{query.trim()}”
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
                  { id: 'review', label: TAB_LABEL.review, count: rowCount(reviewGroups) },
                  { id: 'mine', label: TAB_LABEL.mine, count: rowCount(ownGroups) },
                ]}
                value={tab}
                onChange={(id) => setTab(id === 'mine' ? 'mine' : 'review')}
              />
            </div>
          )}
          <Problems problems={data.problems} />
          {empty && !settingsOpen ? (
            <NoRepositories onAdd={() => setSettingsOpen(true)} />
          ) : (
            <div className="rv-body">
              <section
                className="rv-list"
                aria-label={searching ? 'Search results' : TAB_LABEL[tab]}
                style={list.style}
              >
                <div className="rv-list-scroll">
                  <PullList
                    groups={shown}
                    openId={openRow?.id ?? null}
                    terms={terms}
                    query={query}
                    now={now}
                    empty={
                      searching
                        ? 'No pull request here matches.'
                        : tab === 'review'
                          ? 'Nothing is waiting for your review.'
                          : 'You have no open pull requests.'
                    }
                    onOpen={open}
                  />
                </div>
                <ListResizer width={list.width} onWidth={list.setWidth} />
              </section>
              <div className="rv-pane">
                {settingsOpen ? (
                  <ReviewSettingsPanel onClose={closeSettings} />
                ) : openRow ? (
                  <PullDetail
                    key={openRow.id}
                    row={openRow}
                    backLabel={searching ? 'Results' : TAB_LABEL[openRow.mine ? 'mine' : 'review']}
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
    </main>
  );
}
