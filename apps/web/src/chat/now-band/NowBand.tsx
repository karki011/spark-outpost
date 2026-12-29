import { Firefly } from '../../brand/ActivityMark.tsx';
import './now-band.css';
import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import type { ConversationDetail, WorkflowRun } from '@spark-outpost/contracts';
import { OpenRunViewButton } from '../../crew-flows/WorkflowRunLink.tsx';
import { ChevronIcon } from '../../ui/icons.tsx';
import { useExpandReveal } from '../../ui/transitions.tsx';
import { usePaneId } from '../split/chat-pane.ts';
import { clockText } from '../status/status-text.ts';
import type { StatusStore } from '../status/status-store.ts';
import { useNow, useThrottled } from '../status/use-status-line.ts';
import type { StopControl } from '../use-stop.ts';
import { useWorkflowCardFocus } from '../workflow-card/card-focus.ts';
import {
  announcement,
  bandRows,
  collapsedStop,
  countText,
  headlineRow,
  headlineText,
  outOfThread,
  WAITING_LABEL,
  type BandRow,
  type BandStop,
  type WorkflowFact,
} from './band-model.ts';
import { quietNote, settledRows } from './band-text.ts';
import { ThreadRows, ThreadsSummary, useBandThreads } from './BandThreads.tsx';
import { useFocusKept } from './band-focus.ts';
import { threadsAloud } from './band-threads.ts';
import { useBandInput } from './use-band-input.ts';
import { useBandStops, type BandStops } from './use-band-stops.ts';

const ANNOUNCE_GAP_MS = 4_000;

function StopMark() {
  return (
    <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
      <rect x="0.5" y="0.5" width="9" height="9" rx="2" fill="currentColor" />
    </svg>
  );
}

function StopButton({
  stop,
  stops,
  compact = false,
}: {
  stop: BandStop;
  stops: BandStops;
  compact?: boolean;
}) {
  const stopping = stops.stopping(stop.target);
  return (
    <button
      type="button"
      className="btn ghost xs nb-stop"
      aria-label={stopping ? `${stop.label}: stopping` : stop.label}
      aria-keyshortcuts={stop.esc ? 'Escape' : undefined}
      title={stop.esc ? `${stop.label} (Esc)` : stop.label}
      disabled={stopping}
      onClick={() => stops.stop(stop.target)}
    >
      <StopMark />
      {!compact && <span>{stopping ? 'Stopping…' : stop.label}</span>}
      {stop.esc && <kbd aria-hidden="true">Esc</kbd>}
    </button>
  );
}

function Clock({ row, now }: { row: BandRow; now: number }) {
  const quiet = quietNote(row.quietSince, now);
  return (
    <>
      {quiet && <span className="nb-quiet"> · {quiet}</span>}
      {row.since !== null && <span className="nb-time"> · {clockText(now - row.since)}</span>}
    </>
  );
}

interface RowProps {
  row: BandRow;
  stops: BandStops;
  now: number;
  runView: WorkflowRun | undefined;
}

function Row({ row, stops, now, runView }: RowProps) {
  return (
    <li className="nb-row" data-kind={row.kind}>
      {row.label !== WAITING_LABEL && <Firefly />}
      <span className="nb-text" title={row.detail ? `${row.label} · ${row.detail}` : row.label}>
        <b>{row.label}</b>
        {row.detail && <span className="nb-detail"> · {row.detail}</span>}
        <Clock row={row} now={now} />
      </span>
      {runView && <OpenRunViewButton run={runView} quiet />}
      {row.stop && <StopButton stop={row.stop} stops={stops} />}
    </li>
  );
}

function RunningHeadline({ rows, head, open }: { rows: BandRow[]; head: BandRow; open: boolean }) {
  const lit = open ? rows.some((row) => row.label !== WAITING_LABEL) : head.label !== WAITING_LABEL;
  return (
    <>
      {lit && <Firefly />}
      {open ? (
        <span className="nb-text">
          <b>{countText(rows.length)}</b>
        </span>
      ) : (
        <span className="nb-text" title={headlineText(rows)}>
          <b>{head.label}</b>
          <span className="nb-detail">{headlineText(rows).slice(head.label.length)}</span>
        </span>
      )}
      {!open && rows.length > 1 && (
        <span className="nb-count">
          <span aria-hidden="true">{rows.length}</span>
          <span className="sr-only">, {countText(rows.length)}</span>
        </span>
      )}
    </>
  );
}

