import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { CampBriefing } from '@spark-outpost/contracts';
import { campBriefingKey, campListKey, createCampMemoryApi } from '../../api/camp-memory.ts';
import { usePlaceApi } from '../../places/PlaceScope.tsx';

export function useCampList() {
  const campMemoryApi = usePlaceApi(createCampMemoryApi);
  return useQuery({ queryKey: campListKey, queryFn: campMemoryApi.list, staleTime: 0 });
}

export function useCampBriefing(campId: string) {
  const campMemoryApi = usePlaceApi(createCampMemoryApi);
  return useQuery({
    queryKey: [...campBriefingKey(campId)],
    queryFn: () => campMemoryApi.briefing(campId),
    staleTime: 0,
  });
}

export function useKeepBriefing(campId: string): (view: CampBriefing) => void {
  const queryClient = useQueryClient();
  return (view) => {
    void queryClient.cancelQueries({ queryKey: campBriefingKey(campId) });
    queryClient.setQueryData(campBriefingKey(campId), view);
    void queryClient.invalidateQueries({ queryKey: campBriefingKey(campId) });
    void queryClient.invalidateQueries({ queryKey: campListKey });
  };
}

export function useBriefingChange<Input>(
  campId: string,
  change: (input: Input) => Promise<CampBriefing>,
  onChanged?: (view: CampBriefing, input: Input) => void,
) {
  const queryClient = useQueryClient();
  const keep = useKeepBriefing(campId);
  return useMutation({
    mutationFn: change,
    onSuccess: (view, input) => {
      keep(view);
      onChanged?.(view, input);
    },
    onError: () => queryClient.invalidateQueries({ queryKey: campBriefingKey(campId) }),
  });
}
