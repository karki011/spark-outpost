import { useEffect, useRef } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { GithubReview } from '@spark-outpost/contracts';
import { usePaneRemote } from '../../phone/use-pane-remote.ts';
import { usePlaceApi } from '../../places/PlaceScope.tsx';
import { githubKeys } from '../github-api.ts';
import { createReviewApi, reviewKeys } from './review-api.ts';
import { isWorking, latestReview, reviewMark } from './review-model.ts';

const WORKING_POLL_MS = 3_000;

function replace(list: GithubReview[] | undefined, next: GithubReview): GithubReview[] {
  const rest = (list ?? []).filter((review) => review.id !== next.id);
  return [next, ...rest].toSorted((a, b) => b.requestedAt.localeCompare(a.requestedAt));
}

function useOnMac(): boolean {
  const { remote, session } = usePaneRemote();
  return session !== undefined && !remote;
}

export function usePullReview(pull: string) {
  const queryClient = useQueryClient();
  const reviewApi = usePlaceApi(createReviewApi);
  const key = reviewKeys.pull(pull);
  const reviews = useQuery({
    queryKey: key,
    queryFn: () => reviewApi.list(pull),
    enabled: useOnMac(),
    refetchInterval: (query) => {
      const latest = latestReview(query.state.data);
      return latest && isWorking(latest.state) ? WORKING_POLL_MS : false;
    },
  });
  const latest = latestReview(reviews.data);
  const mark = reviewMark(reviews.data);
  const seenMark = useRef<string | undefined>(undefined);

  useEffect(() => {
    if (mark === undefined) return;
    const previous = seenMark.current;
    seenMark.current = mark;
    if (previous === undefined || previous === mark) return;
    void queryClient.invalidateQueries({ queryKey: githubKeys.inbox });
    void queryClient.invalidateQueries({ queryKey: reviewKeys.linked });
  }, [mark, queryClient]);

  const keep = (review: GithubReview) =>
    queryClient.setQueryData<GithubReview[]>(key, (list) => replace(list, review));

  const start = useMutation({
    mutationFn: () => reviewApi.request(pull),
    onSuccess: keep,
  });
  const stop = useMutation({
    mutationFn: (id: string) => reviewApi.stop(id),
    onSuccess: keep,
  });

  const failure = start.error ?? stop.error;
  return {
    reviews,
    latest,
    busy: start.isPending || stop.isPending,
    actionError: failure ? failure.message : null,
    start: () => {
      stop.reset();
      start.mutate();
    },
    stop: (id: string) => {
      start.reset();
      stop.mutate(id);
    },
  };
}

export function useLinkedPulls() {
  const reviewApi = usePlaceApi(createReviewApi);
  return useQuery({
    queryKey: reviewKeys.linked,
    queryFn: reviewApi.linked,
    enabled: useOnMac(),
    staleTime: 60000,
    refetchInterval: (query) =>
      query.state.data?.some((item) => isWorking(item.review.state)) ? 15000 : false,
  });
}

export function useLinkReview(onStarted: (review: GithubReview) => void) {
  const queryClient = useQueryClient();
  const reviewApi = usePlaceApi(createReviewApi);
  return useMutation({
    mutationFn: (link: string) => reviewApi.requestLink(link),
    onSuccess: (review) => {
      queryClient.setQueryData<GithubReview[]>(reviewKeys.pull(review.pull), (list) =>
        replace(list, review),
      );
      void queryClient.invalidateQueries({ queryKey: reviewKeys.linked });
      onStarted(review);
    },
  });
}

export function useReviewLive(review: GithubReview | null) {
  const reviewApi = usePlaceApi(createReviewApi);
  const working = review !== null && review.state === 'running';
  return useQuery({
    queryKey: reviewKeys.live(review?.id ?? 'none'),
    queryFn: () => reviewApi.live(review!.id),
    enabled: working,
    refetchInterval: working ? WORKING_POLL_MS : false,
  });
}
