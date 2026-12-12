import type { ReactNode } from 'react';
import type { FindingSeverity } from '@spark-outpost/contracts';

const SHAPES = {
  clock: (
    <>
      <circle cx="8" cy="8" r="6" />
      <path d="M8 4.8V8l2.2 1.4" />
    </>
  ),
  spin: (
    <>
      <circle cx="8" cy="8" r="6" opacity=".28" />
      <path d="M8 2a6 6 0 0 1 6 6" />
    </>
  ),
  check: (
    <>
      <circle cx="8" cy="8" r="6" />
      <path d="M5.4 8.2l1.8 1.8 3.4-3.8" />
    </>
  ),
  list: (
    <>
      <rect x="2.5" y="2.5" width="11" height="11" rx="2.5" />
      <path d="M5.2 6.2h5.6M5.2 9.8h3.6" />
    </>
  ),
  half: (
    <>
      <circle cx="8" cy="8" r="6" />
      <path d="M8 2a6 6 0 0 0 0 12z" fill="currentColor" />
    </>
  ),
  x: (
    <>
      <circle cx="8" cy="8" r="6" />
      <path d="M5.9 5.9l4.2 4.2M10.1 5.9l-4.2 4.2" />
    </>
  ),
  ring: <circle cx="8" cy="8" r="6" strokeDasharray="2.4 2.6" />,
  alert: (
    <>
      <path d="M8 2.6l5.8 10.2H2.2z" />
      <path d="M8 6.6v3M8 11.4v.1" />
    </>
  ),
  stop: <rect x="4.5" y="4.5" width="7" height="7" rx="1.5" fill="currentColor" />,
  file: (
    <>
      <path d="M4 2.5h5l3 3v8H4z" />
      <path d="M9 2.5v3h3" />
    </>
  ),
  term: (
    <>
      <rect x="2" y="3" width="12" height="10" rx="2" />
      <path d="M4.8 6.6L6.6 8 4.8 9.4M8.2 9.6h2.8" />
    </>
  ),
  search: (
    <>
      <circle cx="7.2" cy="7.2" r="4.2" />
      <path d="M10.4 10.4l3 3" />
    </>
  ),
  out: <path d="M6.5 3.5h-3v9h9v-3M9 3.5h3.5V7M12.3 3.7L7.5 8.5" />,
  again: <path d="M13 8a5 5 0 1 1-1.6-3.7M13 2.8v2.6h-2.6" />,
  run: (
    <>
      <circle cx="4" cy="4" r="1.6" />
      <circle cx="4" cy="12" r="1.6" />
      <circle cx="12" cy="8" r="1.6" />
      <path d="M4 5.6v4.8M5.6 4h2.2A2.6 2.6 0 0 1 10.4 6.6M5.6 12h2.2a2.6 2.6 0 0 0 2.6-2.6" />
    </>
  ),
  link: (
    <path d="M6.8 9.2a2.6 2.6 0 0 0 3.7 0l2-2a2.6 2.6 0 0 0-3.7-3.7l-.7.7M9.2 6.8a2.6 2.6 0 0 0-3.7 0l-2 2a2.6 2.6 0 0 0 3.7 3.7l.7-.7" />
  ),
  back: <path d="M10 3.5L5.500 8l4.500 4.500" />,
  msg: (
    <>
      <path d="M2.5 3.5h11v7.500h-6l-3 2.400V11h-2z" />
      <path d="M5.4 6.2h5.2M5.4 8.4h3.2" />
    </>
  ),
  reviews: (
    <>
      <circle cx="4.5" cy="4" r="1.6" />
      <circle cx="4.5" cy="12" r="1.6" />
      <circle cx="11.5" cy="12" r="1.6" />
      <path d="M4.5 5.600v4.800M11.500 10.400V7.500a2.500 2.500 0 0 0-2.500-2.500H7.500" />
    </>
  ),
} satisfies Record<string, ReactNode>;

export type ReviewIconName = keyof typeof SHAPES;

export function ReviewIcon({ name, size = 14 }: { name: ReviewIconName; size?: number }) {
  return (
    <svg
      className={name === 'spin' ? 'rv-ic rv-spin' : 'rv-ic'}
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {SHAPES[name]}
    </svg>
  );
}

const SEVERITY_SHAPE: Record<FindingSeverity, ReactNode> = {
  critical: <path d="M4.4 1h5.200L13 4.400v5.200L9.600 13H4.400L1 9.600V4.400z" />,
  high: <path d="M7 1.4l6 10.600H1z" />,
  medium: <path d="M7 1l6 6-6 6-6-6z" />,
  low: <circle cx="7" cy="7" r="4" />,
};

export function SeverityIcon({ severity }: { severity: FindingSeverity }) {
  return (
    <svg width="12" height="12" viewBox="0 0 14 14" fill="currentColor" aria-hidden="true">
      {SEVERITY_SHAPE[severity]}
    </svg>
  );
}
