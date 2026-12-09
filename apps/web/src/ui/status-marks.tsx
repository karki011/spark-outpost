import './status-marks.css';
import type { ReactNode } from 'react';

export type StatusMarkKind =
  'needs' | 'working' | 'review' | 'held' | 'done' | 'stopped' | 'flag' | 'quiet';

const line = { fill: 'none', stroke: 'currentColor', strokeLinecap: 'round' } as const;

const SHAPES: Record<StatusMarkKind, ReactNode> = {
  needs: (
    <>
      <path d="M6 1.5v5.6" {...line} strokeWidth="2.2" />
      <circle cx="6" cy="10.2" r="1.25" fill="currentColor" />
    </>
  ),
  working: <circle cx="6" cy="6" r="4.5" fill="currentColor" />,
  review: (
    <>
      <circle cx="6" cy="6" r="4.7" {...line} strokeWidth="1.2" />
      <circle cx="6" cy="6" r="2.3" fill="currentColor" />
    </>
  ),
  held: <path d="M4 2.2v7.6M8 2.2v7.6" {...line} strokeWidth="2" />,
  done: <path d="m1.7 6.4 2.9 2.9 5.7-6.6" {...line} strokeWidth="1.8" strokeLinejoin="round" />,
  stopped: <path d="m2.4 2.4 7.2 7.2M9.6 2.4l-7.2 7.2" {...line} strokeWidth="1.8" />,
  flag: (
    <path
      d="M3.2 10.6V1.8M3.2 2.4h6l-1.7 2.3 1.7 2.3h-6"
      {...line}
      strokeWidth="1.4"
      strokeLinejoin="round"
    />
  ),
  quiet: <circle cx="6" cy="6" r="3.9" {...line} strokeWidth="1.3" />,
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
