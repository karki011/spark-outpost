import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { AboutMeView } from '@spark-outpost/contracts';
import { aboutMeApi, aboutMeKey } from '../../api/about-me.ts';
import { aboutMeSuggestedKey } from '../../api/memory-suggested.ts';

export function useAboutMe(enabled = true) {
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
