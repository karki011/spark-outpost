import type { AgentDefinition } from './agents.ts';

export const FIRST_WORDS_LIMIT_MS = 5_000;
const CHECK_EVERY_MS = 50;
const ANSWERS_ONLY_THE_NEWEST = /luna/i;

export function needsFirstWords(
  definition: Pick<AgentDefinition, 'repoStyle'>,
  model: string | null | undefined,
): boolean {
  return definition.repoStyle === 'codex' && ANSWERS_ONLY_THE_NEWEST.test(model ?? '');
}

export async function firstWords(
  started: () => boolean,
  signal: AbortSignal,
  limitMs = FIRST_WORDS_LIMIT_MS,
): Promise<boolean> {
  const until = Date.now() + limitMs;
  while (!started() && !signal.aborted && Date.now() < until) {
    await new Promise((resolve) => setTimeout(resolve, CHECK_EVERY_MS));
  }
  return !signal.aborted;
}
