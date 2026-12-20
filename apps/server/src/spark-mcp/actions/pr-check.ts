import { crewEditRefusal } from '../../crew/tool-offer.ts';
import { z } from 'zod';
import {
  checkCondition,
  conditionLabels,
  checkTimes,
  type CheckTiming,
  type SparkAction,
} from '@spark-outpost/contracts';
import { trackedPullsOf } from '../../persistence/tracked-pulls.ts';
import { editCheck } from '../../pr-tracking/check-ins.ts';
import { SparkToolError, type SparkToolContext } from '../tool.ts';
import { proposeAction } from './confirm.ts';

export const scheduleInput = z
  .object({
    repo: z.string().optional(),
    minutes: z.number().int().positive().max(525600).optional(),
    at: z.iso.datetime({ offset: true }).optional(),
    weekdays: z
      .string()
      .regex(/^([01]\d|2[0-3]):[0-5]\d$/)
      .optional(),
    until: checkCondition
      .optional()
      .describe('Stop after passing CI (passing), approval (approved), or both (both).'),
    checksFinish: z.literal(true).optional(),
    lookout: z.boolean().optional(),
  })
  .strict();

export async function proposeCheck(
  context: SparkToolContext,
  number: number | undefined,
  input: z.infer<typeof scheduleInput>,
) {
  const { workspaceId, conversationId } = context.scope;
  if (await crewEditRefusal(context.deps.db, context.scope))
    throw new SparkToolError('Schedule from a typed message in the main chat.');
  if (!conversationId) throw new SparkToolError('Schedule from a chat.');
  const pulls = await trackedPullsOf(context.deps.db, workspaceId, conversationId);
  const matches = pulls.filter(
    (p) =>
      p.prState === 'open' &&
      (number === undefined || p.number === number) &&
      (!input.repo || input.repo.toLowerCase() === (p.owner + '/' + p.repo).toLowerCase()),
  );
  const w = matches[0];
  if (!w || matches.length !== 1)
    throw new SparkToolError(
      'Choose one open PR tracked here. Specify owner/repo and number if ambiguous.',
    );
  if (!w.headSha) throw new SparkToolError('Refresh this PR to get its current revision first.');
  const now = new Date();
  if (
    [input.minutes, input.at, input.weekdays, input.checksFinish, input.until].filter(Boolean)
      .length !== 1
  )
    throw new SparkToolError('Choose one time or one stop condition.');
  const timing: CheckTiming = input.until
    ? { kind: 'until', condition: input.until }
    : input.weekdays
      ? { kind: 'weekdays', time: input.weekdays }
      : input.checksFinish
        ? { kind: 'checks' }
        : {
            kind: 'once',
            at: input.at ?? new Date(now.getTime() + input.minutes! * 60000).toISOString(),
          };
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const times = checkTimes(timing, now, zone);
  if (times[0] && Date.parse(times[0]) <= now.getTime())
    throw new SparkToolError('Choose a future time.');
  const lookout = input.lookout ?? false;
  const repo = w.owner + '/' + w.repo;
  const when = input.until
    ? conditionLabels[input.until] + ' (report once and stop)'
    : times.length
      ? times.map((t) => new Date(t).toLocaleString()).join(', ') +
        ' ' +
        Intl.DateTimeFormat().resolvedOptions().timeZone
      : 'when checks finish';
  const preview =
    (w.checkIn && !w.checkIn.finished ? 'Replace the current follow-up. ' : '') +
    repo +
    ' #' +
    w.number +
    ' · ' +
    w.headSha.slice(0, 7) +
    ' · ' +
    (input.weekdays ? 'Weekdays · ' : '') +
    when +
    ' · This chat' +
    (lookout ? ' and Lookout' : '');
  return proposeAction(
    context,
    {
      action: 'pr_check',
      watchId: w.id,
      repo,
      number: w.number,
      plan: { head: w.headSha, lookout, timing, zone },
      removedId: w.checkRemovedId ?? null,
      version: w.checkIn?.version ?? null,
      preview,
    },
    { alwaysAsk: true },
  );
}

export async function performCheck(
  context: SparkToolContext,
  action: Extract<SparkAction, { action: 'pr_check' }>,
) {
  const { workspaceId, conversationId } = context.scope;
  if (
    !conversationId ||
    !(await editCheck(context.deps.db, workspaceId, conversationId, action.watchId, {
      expectedRemoval: action.removedId ?? null,
      version: action.version,
      change: { kind: 'save', plan: action.plan },
    }))
  )
    throw new Error('PR, follow-up or due time changed. Review and schedule again.');
  return { message: 'Scheduled. ' + action.preview, url: null };
}
