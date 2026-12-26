import { memoryLineProblem, memoryLineText } from '@spark-outpost/contracts';
import { loosensSafety } from '../../suggestions/loosens.ts';
import { looksSecret } from '../line-text.ts';

export type WordingProblem = 'invalid' | 'secret' | 'unsafe';

export function wordingProblem(text: string): WordingProblem | null {
  if (memoryLineProblem(text)) return 'invalid';
  if (looksSecret(text) || looksSecret(memoryLineText(text))) return 'secret';
  return loosensSafety(text) ? 'unsafe' : null;
}
