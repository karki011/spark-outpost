import type { Queryable } from '../persistence/db.ts';
import {
  markRevertsNoted,
  unnotedReverts,
  type UnnotedRevert,
} from '../persistence/file-reverts.ts';
import { startsWithCommand, withAgentNote } from './agent-note.ts';
import type { RunInput } from './run-input.ts';

type NotedRevert = Pick<UnnotedRevert, 'runNumber' | 'path' | 'skipped'>;

function pathsByRun(reverts: readonly NotedRevert[]): Map<number, string[]> {
  const byRun = new Map<number, string[]>();
  for (const revert of reverts) {
    byRun.set(revert.runNumber, [...(byRun.get(revert.runNumber) ?? []), revert.path]);
  }
  return byRun;
}

export function revertNote(reverts: readonly NotedRevert[]): string {
  const restored = pathsByRun(reverts.filter((revert) => !revert.skipped));
  const skipped = pathsByRun(reverts.filter((revert) => revert.skipped));
  const lines = [
    ...[...restored].map(
      ([runNumber, paths]) =>
        `The user reverted these files to how they were before run ${runNumber}: ${paths.join(', ')}.`,
    ),
    ...[...skipped].map(
      ([runNumber, paths]) =>
        `These files changed after run ${runNumber} and were left as they are: ${paths.join(', ')}.`,
    ),
  ];
  return `${lines.join('\n')}\nRe-read them before editing.`;
}

export interface RevertNoted {
  input: RunInput;
  delivered(): Promise<void>;
}

export async function noteRevertedFiles(db: Queryable, input: RunInput): Promise<RevertNoted> {
  const none = { input, delivered: () => Promise.resolve() };
  if (input.parentRunId !== null || startsWithCommand(input)) return none;
  const reverts = await unnotedReverts(db, input.identity.threadId);
  if (reverts.length === 0) return none;
  return {
    input: withAgentNote(input, revertNote(reverts)),
    delivered: () => markRevertsNoted(db, reverts),
  };
}
