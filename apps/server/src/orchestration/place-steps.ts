import { PLACE_STEPS } from '@spark-outpost/contracts';
import type { Append } from '../workflow/agent-turn.ts';
import { runEvents } from '../workflow/run-events.ts';
import type { PlacePhase } from './chat-place.ts';

type Stage = 'fetch' | 'worktree' | 'dependencies';

const STAGE_OF: Record<PlacePhase, Stage> = {
  fetch: 'fetch',
  worktree: 'worktree',
  copy: 'dependencies',
  install: 'dependencies',
};

export interface PlaceSteps {
  enter(phase: PlacePhase): void;
  close(cut: boolean): Promise<void>;
  timings(): string | null;
}

export function placeSteps(append: Append, now: () => number = Date.now): PlaceSteps {
  const spent = new Map<Stage, number>();
  let open: { stage: Stage; since: number } | null = null;
  let written: Promise<unknown> = Promise.resolve();
  const write = (event: Parameters<Append>[0]) => {
    written = written.then(() => append(event)).catch(() => undefined);
  };
  const finish = (cut: boolean) => {
    if (!open) return;
    const { stage, since } = open;
    const at = now();
    spent.set(stage, (spent.get(stage) ?? 0) + at - since);
    write(runEvents.stepFinished(PLACE_STEPS[stage], cut ? { interrupted: true } : undefined, at));
    open = null;
  };
  return {
    enter(phase) {
      const stage = STAGE_OF[phase];
      if (open?.stage === stage) return;
      finish(false);
      open = { stage, since: now() };
      write(runEvents.stepStarted(PLACE_STEPS[stage], undefined, open.since));
    },
    async close(cut) {
      finish(cut);
      await written;
    },
    timings() {
      if (spent.size === 0) return null;
      return [...spent].map(([stage, ms]) => `${stage}_ms=${Math.round(ms)}`).join(' ');
    },
  };
}
