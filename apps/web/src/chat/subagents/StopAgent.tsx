import { useEffect } from 'react';
import { useMutation } from '@tanstack/react-query';
import type { SubagentRow } from '@spark-outpost/contracts';
import { backgroundTasksApi } from '../../api/background-tasks.ts';
import { useRemoteClient } from '../../phone/use-remote-client.ts';

const RETRY_AFTER_MS = 10_000;

export function StopAgent({ runId, row }: { runId: string; row: SubagentRow }) {
  const stop = useMutation({ mutationFn: () => backgroundTasksApi.stopSubagent(runId, row.id) });
  const { remote } = useRemoteClient();
  const { isSuccess, reset } = stop;
  useEffect(() => {
    if (!isSuccess) return;
    const timer = setTimeout(reset, RETRY_AFTER_MS);
    return () => clearTimeout(timer);
  }, [isSuccess, reset]);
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
