import { z } from 'zod';
import { checkFindingSchema } from '@spark-outpost/contracts';
import { blocking } from './step.ts';

export const CHAT_CHECK_STAGE = `(
      SELECT jsonb_build_object('state', k.state, 'label', k.reviewer->>'label',
        'round', k.round, 'reason', k.reason,
        'fixing', k.fix_run_id IS NOT NULL AND k.round = 'check', 'findings', k.findings)
      FROM thread_checks k JOIN chat_asks a ON a.id = k.task_ask_id AND a.state = 'waiting'
      WHERE k.conversation_id = c.id ORDER BY k.created_at DESC, k.id DESC LIMIT 1
    )`;

const stageSchema = z.object({
  state: z.string(),
  label: z.string().nullable(),
  round: z.string().catch('check'),
  reason: z.string().nullable().catch(null),
  fixing: z.boolean(),
  findings: z.array(checkFindingSchema).catch([]),
});

function problems(count: number): string {
  return count === 1 ? '1 problem' : `${count} problems`;
}

type Stage = z.infer<typeof stageSchema>;

function fixWaiting(stage: Stage): boolean {
  return (
    stage.state === 'done' &&
    stage.round === 'check' &&
    !stage.fixing &&
    stage.reason === null &&
    blocking(stage.findings).length > 0
  );
}

export function checkRunning(stored: unknown): boolean {
  const stage = stageSchema.safeParse(stored).data;
  if (!stage) return false;
  return stage.state === 'pending' || stage.state === 'running' || fixWaiting(stage);
}

export function checkStageLine(stored: unknown): string | null {
  const stage = stageSchema.safeParse(stored).data;
  if (!stage) return null;
  const by = stage.label ?? 'another model';
  if (stage.state === 'pending' || stage.state === 'running') return `Checking with ${by}`;
  if (stage.fixing) return `Fixing ${problems(blocking(stage.findings).length)}`;
  if (fixWaiting(stage)) return `Waiting to fix ${problems(blocking(stage.findings).length)}`;
  return 'Finishing its check';
}
