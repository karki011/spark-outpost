import './status-marks.css';
import type { ReactNode } from 'react';

export type StatusMarkKind =
  'needs' | 'working' | 'review' | 'held' | 'done' | 'stopped' | 'flag' | 'quiet';

const line = { fill: 'none', stroke: 'currentColor', strokeLinecap: 'round' } as const;

const SHAPES: Record<StatusMarkKind, ReactNode> = {
  needs: (
    <>
      <path d="M6 1.9v4.9" {...line} strokeWidth="2" />
      <circle cx="6" cy="10" r="1.15" fill="currentColor" />
    </>
  ),
  working: <circle cx="6" cy="6" r="3.6" fill="currentColor" />,
  review: (
    <>
      <circle cx="6" cy="6" r="4.4" {...line} strokeWidth="1.3" />
      <circle cx="6" cy="6" r="2" fill="currentColor" />
    </>
  ),
  held: <path d="M4.1 2.8v6.4M7.9 2.8v6.4" {...line} strokeWidth="1.9" />,
  done: <path d="m2.3 6.5 2.5 2.5 4.9-5.8" {...line} strokeWidth="1.8" strokeLinejoin="round" />,
  stopped: <path d="m3 3 6 6M9 3 3 9" {...line} strokeWidth="1.8" />,
  flag: (
    <path
      d="M3.2 10.6V1.8M3.2 2.4h6l-1.7 2.3 1.7 2.3h-6"
      {...line}
      strokeWidth="1.4"
      strokeLinejoin="round"
    />
  ),
  quiet: <circle cx="6" cy="6" r="3.6" {...line} strokeWidth="1.3" />,
};

export function StatusMark({ kind }: { kind: StatusMarkKind }) {
  return (
    <span className="status-mark" data-mark={kind} aria-hidden="true">
      <svg width="12" height="12" viewBox="0 0 12 12">
        {SHAPES[kind]}
      </svg>
    </span>
  );
}
