import { ABOUT_ME_ACTIVITY, type AboutMeActivity, type RunEvent } from '@spark-outpost/contracts';
import { runEvents } from '../workflow/run-events.ts';

export type Captured = { outcome: 'added'; lineId: string; text: string } | { outcome: 'full' };

export function aboutMeActivity(runId: string, captured: Captured): RunEvent {
  const content: AboutMeActivity =
    captured.outcome === 'added'
      ? { lineId: captured.lineId, text: captured.text }
      : { full: true };
  const key = captured.outcome === 'added' ? captured.lineId : `full:${runId}`;
  return runEvents.activity(`${ABOUT_ME_ACTIVITY}:${key}`, ABOUT_ME_ACTIVITY, content);
}
