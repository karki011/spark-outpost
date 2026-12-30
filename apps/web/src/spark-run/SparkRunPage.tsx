import {
  useMemo,
  useRef,
  useState,
  type ComponentType,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
import { useQuery } from '@tanstack/react-query';
import type { SparkRunStatus } from '@spark-outpost/contracts';
import { createProjectsApi, projectKeys } from '../api/projects.ts';
import { usePlaceApi } from '../places/PlaceScope.tsx';
import { QueryWait } from '../ui/loading/QueryWait.tsx';
import { Skeleton } from '../ui/loading/Skeleton.tsx';
import { PlusIcon } from '../ui/icons.tsx';
import { useMinuteClock } from '../ui/use-minute-clock.ts';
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
import { useSparkRuns, useSparkRunSummary } from './use-spark-run.ts';
import './spark-run.css';
import './spark-run-phone.css';

interface ProjectChoice {
  id: string;
  name: string;
}

export interface NewRunProps {
  onClose: () => void;
  onOpened: (target: Target) => void;
}

interface SparkRunViewProps {
  projects: readonly ProjectChoice[];
  onOpenChat?: ((conversationId: string) => void) | undefined;
  clockRunning?: boolean;
  NewRun?: ComponentType<NewRunProps> | undefined;
  runBody?: ((target: Target) => ReactNode) | undefined;
  useCanChange?: ((conversationId: string) => boolean) | undefined;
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
  const projectsApi = usePlaceApi(createProjectsApi);
  const projects = useQuery({ queryKey: projectKeys.all, queryFn: projectsApi.list });
  return <SparkRunView projects={projects.data ?? []} onOpenChat={onOpenChat} />;
}

export function SparkRunView({
  projects,
  onOpenChat,
  clockRunning = true,
  NewRun,
  runBody,
  useCanChange,
}: SparkRunViewProps) {
  const now = useMinuteClock(clockRunning);
  const [filters, setFilters] = useState<RunFilters>(DEFAULT_FILTERS);
  const [target, setTarget] = useState<Target | null>(null);
  const [creating, setCreating] = useState(false);
  const opener = useRef<HTMLElement | null>(null);
  const runs = useSparkRuns(useMemo(() => listQuery(filters, now), [filters, now]));
  const summary = useSparkRunSummary(useMemo(() => summaryQuery(filters, now), [filters, now]));
  const rows = useMemo(() => runs.data?.pages.flatMap((page) => page.runs) ?? [], [runs.data]);
  const shown = useMemo(() => target && freshTarget(target, rows), [target, rows]);
  const dropped = useMemo(
    () =>
      target !== null &&
      targetDropped(target, runs.data && !runs.isPlaceholderData ? rows : undefined),
    [target, runs.data, runs.isPlaceholderData, rows],
  );

  const pickCount = (status: SparkRunStatus) => {
    setFilters({ ...filters, status: filters.status === status ? null : status });
  };
  const rememberOpener = () => {
    opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  };
  const openDetails = (next: Target) => {
    rememberOpener();
    setCreating(false);
    setTarget(next);
  };
  const openNewRun = () => {
    rememberOpener();
    setTarget(null);
    setCreating(true);
  };
  const openStarted = (next: Target) => {
    setCreating(false);
    setTarget(next);
  };
  const closeDetails = () => {
    if (!target && !creating) return;
    const id = target?.conversationId ?? '';
    setTarget(null);
    setCreating(false);
    requestAnimationFrame(() => focusOpener(opener.current, id));
  };
  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key !== 'Escape' || event.defaultPrevented || (!target && !creating)) return;
    if (document.querySelector('[aria-modal="true"], .choice-menu.open')) return;
    event.preventDefault();
    closeDetails();
  };
  const clear = () => setFilters(DEFAULT_FILTERS);

  return (
    <main className="page sr" aria-labelledby="sr-title" onKeyDown={onKeyDown}>
      <header className="sr-head">
        <h2 id="sr-title">Spark Run</h2>
        {NewRun && (
          <button type="button" className="btn primary sm" onClick={openNewRun}>
            <PlusIcon />
            New run
          </button>
        )}
      </header>
      <RunCounts summary={summary.data} active={filters.status} onPick={pickCount} />
      <RunFilterBar filters={filters} projects={projects} onChange={setFilters} onClear={clear} />
      <div className="sr-split" data-open={target || creating ? '' : undefined}>
        <section className="sr-body" aria-label="Runs">
          {runs.data === undefined ? (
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
          )}
        </section>
        {creating && NewRun && <NewRun onClose={closeDetails} onOpened={openStarted} />}
        {shown && (
          <DetailPanel
            key={shown.conversationId}
            target={shown}
            dropped={dropped}
            now={now}
            onClose={closeDetails}
            onOpenChat={onOpenChat}
            onChange={setTarget}
            runBody={runBody}
            useCanChange={useCanChange}
          />
        )}
      </div>
    </main>
  );
}
