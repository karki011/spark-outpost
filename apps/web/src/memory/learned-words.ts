import {
  providerName,
  type MemoryLearnedEntry,
  type MemoryLearnedPause,
  type MemoryLearningState,
  type MemoryUndoResult,
} from '@spark-outpost/contracts';
import { countLabel } from '../ui/count-label.ts';

export const LEARNING_TITLE = 'Automatic learning';
export const LEARNING_LABEL = 'Learn formatting preferences automatically';
export const LEARNING_HINT =
  'When you ask for the same formatting several times, Spark saves a fixed line for it, such as “Keep replies short.” It only saves lines from a short built-in list. You can undo, edit or remove each one.';
export const NEEDS_SUGGESTIONS = 'Turn on Suggest things to remember to use this.';
export const NOTICE_TITLE = 'Before you turn this on';
export const NOTHING_LEARNED = 'Nothing learned yet.';
export const LEARNED_FULL = 'Learned lines are full. Remove one to learn another.';
export const NOT_SENT_WHILE_OFF = 'Not sent while automatic learning is off.';
export const KEEP_HINT = 'Saving makes this your own line.';
export const REMOVE_ALL = 'Remove all learned lines';

const PAUSED: Record<MemoryLearnedPause, string> = {
  stale: 'No new request in 90 days, so it is not sent.',
  conflict: 'You have since asked for the opposite, so it is not sent.',
  unsupported: 'The chats it came from are gone, so it is not sent.',
  duplicate: 'You saved this line yourself, so it is not sent twice.',
};

export function pausedWords(entry: MemoryLearnedEntry): string | null {
  return entry.paused ? PAUSED[entry.paused] : null;
}

function reader(state: MemoryLearningState): string {
  if (!state.provider) return 'your default AI provider';
  const provider = providerName(state.provider);
  return state.model ? `${provider} (${state.model})` : provider;
}

export function noticeLines(state: MemoryLearningState): string[] {
  const { limits } = state;
  return [
    `Spark finds repeated requests in the same daily read that makes suggestions. That read sends shortened excerpts of chats you typed in, with secrets hidden, to ${reader(state)}. Automatic learning sends nothing more.`,
    'The rest happens on this computer: Spark matches what you typed against its built-in list and saves the line here.',
    `A line is saved after ${limits.requests} requests on ${limits.days} different days, and for About me in ${limits.camps} camps as well. Each Spark and About me hold up to ${limits.scopeLines} learned lines, ${limits.workspaceLines} in all.`,
    `A chat gets up to ${limits.turnLines} learned lines. A line with no new request in ${limits.pauseDays} days is paused.`,
    'A learned line only shapes wording and layout. It never approves or allows anything.',
  ];
}

export function usageLine(state: MemoryLearningState): string {
  const saved = countLabel(state.saved, 'saved line');
  return `${saved} · ${state.learned} learned · ${state.paused} paused`;
}

export function removeAllQuestion(count: number): string {
  return `Remove ${countLabel(count, 'learned line')}? Spark will not learn them again.`;
}

const UNDO_PROBLEMS: Partial<Record<MemoryUndoResult['outcome'], string>> = {
  expired: 'Too old to undo. Remove it instead.',
  nothing: 'Nothing to undo.',
  changed: 'Edited since, not removed.',
};

export function undoProblem(result: MemoryUndoResult): string | null {
  return UNDO_PROBLEMS[result.outcome] ?? null;
}
