export interface DragSample {
  y: number;
  time: number;
}

interface DragRelease {
  offset: number;
  velocity: number;
  height: number;
  locked: boolean;
}

const LOCKED_RESISTANCE = 0.15;
const DISMISS_SHARE = 0.3;
const DISMISS_DISTANCE = 160;
const FLING_VELOCITY = 0.5;
const FLING_MIN_OFFSET = 24;
const REVERSE_VELOCITY = -0.15;
const VELOCITY_WINDOW_MS = 100;

export function dragOffset(distance: number, locked: boolean): number {
  if (distance <= 0) return 0;
  return locked ? distance * LOCKED_RESISTANCE : distance;
}

export function dragVelocity(samples: readonly DragSample[]): number {
  const last = samples.at(-1);
  if (!last) return 0;
  const first = samples.find((sample) => last.time - sample.time <= VELOCITY_WINDOW_MS) ?? last;
  const elapsed = last.time - first.time;
  return elapsed > 0 ? (last.y - first.y) / elapsed : 0;
}

export function dragOutcome({
  offset,
  velocity,
  height,
  locked,
}: DragRelease): 'dismiss' | 'settle' {
  if (locked || offset <= 0 || velocity < REVERSE_VELOCITY) return 'settle';
  if (velocity >= FLING_VELOCITY && offset >= FLING_MIN_OFFSET) return 'dismiss';
  return offset >= Math.min(height * DISMISS_SHARE, DISMISS_DISTANCE) ? 'dismiss' : 'settle';
}
