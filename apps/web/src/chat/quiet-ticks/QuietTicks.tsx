import '../automated/automated-turn.css';
import { useState, type ReactNode } from 'react';
import type { QuietTick, Run } from '@spark-outpost/contracts';
import { CheckIcon, ChevronIcon } from '../../ui/icons.tsx';
import { usePaneId } from '../split/chat-pane.ts';
import { quietTicksLine, tickTime } from './quiet-tick-model.ts';

interface QuietTicksProps {
  tick: QuietTick;
  runs: readonly Run[];
  render: (run: Run) => ReactNode;
}

export function QuietTicks({ tick, runs, render }: QuietTicksProps) {
  const [open, setOpen] = useState(false);
  const bodyId = usePaneId(`quiet-ticks-${runs[0]!.id}`);
  const line = quietTicksLine(tick.workflowName, runs.length, tickTime(runs.at(-1)!));
  return (
    <div className="auto-turn round-group quiet-ticks" data-open={open}>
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
        {runs.map(render)}
      </div>
    </div>
  );
}
