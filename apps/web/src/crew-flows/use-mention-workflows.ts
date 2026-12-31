import { useCallback } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { WorkflowSummary } from '@spark-outpost/contracts';
import { usePlaceApi } from '../places/PlaceScope.tsx';
import { createWorkflowsApi, workflowKeys } from './workflows-api.ts';

const NONE: WorkflowSummary[] = [];

export interface MentionWorkflows {
  workflows: WorkflowSummary[];
  refresh: () => void;
}

export function useMentionWorkflows(): MentionWorkflows {
  const client = useQueryClient();
  const workflowsApi = usePlaceApi(createWorkflowsApi);
  const workflows = useQuery({
    queryKey: workflowKeys.all,
    queryFn: workflowsApi.list,
  });
  const refresh = useCallback(() => {
    void client.invalidateQueries({ queryKey: workflowKeys.all, exact: true });
  }, [client]);
  return { workflows: workflows.data ?? NONE, refresh };
}
