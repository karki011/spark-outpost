import { z } from 'zod';
const GITHUB_LOGIN = /^[a-z0-9](?:[a-z0-9-]{0,38})(?:\[bot\])?$/;

export const githubLoginSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(GITHUB_LOGIN, 'Enter a GitHub login, like coderabbitai[bot].');

export const goalKeySchema = z
  .string()
  .trim()
  .toLowerCase()
  .max(420)
  .regex(
    /^[a-z0-9.-]+(?::\d+)?\/[a-z0-9-]+\/[a-z0-9_.-]+(?:#[1-9]\d*)?$/,
    'Enter owner/repository or host/owner/repository.',
  );

export const prGoalSchema = z.object({
  score: z.object({ bot: githubLoginSchema, minimum: z.number().int().min(1).max(5) }).nullable(),
  cap: z.number().int().positive().max(999).nullable(),
});
export type PrGoal = z.infer<typeof prGoalSchema>;
export const prGoalsSchema = z.record(goalKeySchema, prGoalSchema);
export type PrGoals = z.infer<typeof prGoalsSchema>;
export const prGoalEditSchema = z.object({ target: goalKeySchema, goal: prGoalSchema.nullable() });
export type PrGoalEdit = z.infer<typeof prGoalEditSchema>;

export function goalFor(goals: PrGoals, repo: string, number: number) {
  const key = repo.toLowerCase();
  return goals[key + '#' + number] ?? goals[key] ?? null;
}
export const scoreResultSchema = z.object({
  bot: githubLoginSchema,
  minimum: z.number().int().min(1).max(5),
  unavailable: z.boolean().optional(),
  actual: z.number().int().min(0).max(5).nullable(),
});
export type ScoreResult = z.infer<typeof scoreResultSchema>;
export function scoreMet(score: ScoreResult) {
  return !score.unavailable && score.actual !== null && score.actual >= score.minimum;
}
export function scoreLabel(score: ScoreResult) {
  const actual = score.actual === null ? 'no score' : score.actual + '/5';
  if (score.unavailable)
    return score.bot + ' unavailable' + (score.actual === null ? '' : ' · last seen ' + actual);
  if (scoreMet(score)) return score.bot + ' ' + actual + ' · goal met';
  return score.bot + ' ' + actual + ' · needs ' + score.minimum + '/5';
}
