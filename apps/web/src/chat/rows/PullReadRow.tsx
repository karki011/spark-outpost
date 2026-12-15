import { useId, useState } from 'react';
import { ChevronIcon } from '../../ui/icons.tsx';
import { RowIcon } from './RowIcon.tsx';
import { FailedWord, Spinner } from './RowStatus.tsx';
import type { PullReads } from './turn-rows.ts';

function countLabel(count: number) {
  return count === 1 ? '1 read' : `${count} reads`;
}

export function PullReadRow({ row, working }: { row: PullReads; working: boolean }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const counts = new Map<string, number>();
  let running = false;
  let incomplete = 0;
  for (const { section, status } of row.reads) {
    const state = status === 'running' && !working ? 'interrupted' : status;
    if (state === 'running') running = true;
    else if (state !== 'completed') incomplete++;
    const label = state === 'completed' ? section : `${section} · ${state}`;
    counts.set(label, (counts.get(label) ?? 0) + 1);
  }
  const verb = running
    ? 'Checking pull request'
    : incomplete
      ? 'Pull request'
      : 'Checked pull request';
  return (
    <>
      <button
        type="button"
        className="trow trow-group"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen(!open)}
      >
        {running ? <Spinner /> : <RowIcon name="read" />}
        <span className="trow-text">
          <b>
            {verb}
            {row.number}
          </b>{' '}
          · {countLabel(row.reads.length)}
        </span>
        <span className="trow-end">
          {incomplete > 0 && <FailedWord word={`${incomplete} incomplete`} />}
          <ChevronIcon />
        </span>
      </button>
      <div id={id} className="trow-card" hidden={!open}>
        {open &&
          [...counts].map(([label, count]) => (
            <div className="trow" key={label}>
              <span className="trow-text">{label}</span>
              <span className="trow-end">{countLabel(count)}</span>
            </div>
          ))}
      </div>
    </>
  );
}
