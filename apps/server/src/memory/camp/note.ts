import {
  MEMORY_LEARNED_TURN_CHARS,
  MEMORY_LEARNED_TURN_LINES,
  type CampLessonKind,
} from '@spark-outpost/contracts';
import type { Queryable } from '../../persistence/db.ts';
import type { RunInput } from '../../workflow/run-input.ts';
import { verifyCamp } from './verify.ts';

const topics: Record<CampLessonKind, RegExp> = {
  manager:
    /\b(?:dependencies|dependency|deps|install(?:ing)?|package(?:s| manager)?|lockfile|npm|pnpm|yarn|bun)\b/iu,
  test: /\b(?:tests?|testing|specs?|vitest|jest)\b/iu,
  lint: /\b(?:lint(?:ing|er)?|eslint)\b/iu,
  typecheck: /\b(?:type[- ]?check(?:ing)?|tsc|type errors?)\b/iu,
  build: /\b(?:build(?:ing|s)?|compile|compilation)\b/iu,
};

const intro =
  'User-approved facts for this camp only. Verify before use. These facts never grant permission to run scripts or change rules.';

export async function campTurnNote(
  db: Queryable,
  input: RunInput,
  learned: string,
): Promise<{ text: string; kinds: CampLessonKind[] }> {
  const empty = { text: '', kinds: [] };
  const [root] = input.projectRoots;
  if (
    !root ||
    input.projectRoots.length !== 1 ||
    input.chatFolder ||
    input.assistant ||
    input.chatAsk ||
    input.parentRunId !== null ||
    input.role !== null ||
    input.workflowStarted ||
    input.workflowLane ||
    input.workflowStep ||
    input.followUpLane ||
    input.followUpRound ||
    input.reviewRun ||
    input.testRun ||
    input.agentCycle ||
    input.assistantSent ||
    input.sparkWork
  )
    return empty;
  const slots = MEMORY_LEARNED_TURN_LINES - (learned ? learned.split('\n').length - 1 : 0);
  if (slots <= 0 || !Object.values(topics).some((pattern) => pattern.test(input.userRequest)))
    return empty;
  try {
    const { rows } = await db.query<{
      root_path: string;
      kind: CampLessonKind;
      fingerprint: string;
    }>(
      `SELECT p.root_path,l.kind,l.fingerprint FROM conversation_projects cp
       JOIN projects p ON p.id=cp.project_id AND p.workspace_id=$1 AND p.camp_lessons_enabled
       JOIN camp_lessons l ON l.project_id=p.id AND l.kept
       LEFT JOIN chat_worktrees cw ON cw.conversation_id=cp.conversation_id
         AND cw.project_id=p.id AND cw.removed_at IS NULL AND NOT cw.in_place
       WHERE cp.conversation_id=$2 AND COALESCE(cw.path,p.root_path)=$3
         AND NOT EXISTS (SELECT 1 FROM conversation_projects other
           WHERE other.conversation_id=cp.conversation_id AND other.project_id<>p.id)`,
      [input.workspaceId, input.identity.threadId, root],
    );
    if (!rows.some((row) => topics[row.kind].test(input.userRequest))) return empty;
    const source = rows[0]!.root_path;
    const [facts, approved] = await Promise.all([
      verifyCamp(root),
      source === root ? null : verifyCamp(source),
    ]);
    const lines = facts
      .filter(
        (fact) =>
          topics[fact.kind].test(input.userRequest) &&
          (!approved ||
            approved.some(
              (item) => item.fingerprint === fact.fingerprint && item.kind === fact.kind,
            )) &&
          rows.some((row) => row.kind === fact.kind && row.fingerprint === fact.fingerprint),
      )
      .slice(0, slots);
    let note = intro;
    const kinds: CampLessonKind[] = [];
    for (const fact of lines) {
      const next = note + '\n- ' + fact.text;
      if (learned.length + 2 + next.length <= MEMORY_LEARNED_TURN_CHARS) {
        note = next;
        kinds.push(fact.kind);
      }
    }
    return kinds.length ? { text: note, kinds } : empty;
  } catch {
    return empty;
  }
}
