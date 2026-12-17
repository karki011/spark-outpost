import { useMutation } from '@tanstack/react-query';
import type { SubagentRow } from '@spark-outpost/contracts';
import { backgroundTasksApi } from '../../api/background-tasks.ts';
import { useRemoteClient } from '../../phone/use-remote-client.ts';

export function StopAgent({ runId, row }: { runId: string; row: SubagentRow }) {
  const stop = useMutation({ mutationFn: () => backgroundTasksApi.stopSubagent(runId, row.id) });
  const { remote } = useRemoteClient();
  const asked = stop.isPending || stop.isSuccess;
  if (remote) return null;
  return (
    <>
      <button
        type="button"
        className="btn sm line"
        disabled={asked}
        aria-label={`Stop ${row.name}`}
        onClick={() => stop.mutate()}
      >
        {asked ? 'Stopping…' : 'Stop'}
      </button>
      {stop.error && (
        <span className="agent-term-error" role="alert">
          Couldn't stop: {stop.error.message}
        </span>
      )}
    </>
  );
}
