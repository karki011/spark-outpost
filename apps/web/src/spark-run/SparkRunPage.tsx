import { useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { SparkRunStatus } from '@spark-outpost/contracts';
import { projectKeys, projectsApi } from '../api/projects.ts';
import { Segmented } from '../ui/Segmented.tsx';
import { QueryWait } from '../ui/loading/QueryWait.tsx';
import { Skeleton } from '../ui/loading/Skeleton.tsx';
import { useMinuteClock } from '../ui/use-minute-clock.ts';
import { Board } from './Board.tsx';
import { DetailPanel } from './DetailPanel.tsx';
import { RunCounts } from './RunCounts.tsx';
import { RunFilterBar } from './RunFilters.tsx';
import { RunsList } from './RunsList.tsx';
import {
  DEFAULT_FILTERS,
  filtersAreDefault,
  listQuery,
  summaryQuery,
  type RunFilters,
} from './spark-run-model.ts';
import { freshTarget, targetDropped, type Target } from './targets.ts';
import { useSparkRunBoard, useSparkRuns, useSparkRunSummary } from './use-spark-run.ts';
import { readSavedView, saveView, type SparkRunView } from './view-choice.ts';
import './spark-run.css';

const VIEW_OPTIONS = [
  { id: 'runs', label: 'Runs' },
  { id: 'board', label: 'Board' },
];

interface ProjectChoice {
  id: string;
  name: string;
}

interface SparkRunViewProps {
  projects: readonly ProjectChoice[];
  onOpenChat?: ((conversationId: string) => void) | undefined;
  clockRunning?: boolean;
}

function Empty({ filtered, onClear }: { filtered: boolean; onClear: () => void }) {
  return (
    <div className="sr-empty" role="status">
      <h3>{filtered ? 'No runs match these filters' : 'No runs yet'}</h3>
      <p>
        {filtered
          ? 'Try a wider time range or fewer filters.'
          : 'Runs show up here as soon as a chat’s agent starts working.'}
      </p>
      {filtered && (
        <button type="button" className="btn line sm" onClick={onClear}>
          Clear filters
        </button>
      )}
    </div>
  );
}

function focusOpener(opener: HTMLElement | null, conversationId: string) {
  const target = opener?.isConnected
    ? opener
    : document.querySelector<HTMLElement>(`[data-detail-for="${CSS.escape(conversationId)}"]`);
  target?.focus();
}

export function SparkRunPage({ onOpenChat }: { onOpenChat: (conversationId: string) => void }) {
  const projects = useQuery({ queryKey: projectKeys.all, queryFn: projectsApi.list });
  return <SparkRunView projects={projects.data ?? []} onOpenChat={onOpenChat} />;
}

export function SparkRunView({ projects, onOpenChat, clockRunning = true }: SparkRunViewProps) {
  const now = useMinuteClock(clockRunning);
  const [view, setViewState] = useState<SparkRunView>(readSavedView);
  const [filters, setFilters] = useState<RunFilters>(DEFAULT_FILTERS);
  const [target, setTarget] = useState<Target | null>(null);
  const [boardShownAt, setBoardShownAt] = useState(() => Date.now());
  const opener = useRef<HTMLElement | null>(null);
  const onRuns = view === 'runs';
  const counted = onRuns ? filters : DEFAULT_FILTERS;
  const runs = useSparkRuns(useMemo(() => listQuery(filters, now), [filters, now]));
  const summary = useSparkRunSummary(useMemo(() => summaryQuery(counted, now), [counted, now]));
  const board = useSparkRunBoard(!onRuns);
  const rows = useMemo(() => runs.data?.pages.flatMap((page) => page.runs) ?? [], [runs.data]);
  const currentBoard = !onRuns && board.dataUpdatedAt >= boardShownAt ? board.data : undefined;
  const shown = useMemo(
    () => target && freshTarget(target, onRuns ? rows : [], onRuns ? undefined : board.data),
    [target, onRuns, rows, board.data],
  );
  const dropped = useMemo(
    () =>
      target !== null &&
      targetDropped(
        target,
        onRuns && runs.data && !runs.isPlaceholderData ? rows : undefined,
        currentBoard,
      ),
    [target, onRuns, runs.data, runs.isPlaceholderData, rows, currentBoard],
  );

  const setView = (next: SparkRunView) => {
    setViewState(next);
    if (next === 'board') setBoardShownAt(Date.now());
    saveView(next);
  };
  const pickCount = (status: SparkRunStatus) => {
    const base = onRuns ? filters : DEFAULT_FILTERS;
    setFilters({ ...base, status: onRuns && filters.status === status ? null : status });
    setView('runs');
  };
  const openDetails = (next: Target) => {
    opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setTarget(next);
  };
  const closeDetails = () => {
    if (!target) return;
    const id = target.conversationId;
    setTarget(null);
    requestAnimationFrame(() => focusOpener(opener.current, id));
  };
  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key !== 'Escape' || event.defaultPrevented || !target) return;
    if (document.querySelector('[aria-modal="true"], .choice-menu.open')) return;
    event.preventDefault();
    closeDetails();
  };
  const clear = () => setFilters(DEFAULT_FILTERS);

  return (
    <main className="page sr" aria-labelledby="sr-title" onKeyDown={onKeyDown}>
      <header className="sr-head">
        <h2 id="sr-title">Spark Run</h2>
        <Segmented
          ariaLabel="View"
          options={VIEW_OPTIONS}
          value={view}
          onChange={(id) => setView(id === 'board' ? 'board' : 'runs')}
        />
      </header>
      <RunCounts
        summary={summary.data}
        active={onRuns ? filters.status : null}
        onPick={pickCount}
      />
      {onRuns && (
        <RunFilterBar filters={filters} projects={projects} onChange={setFilters} onClear={clear} />
      )}
      <div className="sr-split" data-open={target ? '' : undefined}>
        <section className="sr-body" aria-label={onRuns ? 'Runs' : 'Board'}>
          {onRuns ? (
            runs.data === undefined ? (
              <div className="sr-wait">
                <QueryWait query={runs} what="the runs">
                  <Skeleton label="Loading runs" shape="list" rows={6} />
                </QueryWait>
              </div>
            ) : rows.length === 0 ? (
              <Empty filtered={!filtersAreDefault(filters)} onClear={clear} />
            ) : (
              <RunsList
                runs={rows}
                now={now}
                selectedChat={target?.conversationId ?? null}
                hasMore={runs.hasNextPage}
                loadingMore={runs.isFetchingNextPage}
                onLoadMore={() => void runs.fetchNextPage()}
                onOpenChat={onOpenChat}
                onDetails={openDetails}
              />
            )
          ) : board.data === undefined ? (
            <div className="sr-wait">
              <QueryWait query={board} what="the board">
                <Skeleton label="Loading board" shape="cards" rows={4} />
              </QueryWait>
            </div>
          ) : (
            <Board
              board={board.data}
              now={now}
              selectedChat={target?.conversationId ?? null}
              onDetails={openDetails}
            />
          )}
        </section>
        {shown && (
          <DetailPanel
            key={shown.conversationId}
            target={shown}
            dropped={dropped}
            now={now}
            onClose={closeDetails}
            onOpenChat={onOpenChat}
            onChange={setTarget}
          />
        )}
      </div>
    </main>
  );
}
