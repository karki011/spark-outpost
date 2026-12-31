import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { AboutMeView } from '@spark-outpost/contracts';
import { aboutMeKey, createAboutMeApi } from '../../api/about-me.ts';
import { aboutMeSuggestedKey } from '../../api/memory-suggested.ts';
import { usePlaceApi } from '../../places/PlaceScope.tsx';

export function useAboutMe(enabled = true) {
  const aboutMeApi = usePlaceApi(createAboutMeApi);
  return useQuery({ queryKey: aboutMeKey, queryFn: aboutMeApi.view, enabled });
}

export function useAboutMeChange<Input>(
  change: (input: Input) => Promise<AboutMeView>,
  onChanged?: (view: AboutMeView, input: Input) => void,
) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: change,
    onSuccess: (view, input) => {
      queryClient.setQueryData(aboutMeKey, view);
      void queryClient.invalidateQueries({ queryKey: aboutMeSuggestedKey });
      onChanged?.(view, input);
    },
  });
}
