import '../automated/automated-turn.css';
import { useState, type ReactNode } from 'react';
import type { QuietTick, Run } from '@spark-outpost/contracts';
import { CheckIcon, ChevronIcon } from '../../ui/icons.tsx';
import { usePaneId } from '../split/chat-pane.ts';
import { quietTicksLine, tickLine, tickTime } from './quiet-tick-model.ts';

interface QuietTicksProps {
  tick: QuietTick;
  runs: readonly Run[];
  render: (run: Run) => ReactNode;
}

interface FoldProps {
  id: string;
  line: string;
  children: ReactNode;
  className?: string;
}

function Fold({ id, line, children, className = '' }: FoldProps) {
  const [open, setOpen] = useState(false);
  const bodyId = usePaneId(id);
  return (
    <div className={`auto-turn ${className}`.trim()} data-open={open}>
      <div className="auto-turn-row">
        <button
          type="button"
          className="auto-turn-toggle"
          aria-expanded={open}
          aria-controls={bodyId}
          onClick={() => setOpen(!open)}
        >
          <ChevronIcon />
          <span className="auto-turn-ic" aria-hidden="true">
            <CheckIcon />
          </span>
          <span>{line}</span>
        </button>
      </div>
      <div id={bodyId} className="round-group-body" hidden={!open}>
        {children}
      </div>
    </div>
  );
}

export function QuietTicks({ tick, runs, render }: QuietTicksProps) {
  const line = quietTicksLine(tick.workflowName, runs.length, tickTime(runs.at(-1)!));
  return (
    <Fold id={`quiet-ticks-${runs[0]!.id}`} line={line} className="round-group quiet-ticks">
      {runs.map((run) => (
        <Fold key={run.id} id={`quiet-tick-${run.id}`} line={tickLine(tickTime(run))}>
          {render(run)}
        </Fold>
      ))}
    </Fold>
  );
}
