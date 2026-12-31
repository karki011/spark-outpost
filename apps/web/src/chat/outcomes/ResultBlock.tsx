import './result-block.css';
import { useId, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { Run } from '@spark-outpost/contracts';
import { FoldButton } from '../../ui/FoldButton.tsx';
import { RestoreIcon } from '../../ui/icons.tsx';
import { RevertRun } from '../approvals/RevertRun.tsx';
import { FilesChanged } from '../changes/FilesChanged.tsx';
import {
  checkpointResult,
  saidNote,
  type CheckpointApproval,
} from '../checkpoints/checkpoint-model.ts';
import { usePlaceApi } from '../../places/PlaceScope.tsx';
import { createPrFollowUpApi, prWatchesQueryFor } from '../pull-request/pr-follow-up-api.ts';
import { RowIcon } from '../rows/RowIcon.tsx';
import { BringChanges } from './BringChanges.tsx';
import type { KeepCardHost } from './feedback-host.ts';
import { keptAtLine, keptLine, pullReferences, revertedLine } from './result-model.ts';

interface FolderNowProps {
  taskId: string;
  runIds: readonly string[];
  conversationId: string;
}

interface ResultBlockProps {
  approval: CheckpointApproval;
  variant: KeepCardHost['variant'];
  runIds: readonly string[];
  revertible: Run | null;
  taskId: string | null;
  conversationId: string;
  onReview: (() => void) | null;
}

function PullReferences({ conversationId }: { conversationId: string }) {
  const watches = useQuery({
    ...prWatchesQueryFor(usePlaceApi(createPrFollowUpApi), conversationId),
    select: (list) => pullReferences(list.watches),
    notifyOnChangeProps: ['data'],
  });
  return (
    <>
      {(watches.data ?? []).map((pull) => (
        <a
          key={pull.url}
          className="result-pr"
          href={pull.url}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={`Pull request #${pull.number}, ${pull.state}`}
        >
          PR #{pull.number} · {pull.state}
        </a>
      ))}
    </>
  );
}

function FolderNow({ taskId, runIds, conversationId }: FolderNowProps) {
  const headingId = useId();
  return (
    <section className="result-now" aria-labelledby={headingId}>
      <p id={headingId} className="result-now-h">
        Its files now
      </p>
      <FilesChanged taskId={taskId} runIds={runIds} />
      <BringChanges conversationId={conversationId} />
    </section>
  );
}

function StoredFiles({ approval }: { approval: CheckpointApproval }) {
  return (
    <ul className="result-files" aria-label="Kept files">
      {approval.payload.checkpoint.files.map((file) => (
        <li key={file.path}>
          <code>{file.path}</code> <small>{file.change}</small>
        </li>
      ))}
    </ul>
  );
}

export function ResultBlock({
  approval,
  variant,
  runIds,
  revertible,
  taskId,
  conversationId,
  onReview,
}: ResultBlockProps) {
  const [open, setOpen] = useState(false);
  const moreId = useId();
  const checkpoint = approval.payload.checkpoint;
  const kept = variant === 'kept';
  const line = keptLine(checkpoint);
  const who = checkpointResult(approval);
  const where = keptAtLine(checkpoint.keptAt);
  const commit = checkpoint.keptAt?.commit ?? null;
  const said = saidNote(approval);
  return (
    <section className={kept ? 'result' : 'result reverted'} aria-label={kept ? line : 'Reverted'}>
      <div className="turn-line result-line">
        <RowIcon name="files" />
        {kept ? (
          <FoldButton
            open={open}
            controls={moreId}
            className="result-toggle"
            onToggle={() => setOpen(!open)}
          >
            <span>{line}</span>
          </FoldButton>
        ) : (
          !revertible?.revertedAt && (
            <p className="revert-done" role="status">
              <RestoreIcon />
              {revertedLine(approval)}
            </p>
          )
        )}
        {kept && onReview && (
          <button type="button" className="linkish" onClick={onReview}>
            Review
          </button>
        )}
        {revertible && <RevertRun key="revert" run={revertible} compact />}
      </div>
      {kept && checkpoint.keptNote && <p className="result-note">{checkpoint.keptNote}</p>}
      {kept && open && (
        <div id={moreId} className="result-more">
          <p className="result-why">
            {checkpoint.keptBy ? checkpoint.reason || who : `${who} ${checkpoint.reason}`.trim()}
          </p>
          {said && <p className="result-said">“{said}”</p>}
          {where && (
            <p className="result-where">
              <code>{where}</code>
            </p>
          )}
          {commit && <code className="result-fact">{commit}</code>}
          <PullReferences conversationId={conversationId} />
          <StoredFiles approval={approval} />
          {taskId ? (
            <FolderNow taskId={taskId} runIds={runIds} conversationId={conversationId} />
          ) : (
            <BringChanges conversationId={conversationId} />
          )}
        </div>
      )}
    </section>
  );
}
