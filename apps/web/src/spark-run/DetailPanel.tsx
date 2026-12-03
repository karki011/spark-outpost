import './spark-run-detail.css';
import { useEffect, useRef, type ReactNode } from 'react';
import { Glyph } from '../tickets/ticket-icons.tsx';
import { XIcon } from '../ui/icons.tsx';
import { QueryWait } from '../ui/loading/QueryWait.tsx';
import { Skeleton } from '../ui/loading/Skeleton.tsx';
import { PanelTags } from './PanelTags.tsx';
import { usePhoneSheet } from './use-phone-sheet.ts';
import { RunFacts } from './RunFacts.tsx';
import { StatusWord } from './StatusWord.tsx';
import type { Target } from './targets.ts';
import { useWorkItemDetail } from './use-spark-run.ts';
import { History, Totals } from './WorkTotals.tsx';
import { TrackButton, WorkItemActions } from './WorkItemActions.tsx';

interface DetailPanelProps {
  target: Target;
  dropped: boolean;
  now: number;
  onClose: () => void;
  onOpenChat?: ((conversationId: string) => void) | undefined;
  onChange: (target: Target) => void;
  runBody?: ((target: Target) => ReactNode) | undefined;
  useCanChange?: ((conversationId: string) => boolean) | undefined;
}

const useAlwaysChange = () => true;

export function DetailPanel({
  target,
  dropped,
  now,
  onClose,
  onOpenChat,
  onChange,
  runBody,
  useCanChange,
}: DetailPanelProps) {
  const useAccess = useCanChange ?? useAlwaysChange;
  const canChange = useAccess(target.conversationId);
  const detail = useWorkItemDetail(target.workItemId);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const sheetRef = useRef<HTMLElement>(null);
  const { phone, trapTab } = usePhoneSheet(sheetRef);
  useEffect(() => headingRef.current?.focus(), [target.conversationId, target.workItemId]);
  const workItem = detail.data?.workItem ?? null;
  const title = workItem?.title ?? target.title;
  const status = detail.data?.chat.status ?? target.status;
  const run = detail.data?.chat.latestRun ?? target.run;
  const tags = detail.data?.chat.tags ?? target.tags;
  return (
    <aside
      ref={sheetRef}
      className="sr-detail"
      role={phone ? 'dialog' : undefined}
      aria-labelledby="sr-detail-title"
      onKeyDown={trapTab}
    >
      <header className="sr-detail-head">
        <h3 id="sr-detail-title" ref={headingRef} tabIndex={-1}>
          {title}
        </h3>
        <button
          type="button"
          className="icon-btn"
          aria-label="Close details"
          title="Close details · Esc"
          onClick={onClose}
        >
          <XIcon />
          <span className="sr-close-word">Close</span>
        </button>
      </header>
      <div className="sr-detail-state">
        <StatusWord status={status} />
        <span className="sr-way" data-way={target.workItemId ? 'tracked' : 'plain'}>
          {target.workItemId ? 'Tracked work' : 'Plain run'}
        </span>
        {target.archived && <span className="sr-way">Archived</span>}
      </div>
      {target.workItemId && title !== target.chatTitle && (
        <p className="sr-quiet">Chat: {target.chatTitle}</p>
      )}
      <div className="sr-actions">
        {onOpenChat && (
          <button
            type="button"
            className="btn primary sm"
            onClick={() => onOpenChat(target.conversationId)}
          >
            <Glyph name="chat" size={13} />
            Open chat
          </button>
        )}
        {canChange &&
          (target.workItemId ? (
            <WorkItemActions target={target} workItem={workItem} onChange={onChange} />
          ) : (
            <TrackButton target={target} onChange={onChange} />
          ))}
      </div>
      {dropped && (
        <p className="sr-quiet" role="status">
          This run is no longer in the list. What you see is its last snapshot.
        </p>
      )}
      {run && <RunFacts run={run} now={now} />}
      {runBody
        ? runBody(target)
        : run?.waitingCard && (
            <p className="sr-waiting">
              Card waiting: {run.waitingCard.title}. Answer it in the chat.
            </p>
          )}
      <PanelTags conversationId={target.conversationId} snapshot={tags} readOnly={!canChange} />
      {target.workItemId ? (
        <>
          {detail.data && (
            <>
              <Totals totals={detail.data.totals} />
              <History entries={detail.data.history} />
            </>
          )}
          <QueryWait query={detail} what="this work item">
            <Skeleton label="Loading work item" shape="lines" rows={5} />
          </QueryWait>
        </>
      ) : (
        <p className="sr-quiet">
          Track this chat as a work item to see its totals and history across runs.
        </p>
      )}
    </aside>
  );
}
