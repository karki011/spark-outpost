import { settlePreview } from '../memory/history/service.ts';
import { saveReviews } from '../persistence/chat-reviews.ts';
import {
  finishSuggestionRun,
  saveSuggestions,
  suggestionStepByRun,
} from '../persistence/chat-suggestions.ts';
import type { Db } from '../persistence/db.ts';
import type { Lease } from '../persistence/jobs.ts';
import type { TurnDeps } from '../workflow/agent-turn.ts';
import { executeChildRun } from '../workflow/execute-run.ts';
import { failedReviews, parseReviewReply } from './review-parse.ts';
import { advanceSuggestions } from './service.ts';
import { parseSuggestReply } from './suggest-parse.ts';

const FAILED = 'Spark could not read the answer about your chats. Try again.';

export async function settleSuggestionRun(
  db: Db,
  runId: string,
  text: string | null,
  runError: string | null,
): Promise<void> {
  const step = await suggestionStepByRun(db, runId);
  if (!step) return;
  const { workspaceId, input } = step;
  if (input.step === 'suggest') {
    const suggestions = text === null ? null : parseSuggestReply(text, input.sent);
    if (suggestions) await saveSuggestions(db, workspaceId, suggestions);
    await finishSuggestionRun(db, runId, suggestions ? null : (runError ?? FAILED));
    return;
  }
  const reviews = text === null ? failedReviews(input.sent) : parseReviewReply(text, input.sent);
  await saveReviews(db, workspaceId, reviews);
  const nothingRead = reviews.every((review) => review.state === 'failed');
  await finishSuggestionRun(db, runId, nothingRead ? (runError ?? FAILED) : null);
  if (input.previewId) await settlePreview(db, workspaceId);
  if (nothingRead) return;
  await advanceSuggestions(db, workspaceId, input.refresh).catch((error: unknown) =>
    console.error('Could not continue looking at chats for suggestions', error),
  );
}

export async function executeSuggestionRun(deps: TurnDeps, lease: Lease): Promise<void> {
  const result = await executeChildRun(deps, lease);
  if (result.outcome === 'lease_lost') return;
  const text = result.outcome === 'succeeded' ? result.text : null;
  await settleSuggestionRun(deps.db, lease.runId, text, result.error ?? null);
}
