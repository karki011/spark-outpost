import './turn.css';
import { useCallback, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import type { Run } from '@spark-outpost/contracts';
import { AgentMark as AgentTile } from '../../brand/ProviderMark.tsx';
import { ChevronIcon, WarnIcon } from '../../ui/icons.tsx';
import { formatTokens } from '../composer/model-options.ts';
import { ActivityScout } from '../../brand/ActivityMark.tsx';
import { stepKind } from '../status/step-activity.ts';
import { useLiveHead } from '../status/status-context.ts';
import { QuietNote } from '../status/QuietNote.tsx';
import { clockText } from '../status/status-text.ts';
import { thoughtText } from '../thought-text.ts';
import { useElapsed, useNow } from '../status/use-status-line.ts';
import { usePaneId } from '../split/chat-pane.ts';
import { usageWaitLine } from '../wait-label.ts';
import { STARTING_HOLD_MS, type LeadStep } from './live-label.ts';
import type { LineStops } from './use-line-stops.ts';

export function agentChanged(run: Run, previous: Run | null): boolean {
  if (!previous) return false;
  if (previous.provider !== run.provider) return true;
  const before = previous.usedModel ?? previous.model;
  const now = run.usedModel ?? run.model;
  return Boolean(before && now && before !== now);
}

interface AgentMarkProps {
  provider: string;
  name: string;
  model: string | null;
}

export function AgentMark({ provider, name, model }: AgentMarkProps) {
  return (
    <p className="agent-mark">
      <AgentTile provider={provider} size={16} />
      <span>
        {name}
        {model && <span className="agent-mark-model"> · {model}</span>}
      </span>
    </p>
  );
}

function sinceText(now: number, since: number | null): string | null {
  return since !== null && Number.isFinite(since) ? clockText(Math.max(0, now - since)) : null;
}

function scoutAction(step: LeadStep) {
  if (step.repeatsRow || /^Test(ing)?\b/i.test(step.label)) return 'run';
  const kind = stepKind(step.label.split(/\s+/, 1)[0]);
  if (kind === 'read' || kind === 'search') return 'scan';
  if (kind === 'edit' || kind === 'run') return kind;
  return 'think';
}

function WorkingNow({ step, clock }: { step: LeadStep; clock: string | null }) {
  return (
    <>
      <b>{step.label}</b>
      {clock && <span className="turn-working-meta"> · {clock}</span>}
      <QuietNote since={step.quietSince} className="turn-working-meta" prefix=" · " />
      {step.repeating && (
        <>
          {' · '}
          <span className="turn-working-repeat">
            <WarnIcon />
            {step.repeating}
          </span>
        </>
      )}
    </>
  );
}

function EscHint({ hint }: { hint: string }) {
  return (
    <span>
      <kbd>Esc</kbd> <span className="turn-working-hint">{hint}</span>
    </span>
  );
}

function useFocusKeptOnLine(hasThought: boolean, headRef: ReturnType<typeof useLiveHead>) {
  const line = useRef<HTMLDivElement | null>(null);
  const focused = useRef(false);
  const setLine = useCallback(
    (element: HTMLDivElement | null) => {
      line.current = element;
      return headRef(element);
    },
    [headRef],
  );
  useLayoutEffect(() => {
    if (hasThought || !focused.current) return;
    focused.current = false;
    if (!line.current?.contains(document.activeElement)) line.current?.focus();
  }, [hasThought]);
  const track = {
    onFocus: () => {
      focused.current = true;
    },
    onBlur: () => {
      focused.current = false;
    },
  };
  return { setLine, track };
}

export function WorkingLine({
  run,
  step,
  onViewSparks,
  stops,
  crew = false,
}: {
  run: Run;
  step: LeadStep;
  onViewSparks?: (() => void) | undefined;
  stops?: LineStops | undefined;
  crew?: boolean;
}) {
  const headRef = useLiveHead(run.id);
  const now = useNow(true);
  const [showThought, setShowThought] = useState(false);
  const thoughtId = usePaneId(useId());
  const { setLine, track } = useFocusKeptOnLine(Boolean(step.thought), headRef);
  const stepClock = sinceText(now, step.since);
  const startedAt = Date.parse(run.startedAt ?? run.createdAt);
  const turnClock = sinceText(now, startedAt);
  const tokens = run.usage?.tokens?.total ?? null;
  const thought = step.thought;
  const sparkStop = step.onSparks ? (stops?.sparks ?? null) : null;
  const stopError = sparkStop?.error ?? stops?.turn.error ?? null;
  const hint = sparkStop ? 'stops the turn' : 'to stop';
  const usageWait =
    run.status === 'queued' && run.usageWaitUntil ? usageWaitLine(run.usageWaitUntil) : null;
  const settled = useElapsed(STARTING_HOLD_MS);
  const held = step.before === 'prompt' && !usageWait && !settled;
  return (
    <>
      <div className="turn-working" ref={setLine} tabIndex={-1} {...track}>
        <span className="turn-working-main" data-held={held || undefined}>
          {!crew && <ActivityScout action={scoutAction(step)} />}
          {usageWait ? (
            <span className="turn-working-now">{usageWait}</span>
          ) : thought ? (
            <button
              type="button"
              className="turn-working-now turn-working-toggle"
              aria-expanded={showThought}
              aria-controls={thoughtId}
              onClick={() => setShowThought(!showThought)}
            >
              <WorkingNow step={step} clock={stepClock} />
              <ChevronIcon />
            </button>
          ) : (
            <span className="turn-working-now">
              <WorkingNow step={step} clock={stepClock} />
            </span>
          )}
          <span className="turn-working-turn" hidden={usageWait !== null}>
            {turnClock && (step.since === null || Math.abs(step.since - startedAt) >= 1000) && (
              <> · Turn {turnClock}</>
            )}
            {tokens !== null && tokens > 0 && <> · {formatTokens(tokens)} tokens</>}
          </span>
        </span>
        <span className="turn-working-actions">
          {step.onSparks && onViewSparks && (
            <button
              type="button"
              className="btn ghost sm"
              aria-label="View what the Sparks are doing"
              onClick={onViewSparks}
            >
              View
            </button>
          )}
          {sparkStop && (
            <button
              type="button"
              className="btn ghost sm"
              disabled={sparkStop.stopping}
              onClick={sparkStop.stop}
            >
              {sparkStop.stopping ? 'Stopping…' : sparkStop.label}
            </button>
          )}
          {stopError && (
            <span className="turn-working-error" role="alert">
              {stopError}
            </span>
          )}
          {stops ? (
            <button
              type="button"
              className="btn ghost xs turn-working-stop"
              title={stops.turn.label}
              disabled={stops.turn.stopping}
              onClick={stops.turn.stop}
            >
              <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
                <rect x="0.5" y="0.5" width="9" height="9" rx="2" fill="currentColor" />
              </svg>
              {stops.turn.stopping ? 'Stopping…' : <EscHint hint={hint} />}
            </button>
          ) : (
            <span className="turn-working-stop">
              <EscHint hint={hint} />
            </span>
          )}
        </span>
      </div>
      {thought && showThought && (
        <div
          id={thoughtId}
          className="step-thought turn-working-thought"
          role="group"
          aria-label="Thinking"
          tabIndex={0}
          {...track}
        >
          {thoughtText(thought)}
        </div>
      )}
    </>
  );
}

export function TurnMeta({ children }: { children: ReactNode }) {
  return (
    <div className="turn-meta" role="group" aria-label="Turn actions and details">
      {children}
    </div>
  );
}
