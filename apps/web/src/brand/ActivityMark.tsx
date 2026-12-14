import './activity-mark.css';
import { SCOUT_ANTENNA, SCOUT_BODY, SCOUT_SPARK } from './scout-shape.ts';

export function Firefly({ size = 14 }: { size?: number } = {}) {
  return (
    <svg
      className="activity-firefly"
      width={size}
      height={size}
      viewBox="0 0 16 16"
      aria-hidden="true"
    >
      <circle cx="8" cy="8" r="3" />
      <path d="M8 0 9 2 11 3 9 4 8 6 7 4 5 3 7 2Z" />
    </svg>
  );
}

export function ActivityScout({ action }: { action: 'think' | 'scan' | 'edit' | 'run' }) {
  return (
    <svg
      className="activity-scout"
      data-action={action}
      width="22"
      height="22"
      viewBox="0 0 64 64"
      aria-hidden="true"
    >
      <g>
        <path
          d={SCOUT_ANTENNA}
          fill="none"
          stroke="var(--accent)"
          strokeWidth="3"
          strokeLinecap="round"
        />
        <path className="activity-star" d={SCOUT_SPARK} fill="var(--warn)" />
        <path d={SCOUT_BODY} />
        <g className="activity-eyes" fill="var(--scout-eye)">
          <rect x="22.5" y="32" width="5.6" height="11" rx="2.8" />
          <rect x="35.9" y="32" width="5.6" height="11" rx="2.8" />
        </g>
      </g>
    </svg>
  );
}
