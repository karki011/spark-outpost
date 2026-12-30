import {
  analyticsInsightsSchema,
  memoryImpactSchema,
  analyticsOverviewSchema,
  analyticsSpendSchema,
  chatSuggestionsStateSchema,
  type AnalyticsInsights,
  type AnalyticsOverview,
  type AnalyticsRange,
  type AnalyticsSpend,
  type ChatSuggestionsState,
} from '@spark-outpost/contracts';
import { LOCAL_CONNECTION } from '../places/place-connection.ts';
import { apiFor } from '../places/place-queries.ts';
import type { PlaceConnection } from '../places/place.ts';
import { viewerTimeZone } from '../home/home-api.ts';

export interface RangeChoice {
  range: AnalyticsRange;
  from: string;
  to: string;
}

export interface ImpactFilters {
  sparkId: string;
  campId: string;
  provider: string;
}

export type AnalyticsTab = 'overview' | 'spend' | 'insights';

export const analyticsKeys = {
  all: ['analytics'] as const,
  tab: (tab: AnalyticsTab, choice: RangeChoice) =>
    [
      'analytics',
      tab,
      choice.range,
      choice.range === 'custom' ? `${choice.from}..${choice.to}` : '',
    ] as const,
};

function query(choice: RangeChoice): string {
  const params = new URLSearchParams({ range: choice.range, tz: viewerTimeZone() });
  if (choice.range === 'custom') {
    params.set('from', choice.from);
    params.set('to', choice.to);
  }
  return params.toString();
}

export function createAnalyticsApi({ request }: PlaceConnection) {
  return {
    memoryImpact: (choice: RangeChoice, filters: ImpactFilters, signal: AbortSignal) => {
      const params = new URLSearchParams(query(choice));
      for (const [key, value] of Object.entries(filters)) if (value) params.set(key, value);
      return request(memoryImpactSchema, `/analytics/memory-impact?${params}`, { signal });
    },
    overview: (choice: RangeChoice): Promise<AnalyticsOverview> =>
      request(analyticsOverviewSchema, `/analytics/overview?${query(choice)}`),
    spend: (choice: RangeChoice): Promise<AnalyticsSpend> =>
      request(analyticsSpendSchema, `/analytics/spend?${query(choice)}`),
    insights: (choice: RangeChoice): Promise<AnalyticsInsights> =>
      request(analyticsInsightsSchema, `/analytics/insights?${query(choice)}`),
  };
}

export const analyticsApi = apiFor(LOCAL_CONNECTION, createAnalyticsApi);

export const suggestionsKey = ['analytics', 'suggestions'] as const;

export function createSuggestionsApi({ request }: PlaceConnection) {
  const post = (path: string, body: unknown = {}, method = 'POST'): Promise<ChatSuggestionsState> =>
    request(chatSuggestionsStateSchema, `/analytics/suggestions${path}`, {
      method,
      body: JSON.stringify(body),
    });

  return {
    state: (): Promise<ChatSuggestionsState> =>
      request(chatSuggestionsStateSchema, '/analytics/suggestions'),
    setEnabled: (enabled: boolean) => post('/setting', { enabled }, 'PUT'),
    refresh: () => post('/refresh'),
    done: (id: string) => post(`/${encodeURIComponent(id)}/done`),
    dismiss: (id: string) => post(`/${encodeURIComponent(id)}/dismiss`),
  };
}

export const suggestionsApi = apiFor(LOCAL_CONNECTION, createSuggestionsApi);
