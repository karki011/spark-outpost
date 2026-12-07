import { saveReviews } from '../persistence/chat-reviews.ts';
import {
  finishSuggestionRun,
  saveSuggestions,
  suggestionStepByRun,
} from '../persistence/chat-suggestions.ts';
import type { Lease } from '../persistence/jobs.ts';
import type { TurnDeps } from '../workflow/agent-turn.ts';
import { executeChildRun } from '../workflow/execute-run.ts';
import { failedReviews, parseReviewReply } from './review-parse.ts';
import { advanceSuggestions } from './service.ts';
import { parseSuggestReply } from './suggest-parse.ts';

const FAILED = 'Spark could not read the answer about your chats. Try again.';

export async function executeSuggestionRun(deps: TurnDeps, lease: Lease): Promise<void> {
  const result = await executeChildRun(deps, lease);
  if (result.outcome === 'lease_lost') return;
  const step = await suggestionStepByRun(deps.db, lease.runId);
  if (!step) return;
  const { workspaceId, input } = step;
  const text = result.outcome === 'succeeded' ? result.text : null;
  if (input.step === 'suggest') {
    const suggestions = text === null ? null : parseSuggestReply(text, input.sent);
    if (suggestions) await saveSuggestions(deps.db, workspaceId, suggestions);
    await finishSuggestionRun(deps.db, lease.runId, suggestions ? null : (result.error ?? FAILED));
    return;
  }
  const reviews = text === null ? failedReviews(input.sent) : parseReviewReply(text, input.sent);
  await saveReviews(deps.db, workspaceId, reviews);
  const nothingRead = reviews.every((review) => review.state === 'failed');
  await finishSuggestionRun(deps.db, lease.runId, nothingRead ? (result.error ?? FAILED) : null);
  if (nothingRead) return;
  await advanceSuggestions(deps.db, workspaceId, input.refresh).catch((error: unknown) =>
    console.error('Could not continue looking at chats for suggestions', error),
  );
}
