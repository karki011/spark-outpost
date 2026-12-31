import { queryOptions } from '@tanstack/react-query';
import type { GitStatus } from '@spark-outpost/contracts';
import type { createSetupApi } from '../api/setup.ts';
import { MIN_CHECK_MS, type CheckMood } from '../tickets/connect-check.ts';
import { atLeast } from '../ui/min-duration.ts';

export const gitStatusKey = ['git-status'] as const;

export function gitStatusQuery(setupApi: Pick<ReturnType<typeof createSetupApi>, 'git'>) {
  return queryOptions({
    queryKey: gitStatusKey,
    queryFn: () => atLeast(setupApi.git(), MIN_CHECK_MS),
    staleTime: Infinity,
  });
}

export function gitLabel(status: GitStatus): string {
  if (!status.installed) return 'Git not installed';
  return status.version ? `Git ${status.version}` : 'Git';
}

export function gitMood(status: GitStatus | undefined, checking: boolean): CheckMood {
  if (checking || !status) return 'checking';
  return status.installed ? 'happy' : 'puzzled';
}
