import { z } from 'zod';
import { nextRuns } from './crew-schedule.ts';

export const checkCondition = z.enum(['passing', 'approved', 'both']);
export const conditionLabels = {
  passing: 'When CI passes',
  approved: 'When approved',
  both: 'When CI passes and PR is approved',
};
export const checkTiming = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('once'), at: z.iso.datetime({ offset: true }) }),
  z.object({ kind: z.literal('checks') }),
  z.object({ kind: z.literal('until'), condition: checkCondition }),
  z.object({ kind: z.literal('weekdays'), time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/) }),
]);
export type CheckTiming = z.infer<typeof checkTiming>;
const timeZone = z
  .string()
  .min(1)
  .max(100)
  .refine((timeZone) => {
    try {
      new Intl.DateTimeFormat('en', { timeZone });
      return true;
    } catch {
      return false;
    }
  });
export const checkPlan = z.object({
  timing: checkTiming,
  zone: timeZone.optional(),
  lookout: z.boolean(),
  head: z.string().min(7).max(64),
});
export type CheckPlan = z.infer<typeof checkPlan>;
export const checkEdit = z.object({
  version: z.uuid().nullable(),
  change: z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('save'), plan: checkPlan }),
    z.object({ kind: z.enum(['pause', 'resume', 'remove']) }),
  ]),
});
export type CheckEdit = z.infer<typeof checkEdit>;
export const checkState = checkPlan.extend({
  version: z.uuid(),
  paused: z.boolean(),
  next: z.string().nullable(),
  zone: z.string(),
  requested: z.string().nullable(),
  checksGraceUntil: z.iso.datetime().optional(),
  finished: z.boolean(),
});
export type CheckState = z.infer<typeof checkState>;
export const checkResult = z.object({
  id: z.uuid(),
  message: z.string(),
  at: z.string(),
  late: z.boolean(),
  quiet: z.boolean(),
});
export type PrCheckResult = z.infer<typeof checkResult>;
export function checkTimes(timing: CheckTiming, now: Date, zone?: string) {
  if (timing.kind === 'checks' || timing.kind === 'until') return [];
  if (timing.kind === 'once') return [new Date(timing.at).toISOString()];
  return nextRuns(
    {
      every: 1,
      unit: 'days',
      days: [1, 2, 3, 4, 5],
      from: timing.time,
      to: null,
      anchor: '1970-01-01',
    },
    now,
    3,
    zone,
  ).map((d) => d.toISOString());
}
