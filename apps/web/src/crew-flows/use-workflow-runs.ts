import { useEffect, useState } from 'react';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { WorkflowRun, WorkflowRunLogQuery } from '@spark-outpost/contracts';
import { queryKeys, useApi } from '../api/client.ts';
import { usePlaceApi } from '../places/PlaceScope.tsx';
import { createWorkflowRunsApi, workflowRunKeys, workflowRunsApi } from './runs-api.ts';

const TICK_MS = 1_000;

type WorkflowRunsApi = ReturnType<typeof createWorkflowRunsApi>;

export function useWorkflowRuns(workflowId: string | null) {
  const workflowRunsApi = usePlaceApi(createWorkflowRunsApi);
  return useQuery({
    queryKey: workflowRunKeys.list(workflowId ?? ''),
    queryFn: () => workflowRunsApi.list(workflowId!),
    enabled: workflowId !== null,
  });
}

export function useRunLog(filters: WorkflowRunLogQuery) {
  const workflowRunsApi = usePlaceApi(createWorkflowRunsApi);
  return useInfiniteQuery({
    queryKey: workflowRunKeys.log(filters),
    queryFn: ({ pageParam }) =>
      workflowRunsApi.log({
        ...filters,
        ...(pageParam ? { before: pageParam } : {}),
      }),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.next,
  });
}

export function workflowRunOfTurnQueryFor(from: WorkflowRunsApi, turnRunId: string) {
  return {
    queryKey: workflowRunKeys.ofTurn(turnRunId),
    queryFn: () => from.ofTurn(turnRunId),
    retry: false,
  };
}

export function workflowRunOfTurnQuery(turnRunId: string) {
  return workflowRunOfTurnQueryFor(workflowRunsApi, turnRunId);
}

export function useWorkflowRunOfTurn(turnRunId: string, enabled: boolean) {
  const workflowRunsApi = usePlaceApi(createWorkflowRunsApi);
  return useQuery({ ...workflowRunOfTurnQueryFor(workflowRunsApi, turnRunId), enabled });
}

export function useWorkflowRun(runId: string, seed?: WorkflowRun) {
  const workflowRunsApi = usePlaceApi(createWorkflowRunsApi);
  return useQuery({
    queryKey: workflowRunKeys.one(runId),
    queryFn: () => workflowRunsApi.get(runId),
    ...(seed ? { initialData: seed, initialDataUpdatedAt: 0 } : {}),
  });
}

export function useStopWorkflowRun() {
  const client = useQueryClient();
  const workflowRunsApi = usePlaceApi(createWorkflowRunsApi);
  return useMutation({
    mutationFn: (runId: string) => workflowRunsApi.stop(runId),
    onSuccess: (run) => {
      client.setQueryData(workflowRunKeys.one(run.id), run);
    },
  });
}

export function useRunChat(conversationId: string | null) {
  const api = useApi();
  return useQuery({
    queryKey: queryKeys.conversation(conversationId ?? ''),
    queryFn: () => api.getConversation(conversationId!),
    enabled: conversationId !== null,
  });
}

export function useNow(ticking: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!ticking) return;
    const timer = setInterval(() => setNow(Date.now()), TICK_MS);
    return () => clearInterval(timer);
  }, [ticking]);
  return now;
}
