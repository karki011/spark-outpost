import './analytics-charts.css';
import './analytics.css';
import './insights.css';
import { useState, type KeyboardEvent, type ReactNode } from 'react';
import { keepPreviousData, useQuery, type UseQueryResult } from '@tanstack/react-query';
import { RANGE_DAYS } from '@spark-outpost/contracts';
import { usePlaceApi } from '../places/PlaceScope.tsx';
import {
  analyticsKeys,
  createAnalyticsApi,
  type AnalyticsTab,
  type RangeChoice,
} from './analytics-api.ts';
import { InsightsSkeleton } from './InsightsSkeleton.tsx';
import { InsightsTab } from './InsightsTab.tsx';
import { OverviewSkeleton } from './OverviewSkeleton.tsx';
import { OverviewTab } from './OverviewTab.tsx';
import { addIsoDays, localToday } from './calendar/date-math.ts';
import { RangePicker } from './RangePicker.tsx';
import { SpendSkeleton } from './SpendSkeleton.tsx';
import { SpendTab } from './SpendTab.tsx';

const TABS: { id: AnalyticsTab; label: string }[] = [
  { id: 'overview', label: 'Overview' },
  { id: 'spend', label: 'Spend' },
  { id: 'insights', label: 'Insights' },
];

function usable(choice: RangeChoice): boolean {
  return choice.range !== 'custom' || choice.from <= choice.to;
}

function Panel<T>({
  query,
  render,
  skeleton,
}: {
  query: UseQueryResult<T>;
  render: (data: T) => ReactNode;
  skeleton: ReactNode;
}) {
  if (query.isError)
    return (
      <p className="an-error" role="alert">
        {query.error.message}
      </p>
    );
  if (!query.data) return <>{skeleton}</>;
  return render(query.data);
}

export function Analytics({ onStartChat }: { onStartChat: (text: string) => void }) {
  const [tab, setTab] = useState<AnalyticsTab>('overview');
  const [choice, setChoice] = useState<RangeChoice>(() => {
    const to = localToday();
    return { range: '30d', from: addIsoDays(to, 1 - RANGE_DAYS['30d']), to };
  });
  const analyticsApi = usePlaceApi(createAnalyticsApi);
  const enabled = (id: AnalyticsTab) => tab === id && usable(choice);
  const options = { placeholderData: keepPreviousData, staleTime: 30_000 } as const;
  const overview = useQuery({
    queryKey: analyticsKeys.tab('overview', choice),
    queryFn: () => analyticsApi.overview(choice),
    enabled: enabled('overview'),
    ...options,
  });
  const spend = useQuery({
    queryKey: analyticsKeys.tab('spend', choice),
    queryFn: () => analyticsApi.spend(choice),
    enabled: enabled('spend'),
    ...options,
  });
  const insights = useQuery({
    queryKey: analyticsKeys.tab('insights', choice),
    queryFn: () => analyticsApi.insights(choice),
    enabled: enabled('insights'),
    ...options,
  });

  const onTabKey = (event: KeyboardEvent<HTMLButtonElement>) => {
    const index = TABS.findIndex((entry) => entry.id === tab);
    const targets: Record<string, number> = {
      ArrowRight: (index + 1) % TABS.length,
      ArrowLeft: (index - 1 + TABS.length) % TABS.length,
      Home: 0,
      End: TABS.length - 1,
    };
    const next = targets[event.key];
    if (next === undefined) return;
    event.preventDefault();
    setTab(TABS[next]!.id);
    document.getElementById(`an-tab-${TABS[next]!.id}`)?.focus();
  };

  const activeQuery = { overview, spend, insights }[tab];
  const coldLoading = activeQuery.isFetching && !activeQuery.data;
  const updating = activeQuery.isFetching && Boolean(activeQuery.data);

  return (
    <main className="page" aria-labelledby="an-title">
      <div className="an">
        <div className="an-wrap">
          <header className="an-head">
            <div>
              <h1 id="an-title">Analytics</h1>
              <p>Where time, money and quality go. Everything here is computed on this machine.</p>
            </div>
            <RangePicker value={choice} onChange={setChoice} />
          </header>
          <div className="an-tabs-row">
            <div className="an-tabs" role="tablist" aria-label="Analytics views">
              {TABS.map((entry) => (
                <button
                  key={entry.id}
                  id={`an-tab-${entry.id}`}
                  type="button"
                  role="tab"
                  aria-selected={tab === entry.id}
                  aria-controls="an-panel"
                  tabIndex={tab === entry.id ? 0 : -1}
                  onClick={() => setTab(entry.id)}
                  onKeyDown={onTabKey}
                >
                  {entry.label}
                </button>
              ))}
            </div>
            {updating && (
              <span className="an-updating" role="status">
                <span className="an-updating-dot" aria-hidden="true" />
                Updating…
              </span>
            )}
          </div>
          <div
            id="an-panel"
            key={tab}
            className="an-panel"
            role="tabpanel"
            aria-labelledby={`an-tab-${tab}`}
            aria-busy={coldLoading}
          >
            {tab === 'overview' && (
              <Panel
                query={overview}
                skeleton={<OverviewSkeleton />}
                render={(data) => <OverviewTab data={data} />}
              />
            )}
            {tab === 'spend' && (
              <Panel
                query={spend}
                skeleton={<SpendSkeleton />}
                render={(data) => <SpendTab data={data} />}
              />
            )}
            {tab === 'insights' && (
              <Panel
                query={insights}
                skeleton={<InsightsSkeleton />}
                render={(data) => <InsightsTab data={data} onStartChat={onStartChat} />}
              />
            )}
          </div>
          <p className="an-next">Sessions and Ask about this view come next.</p>
        </div>
      </div>
    </main>
  );
}
