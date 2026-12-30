import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { ConversationDetail } from '@spark-outpost/contracts';
import { useApi } from '../../api/client.ts';
import { createBackgroundTasksApi } from '../../api/background-tasks.ts';
import { invalidateChatDetail } from '../../api/chat-detail.ts';
import { usePlaceApi } from '../../places/PlaceScope.tsx';
import { useStopWorkflowRun } from '../../crew-flows/use-workflow-runs.ts';
import { STOP_TIMEOUT_MS, stopErrorText, type StopControl } from '../use-stop.ts';
import type { StopTarget } from './band-model.ts';

export interface BandStops {
  stop(target: StopTarget): void;
  stopping(target: StopTarget): boolean;
  error: string | null;
}

interface TaskStop {
  runId: string;
  taskId: string;
}

export function useBandStops(detail: ConversationDetail, turn: StopControl): BandStops {
  const queryClient = useQueryClient();
  const api = useApi();
  const backgroundTasksApi = usePlaceApi(createBackgroundTasksApi);
  const refresh = () => invalidateChatDetail(queryClient, detail.conversation.id);
  const cancel = useMutation({
    mutationFn: (runId: string) => api.cancelRun(runId, AbortSignal.timeout(STOP_TIMEOUT_MS)),
    onSettled: refresh,
  });
  const workflow = useStopWorkflowRun();
  const task = useMutation({
    mutationFn: ({ runId, taskId }: TaskStop) => backgroundTasksApi.stop(runId, taskId),
    onSettled: refresh,
  });
  const asked = (runId: string) =>
    detail.runs.some((run) => run.id === runId && run.cancelRequested);
  const stopping = (target: StopTarget): boolean => {
    if (target.kind === 'turn') return turn.stopping;
    if (target.kind === 'run') {
      return asked(target.runId) || (cancel.isPending && cancel.variables === target.runId);
    }
    if (target.kind === 'workflow') {
      return workflow.isPending && workflow.variables === target.workflowRunId;
    }
    return (
      task.isPending &&
      task.variables.runId === target.runId &&
      task.variables.taskId === target.taskId
    );
  };
  const failure = cancel.error ?? workflow.error ?? task.error;
  return {
    stopping,
    error: failure ? stopErrorText(failure) : null,
    stop: (target) => {
      if (stopping(target)) return;
      if (target.kind === 'turn') turn.stop();
      else if (target.kind === 'run') cancel.mutate(target.runId);
      else if (target.kind === 'workflow') workflow.mutate(target.workflowRunId);
      else task.mutate({ runId: target.runId, taskId: target.taskId });
    },
  };
}
