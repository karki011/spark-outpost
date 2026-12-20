import type { GitHubMethod } from '@spark-outpost/contracts';
import { conditional, type ConditionalCache } from './conditional.ts';
import type { GitHubRequest } from './connection.ts';
import { honouringRateLimit, runningLow, type RateLimit } from './rate-limit.ts';

interface Guard {
  limit: RateLimit;
  cache: ConditionalCache;
}

export interface GuardKey {
  workspaceId: string;
  host: string;
  method: GitHubMethod;
}

const guards = new Map<string, Guard>();
const SEPARATOR = '\n';
const nameOf = (key: GuardKey) => [key.workspaceId, key.host, key.method].join(SEPARATOR);

function guardFor(key: GuardKey): Guard {
  const name = nameOf(key);
  const known = guards.get(name);
  if (known) return known;
  const guard: Guard = { limit: { until: 0 }, cache: new Map() };
  guards.set(name, guard);
  return guard;
}

export function guarded(request: GitHubRequest, key: GuardKey, now: () => number): GitHubRequest {
  const guard = guardFor(key);
  return honouringRateLimit(conditional(request, guard.cache), guard.limit, now);
}

export function forgetGuard(key: GuardKey): void {
  guards.delete(nameOf(key));
}

export function forgetHostGuards(workspaceId: string, host: string): void {
  const prefix = [workspaceId, host, ''].join(SEPARATOR);
  for (const name of guards.keys()) if (name.startsWith(prefix)) guards.delete(name);
}

export interface HostPace {
  until: number;
  low: boolean;
}

export function hostPace(workspaceId: string, host: string, now: number): HostPace {
  const prefix = [workspaceId, host, ''].join(SEPARATOR);
  const pace: HostPace = { until: 0, low: false };
  for (const [name, guard] of guards) {
    if (!name.startsWith(prefix)) continue;
    pace.until = Math.max(pace.until, guard.limit.until);
    pace.low ||= runningLow(guard.limit, now);
  }
  return pace;
}
