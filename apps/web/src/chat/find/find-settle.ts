import { centreRange, inView } from './find-reveal.ts';

const STEADY_FRAMES = 3;
const MOST_FRAMES = 60;

export interface SettleTarget {
  view: HTMLElement;
  root: Element;
  range: Range;
  loading: boolean;
}

export interface MatchSettler {
  start(): void;
  stop(): void;
}

export function createMatchSettler(target: () => SettleTarget | null): MatchSettler {
  let frame = 0;
  let steady = 0;
  let spent = 0;

  function check() {
    frame = 0;
    const found = target();
    if (!found) return;
    const { view, root, range, loading } = found;
    if (inView(range, view)) {
      steady += 1;
    } else {
      centreRange(root, range, view);
      steady = 0;
    }
    if (!loading) spent += 1;
    if (!loading && (steady >= STEADY_FRAMES || spent >= MOST_FRAMES)) return;
    frame = requestAnimationFrame(check);
  }

  return {
    start() {
      steady = 0;
      spent = 0;
      if (frame === 0) frame = requestAnimationFrame(check);
    },
    stop() {
      cancelAnimationFrame(frame);
      frame = 0;
    },
  };
}
