import './revert-run.css';
import { useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { Run, RunChange } from '@spark-outpost/contracts';
import { approvalKeys, createApprovalsApi } from '../../api/approvals.ts';
import { queryKeys } from '../../api/client.ts';
import { outcomeKeys } from '../../api/outcomes.ts';
import { taskKeys } from '../../tasks/task-api.ts';
import { InfoIcon, RestoreIcon } from '../../ui/icons.tsx';
import { Skeleton } from '../../ui/loading/Skeleton.tsx';
import { QuietLine } from './QuietLine.tsx';
import { usePlaceApi } from '../../places/PlaceScope.tsx';

const CHANGE_LABELS = { added: 'added', modified: 'changed', deleted: 'deleted' } as const;

function files(count: number): string {
  return `${count} ${count === 1 ? 'file' : 'files'}`;
}

function skippedNote(skipped: readonly RunChange[], verb: string): string | null {
  return skipped.length > 0 ? `· ${verb} ${skipped.length} changed since` : null;
}

function FileList({ list, label }: { list: readonly RunChange[]; label: string }) {
  return (
    <ul aria-label={label}>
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
    <>
      <p>
        <b>Skipped {files(list.length)}.</b> Changed after this run, so not reverted. Revert by hand
        if you need to.
      </p>
      <FileList list={list} label="Skipped files" />
    </>
  );
}

function Summary({ lead, note }: { lead: string; note: string | null }) {
  return (
    <>
      <b>{lead}</b>
      {note && <span className="quiet-note"> {note}</span>}
    </>
  );
}

function doneLead(restored: number | null, skipped: readonly RunChange[]): string {
  if (restored === null) return 'Reverted to before this run.';
  return skipped.length > 0 ? `Reverted ${files(restored)}` : `Reverted ${files(restored)}.`;
}

export function RevertRun({ run, compact = false }: { run: Run; compact?: boolean }) {
  const queryClient = useQueryClient();
  const approvalsApi = usePlaceApi(createApprovalsApi);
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
    const skipped = revert.data?.skipped ?? [];
    return (
      <QuietLine
        className="revert-done-line"
        icon={<RestoreIcon />}
        summary={
          <Summary
            lead={doneLead(revert.data?.restored.length ?? null, skipped)}
            note={skippedNote(skipped, 'skipped')}
          />
        }
        folded={skipped.length > 0 ? <SkippedFiles list={skipped} /> : null}
        status
      />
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
  const close = (
    <button type="button" className="btn ghost xs" onClick={() => setConfirming(false)}>
      {data?.revertible ? 'Keep changes' : 'Close'}
    </button>
  );
  return (
    <div className="revert-confirm" role="group" aria-label="Revert to before this run">
      {check.isPending && <Skeleton label="Checking what changed" shape="lines" rows={1} />}
      {check.isError && (
        <QuietLine
          icon={<InfoIcon />}
          summary={<span className="revert-err">{check.error.message}</span>}
          folded={null}
          actions={close}
        />
      )}
      {data && !data.revertible && (
        <QuietLine
          icon={<InfoIcon />}
          summary={data.reason}
          folded={data.skipped.length > 0 ? <SkippedFiles list={data.skipped} /> : null}
          actions={close}
        />
      )}
      {data?.revertible && (
        <QuietLine
          icon={<RestoreIcon />}
          summary={
            <Summary
              lead={`Revert ${files(data.restore.length)}?`}
              note={skippedNote(data.skipped, 'skip')}
            />
          }
          folded={
            <>
              <p>
                Only files this run changed go back to how they were before it. Other files stay as
                they are.
              </p>
              <FileList list={data.restore} label="Files to revert" />
              <SkippedFiles list={data.skipped} />
            </>
          }
          actions={
            <>
              <button
                ref={confirmRef}
                type="button"
                className="btn soft xs"
                disabled={revert.isPending}
                onClick={() => revert.mutate()}
              >
                Revert
              </button>
              {close}
            </>
          }
        />
      )}
      {revert.isError && (
        <p className="revert-err" role="alert">
          {revert.error.message}
        </p>
      )}
    </div>
  );
}