function useOpenForWorkflow(workflows: readonly WorkflowFact[], setOpen: (open: boolean) => void) {
  const focus = useWorkflowCardFocus();
  const wanted = focus?.openTurn ?? null;
  const match = wanted !== null && workflows.some((workflow) => workflow.turnRunId === wanted);
  const consume = focus?.setOpenTurn;
  useEffect(() => {
    if (!match) return;
    setOpen(true);
    consume?.(null);
  }, [match, setOpen, consume]);
}

interface NowBandProps {
  detail: ConversationDetail;
  store: StatusStore;
  stop: StopControl;
  onOpenChat: (conversationId: string) => void;
}

export function NowBand({ detail, store, stop, onOpenChat }: NowBandProps) {
  const { input, inThread } = useBandInput(detail, store);
  const unsettled = bandRows(outOfThread(input, inThread));
  const stops = useBandStops(detail, stop);
  const [open, setOpen] = useState(false);
  useOpenForWorkflow(input.workflows, setOpen);
  const toggle = useRef<HTMLButtonElement>(null);
  const threads = useBandThreads(detail);
  const liveThreads = threads.live.length > 0;
  const listId = usePaneId(`nb-${useId()}`);
  const everythingUnsettled = bandRows(input);
  const now = useNow(everythingUnsettled.length > 0);
  const rows = settledRows(unsettled, now);
  const everything = settledRows(everythingUnsettled, now);
  const quiet = everything.some((row) => quietNote(row.quietSince, now) !== null);
  const threadsSaid = threadsAloud(threads.live);
  const said = useThrottled(
    [announcement(everything, quiet), threadsSaid].filter(Boolean).join('. '),
    ANNOUNCE_GAP_MS,
    `${everything.length}:${quiet}:${threadsSaid}`,
  );
  const expand = useExpandReveal();
  const head = headlineRow(rows);
  const quickStop = collapsedStop(rows);
  const shownOpen = open && (rows.length > 0 || liveThreads);
  const wrap = useRef<HTMLDivElement>(null);
  const noteFocusLost = useFocusKept(wrap, toggle, Boolean(head) || liveThreads);
  const runViews = new Map<string, WorkflowRun>(
    input.workflows.flatMap((workflow) =>
      workflow.run ? [[`workflow:${workflow.workflowRunId}`, workflow.run] as const] : [],
    ),
  );
  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key !== 'Escape' || event.defaultPrevented || event.repeat) return;
    if (!shownOpen && !quickStop?.esc) return;
    event.preventDefault();
    event.stopPropagation();
    if (!shownOpen) {
      stops.stop(quickStop!.target);
      return;
    }
    setOpen(false);
    toggle.current?.focus();
  };
  return (
    <div ref={wrap} className="nowband-wrap">
      <p className="sr-only" role="status">
        {said}
      </p>
      <AnimatePresence initial={false}>
        {(head || liveThreads) && (
          <motion.section
            key="band"
            className="nowband"
            data-open={shownOpen}
            aria-label="Running in this chat"
            onKeyDown={onKeyDown}
            {...expand}
          >
            <div className="nb-head">
              <button
                ref={toggle}
                type="button"
                className="nb-toggle"
                aria-expanded={shownOpen}
                aria-controls={listId}
                onClick={() => setOpen(!shownOpen)}
              >
                {head && <RunningHeadline rows={rows} head={head} open={shownOpen} />}
                {liveThreads && (
                  <ThreadsSummary live={threads.live} alone={!head} open={shownOpen} />
                )}
                <span className="nb-chev" aria-hidden="true">
                  <ChevronIcon />
                </span>
              </button>
              {!shownOpen && quickStop && <StopButton stop={quickStop} stops={stops} compact />}
            </div>
            {shownOpen && (
              <div id={listId} className="nb-open">
                {rows.length > 0 && (
                  <ul className="nb-rows" aria-label="Running now">
                    {rows.map((row) => (
                      <Row
                        key={row.id}
                        row={row}
                        stops={stops}
                        now={now}
                        runView={runViews.get(row.id)}
                      />
                    ))}
                  </ul>
                )}
                {liveThreads && (
                  <ThreadRows
                    parentId={detail.conversation.id}
                    threads={threads}
                    onOpenChat={onOpenChat}
                    onFocusLost={noteFocusLost}
                  />
                )}
              </div>
            )}
            {stops.error && (
              <p className="nb-error" role="alert">
                {stops.error}
              </p>
            )}
          </motion.section>
        )}
      </AnimatePresence>
    </div>
  );
}
