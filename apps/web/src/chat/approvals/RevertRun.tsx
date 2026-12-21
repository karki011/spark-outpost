import './revert-run.css';
import { useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { Run, RunChange } from '@spark-outpost/contracts';
import { approvalKeys, approvalsApi } from '../../api/approvals.ts';
import { queryKeys } from '../../api/client.ts';
import { outcomeKeys } from '../../api/outcomes.ts';
import { taskKeys } from '../../tasks/task-api.ts';
import { InfoIcon, RestoreIcon } from '../../ui/icons.tsx';
import { Skeleton } from '../../ui/loading/Skeleton.tsx';

const CHANGE_LABELS = { added: 'added', modified: 'changed', deleted: 'deleted' } as const;

function files(count: number): string {
  return `${count} ${count === 1 ? 'file' : 'files'}`;
}

function FileList({ list }: { list: readonly RunChange[] }) {
  return (
    <ul>
      {list.map((file) => (
        <li key={file.path}>
          <code>{file.path}</code> <small>{CHANGE_LABELS[file.change]}</small>
        </li>
      ))}
    </ul>
  );
}

function SkippedFiles({ list }: { list: readonly RunChange[] }) {
  if (list.length === 0) return null;
  return (
    <div className="revert-skipped">
      <p>
        <InfoIcon />
        <span>
          <b>Skipped {files(list.length)}.</b> Changed after this run, so not reverted. Revert by
          hand if you need to.
        </span>
      </p>
      <FileList list={list} />
    </div>
  );
}

export function RevertRun({ run, compact = false }: { run: Run; compact?: boolean }) {
  const queryClient = useQueryClient();
  const [confirming, setConfirming] = useState(false);
  const confirmRef = useRef<HTMLButtonElement>(null);
  const check = useQuery({
    queryKey: approvalKeys.revertCheck(run.id),
    queryFn: () => approvalsApi.revertCheck(run.id),
    enabled: confirming,
    staleTime: 0,
  });
  const revert = useMutation({
    mutationFn: () => approvalsApi.revert(run.id),
    onSuccess: () => {
      setConfirming(false);
      void queryClient.invalidateQueries({ queryKey: queryKeys.conversation(run.conversationId) });
      void queryClient.invalidateQueries({ queryKey: taskKeys.all });
      void queryClient.invalidateQueries({ queryKey: outcomeKeys.all });
      void queryClient.invalidateQueries({ queryKey: approvalKeys.changes(run.id) });
    },
  });

  useEffect(() => {
    if (check.data?.revertible) confirmRef.current?.focus();
  }, [check.data?.revertible]);

  if (run.revertedAt || revert.isSuccess) {
    const done = revert.data;
    return (
      <>
        <p className="revert-done" role="status">
          <RestoreIcon />
          {done ? `Reverted ${files(done.restored.length)}.` : 'Reverted to before this run.'}
        </p>
        {done && <SkippedFiles list={done.skipped} />}
      </>
    );
  }

  if (!confirming) {
    return (
      <button
        type="button"
        className="btn ghost sm revert-btn"
        aria-label={compact ? 'Revert to before this run' : undefined}
        title={compact ? 'Revert to before this run' : undefined}
        onClick={() => setConfirming(true)}
      >
        <RestoreIcon />
        {compact ? 'Revert' : 'Revert to before this run'}
      </button>
    );
  }

  const data = check.data;
  return (
    <div className="revert-confirm" role="group" aria-label="Revert to before this run">
      {check.isPending && <Skeleton label="Checking what changed" shape="lines" rows={2} />}
      {check.isError && <p className="revert-err">{check.error.message}</p>}
      {data && !data.revertible && <p>{data.reason}</p>}
      {data?.revertible && (
        <>
          <p>
            <b>Revert {files(data.restore.length)}?</b> Only files this run changed go back to how
            they were before it. Other files stay as they are.
          </p>
          <FileList list={data.restore} />
        </>
      )}
      {data && <SkippedFiles list={data.skipped} />}
      <div className="revert-acts">
        {data?.revertible && (
          <button
            ref={confirmRef}
            type="button"
            className="btn primary sm"
            disabled={revert.isPending}
            onClick={() => revert.mutate()}
          >
            Revert
          </button>
        )}
        <button type="button" className="btn line sm" onClick={() => setConfirming(false)}>
          {data?.revertible ? 'Keep changes' : 'Close'}
        </button>
      </div>
      {revert.isError && (
        <p className="revert-err" role="alert">
          {revert.error.message}
        </p>
      )}
    </div>
  );
}
