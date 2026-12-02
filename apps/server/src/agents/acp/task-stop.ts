import type * as acp from '@agentclientprotocol/sdk/unstable';
import type { TaskStopRequests } from '../../providers/provider.ts';

export const ASYNC_TASK_STOP_METHOD = '_session/async_task/stop';

type Requester = Pick<acp.ClientContext, 'request'>;

export function stopTasksOnRequest(
  ctx: Requester,
  sessionId: string,
  requests: TaskStopRequests | undefined,
): () => void {
  if (!requests) return () => undefined;
  return requests.subscribe((asyncTaskId) =>
    ctx.request(ASYNC_TASK_STOP_METHOD, { sessionId, asyncTaskId }).then(
      () => undefined,
      () => undefined,
    ),
  );
}
