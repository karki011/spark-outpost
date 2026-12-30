import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { SaveWorkflow, StartWorkflowRun } from '@spark-outpost/contracts';
import { usePlaceApi } from '../places/PlaceScope.tsx';
import { createWorkflowsApi, workflowKeys } from './workflows-api.ts';

export function useWorkflows() {
  const workflowsApi = usePlaceApi(createWorkflowsApi);
  return useQuery({ queryKey: workflowKeys.all, queryFn: workflowsApi.list });
}

export function useWorkflow(id: string | null) {
  const workflowsApi = usePlaceApi(createWorkflowsApi);
  return useQuery({
    queryKey: workflowKeys.one(id ?? ''),
    queryFn: () => workflowsApi.get(id!),
    enabled: id !== null,
  });
}

export function useWorkflowUsage(id: string) {
  const workflowsApi = usePlaceApi(createWorkflowsApi);
  return useQuery({ queryKey: workflowKeys.usage(id), queryFn: () => workflowsApi.usage(id) });
}

export function useSaveWorkflow() {
  const client = useQueryClient();
  const workflowsApi = usePlaceApi(createWorkflowsApi);
  return useMutation({
    mutationFn: (input: SaveWorkflow) => workflowsApi.save(input),
    onSuccess: async (file) => {
      client.setQueryData(workflowKeys.one(file.workflow.id), file);
      await client.invalidateQueries({ queryKey: workflowKeys.all, exact: true });
    },
  });
}

export function useDeleteWorkflow() {
  const client = useQueryClient();
  const workflowsApi = usePlaceApi(createWorkflowsApi);
  return useMutation({
    mutationFn: (id: string) => workflowsApi.remove(id),
    onSuccess: async (_gone, id) => {
      client.removeQueries({ queryKey: workflowKeys.one(id) });
      await client.invalidateQueries({ queryKey: workflowKeys.all, exact: true });
    },
  });
}

export function useStartWorkflowRun() {
  const workflowsApi = usePlaceApi(createWorkflowsApi);
  return useMutation({
    mutationFn: ({ id, ...input }: { id: string } & Partial<StartWorkflowRun>) =>
      workflowsApi.startRun(id, input),
  });
}
