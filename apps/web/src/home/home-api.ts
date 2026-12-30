import {
  digestStateSchema,
  homeSeenSchema,
  type HomeSeen,
  providerHealthSchema,
  type DigestState,
  type DigestTrigger,
  spendSummarySchema,
  todaySummarySchema,
  type ProviderHealth,
  type SpendRange,
  type SpendSummary,
  type TodaySummary,
} from '@spark-outpost/contracts';
import { LOCAL_CONNECTION } from '../places/place-connection.ts';
import { apiFor } from '../places/place-queries.ts';
import type { PlaceConnection } from '../places/place.ts';

export const homeKeys = {
  all: ['home'] as const,
  spendAll: ['home', 'spend'] as const,
  spend: (range: SpendRange) => ['home', 'spend', range] as const,
  health: ['home', 'provider-health'] as const,
  digest: ['home', 'digest'] as const,
  today: ['home', 'today'] as const,
  seen: ['home', 'seen'] as const,
};

export function viewerTimeZone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
}

export function createHomeApi({ request }: PlaceConnection) {
  return {
    spend: (range: SpendRange): Promise<SpendSummary> =>
      request(
        spendSummarySchema,
        `/usage/spend?${new URLSearchParams({ range, tz: viewerTimeZone() }).toString()}`,
      ),
    today: (): Promise<TodaySummary> =>
      request(
        todaySummarySchema,
        `/home/today?${new URLSearchParams({ tz: viewerTimeZone() }).toString()}`,
      ),
    health: (): Promise<ProviderHealth> => request(providerHealthSchema, '/providers/health'),
    seen: (): Promise<HomeSeen> => request(homeSeenSchema, '/home/seen'),
    markSeen: (): Promise<HomeSeen> =>
      request(homeSeenSchema, '/home/seen', { method: 'POST', body: '{}' }),
    digest: (): Promise<DigestState> => request(digestStateSchema, '/home/digest'),
    requestDigest: (trigger: DigestTrigger): Promise<DigestState> =>
      request(
        digestStateSchema,
        `/home/digest?${new URLSearchParams({ tz: viewerTimeZone() }).toString()}`,
        { method: 'POST', body: JSON.stringify({ trigger }) },
      ),
  };
}

export const homeApi = apiFor(LOCAL_CONNECTION, createHomeApi);
