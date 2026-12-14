import { useQuery } from '@tanstack/react-query';
import type { TeammateView } from '@spark-outpost/contracts';
import { teammateKeys, teammatesApi } from './teammates-api.ts';
import { useTeammateUi } from './teammate-store.ts';

const NONE: TeammateView[] = [];

export function useTeammates() {
  const list = useQuery({ queryKey: teammateKeys.all, queryFn: teammatesApi.list });
  const { deleting } = useTeammateUi();
  const teammates = (list.data?.teammates ?? NONE).filter(
    (teammate) => teammate.id !== deleting?.id,
  );
  return {
    loading: list.isPending,
    error: list.error,
    state: list.data
      ? ('ready' as const)
      : list.isError
        ? ('error' as const)
        : ('loading' as const),
    teammates,
    starters: list.data?.starters ?? [],
    defaultTeammateId:
      list.data?.defaultTeammateId === deleting?.id ? null : (list.data?.defaultTeammateId ?? null),
  };
}
