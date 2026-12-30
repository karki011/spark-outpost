import { keepPreviousData, useQuery } from '@tanstack/react-query';
import {
  THREAD_GROUP_ORDER,
  allThreadsResponseSchema,
  type ThreadStatus,
} from '@spark-outpost/contracts';
import { usePlaceConnection } from '../places/PlaceScope.tsx';
import { threadKeys } from '../tasks/use-threads.ts';

export function allThreadsPath(camp: string | null, statuses: readonly ThreadStatus[]): string {
  const params = new URLSearchParams();
  const ordered = THREAD_GROUP_ORDER.filter((status) => statuses.includes(status));
  if (ordered.length > 0) params.set('status', ordered.join(','));
  if (camp) params.set('camp', camp);
  const query = params.toString();
  return query ? `/threads?${query}` : '/threads';
}

export function useAllThreads(camp: string | null, statuses: readonly ThreadStatus[]) {
  const path = allThreadsPath(camp, statuses);
  const { request } = usePlaceConnection();
  return useQuery({
    queryKey: [...threadKeys.all, 'all', path],
    queryFn: () => request(allThreadsResponseSchema, path),
    select: (response) => response.threads,
    placeholderData: keepPreviousData,
  });
}
