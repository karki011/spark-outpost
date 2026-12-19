import type * as acp from '@agentclientprotocol/sdk/unstable';
import { z } from 'zod';
import { objectFields } from './object-fields.ts';

export const STOP_META = 'sparkV2Stop';
export const LATER_WORK_MS = 3_000;
export const UNREPORTED_STOP = 'unreported';

export type TurnStop = acp.StopReason | typeof UNREPORTED_STOP;

const stopSchema = z.object({
  reasonReported: z.boolean().optional(),
  liveTools: z.array(z.string()),
  childLiveTools: z.record(z.string(), z.array(z.string())).optional(),
  laterPrompts: z.number().int().nonnegative().optional(),
});

export type StopFacts = z.infer<typeof stopSchema>;

export function stopMeta(facts: StopFacts): Record<string, StopFacts> {
  return { [STOP_META]: facts };
}

function stopFacts(meta: unknown): StopFacts | null {
  const parsed = stopSchema.safeParse(objectFields(meta)[STOP_META]);
  return parsed.success ? parsed.data : null;
}

export function turnStop(response: Pick<acp.PromptResponse, 'stopReason' | '_meta'>): TurnStop {
  return stopFacts(response._meta)?.reasonReported === false
    ? UNREPORTED_STOP
    : response.stopReason;
}

export interface LiveTools {
  own: ReadonlySet<string>;
  ofChild(sessionId: string): ReadonlySet<string>;
}

export function liveToolsOf(meta: unknown): LiveTools | null {
  const facts = stopFacts(meta);
  if (!facts) return null;
  const children = facts.childLiveTools ?? {};
  return {
    own: new Set(facts.liveTools),
    ofChild: (sessionId) => new Set(children[sessionId] ?? []),
  };
}

export function mayStartLaterWork(meta: unknown): boolean {
  return (stopFacts(meta)?.laterPrompts ?? 0) > 0;
}

export function finishedWork(stop: TurnStop): boolean {
  return stop === 'end_turn' || stop === UNREPORTED_STOP;
}
