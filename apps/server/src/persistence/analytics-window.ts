import type { AnalyticsWindow } from '@spark-outpost/contracts';

export const inWindow = (column: string) =>
  `${column} >= ($2::date)::timestamp AT TIME ZONE $4
  AND ${column} < ($3::date + 1)::timestamp AT TIME ZONE $4`;

export const WINDOW_FILTER = inWindow('r.created_at');

export function windowParams(workspaceId: string, window: AnalyticsWindow): unknown[] {
  return [workspaceId, window.from, window.to, window.timeZone];
}
