import type { RunEvent } from '@spark-outpost/contracts';
import { aboutMeActivity, type Captured } from './activity.ts';

interface AboutMeCapture {
  captureAboutMe(workspaceId: string, runId: string): Promise<Captured | null>;
}

export async function keepAboutMe(
  store: AboutMeCapture,
  turn: { workspaceId: string; runId: string },
  append: (event: RunEvent) => Promise<unknown>,
): Promise<void> {
  const captured = await store.captureAboutMe(turn.workspaceId, turn.runId);
  if (captured) await append(aboutMeActivity(turn.runId, captured));
}
