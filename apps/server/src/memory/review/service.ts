import {
  MEMORY_REVIEW_BATCHES_PER_DAY,
  type MemoryReviewWait,
  type MemorySuggestionsState,
} from '@spark-outpost/contracts';
import { hasConnectedProvider } from '../../persistence/chat-suggestions.ts';
import { withTransaction, type Db } from '../../persistence/db.ts';
import { hiddenRunProvider } from '../../persistence/hidden-run-provider.ts';
import { memoryHistoryEnabled } from '../../persistence/memory-preview.ts';
import {
  claimReviewDay,
  countChatsRead,
  finishReviewDay,
  lastReviewedAt,
  lockMemoryReview,
  memoryReviewSetting,
  reopenReviewDay,
  reviewOfDay,
  reviewState,
  setMemoryReviewEnabled,
  workspaceBusy,
} from '../../persistence/memory-review.ts';
import { sparkPaused } from '../../persistence/spark-pause.ts';
import { localDay } from '../../recap/week.ts';
import { consolidateLearned } from '../learned/service.ts';
import { deriveSuggestions, rescanSuggestions } from './derive.ts';
import { openMemorySuggestions } from './suggestions.ts';
import { resetSuppressions, dismissedSuppressions } from './suppress.ts';

export class MemorySuggestionsOffError extends Error {
  constructor(message = 'Turn on Suggest things to remember first.') {
    super(message);
  }
}

export interface DueReview {
  day: string;
  epoch: number;
  since: Date;
}

export async function setMemorySuggestions(
  db: Db,
  workspaceId: string,
  enabled: boolean,
  now = new Date(),
): Promise<void> {
  if (enabled && !(await memoryHistoryEnabled(db, workspaceId))) {
    throw new MemorySuggestionsOffError('Turn on Learn from past chats first.');
  }
  await withTransaction(db, async (client) => {
    await lockMemoryReview(client, workspaceId);
    await setMemoryReviewEnabled(client, workspaceId, enabled, now, localDay(now));
  });
}

export async function dueReview(db: Db, workspaceId: string, now: Date): Promise<DueReview | null> {
  const setting = await memoryReviewSetting(db, workspaceId);
  if (!setting.enabled || !setting.since) return null;
  await consolidateLearned(db, workspaceId, now);
  const today = localDay(now);
  if (await claimReviewDay(db, workspaceId, today, now)) {
    await deriveSuggestions(db, workspaceId, now);
  }
  const state = await reviewState(db, workspaceId);
  if (state.day !== today) return null;
  const review = await reviewOfDay(db, workspaceId, today);
  if (!review || review.finishedAt) return null;
  const due = { day: today, epoch: state.epoch, since: setting.since };
  if (state.batches < MEMORY_REVIEW_BATCHES_PER_DAY) return due;
  await finishReview(db, workspaceId, due, now);
  return null;
}

export async function reviewCurrent(
  db: Db,
  workspaceId: string,
  review: { day: string; epoch: number },
): Promise<boolean> {
  const [setting, state] = await Promise.all([
    memoryReviewSetting(db, workspaceId),
    reviewState(db, workspaceId),
  ]);
  return setting.enabled && state.epoch === review.epoch;
}

export async function recordReviewBatch(
  db: Db,
  workspaceId: string,
  review: { day: string; epoch: number },
  chats: number,
  now = new Date(),
): Promise<void> {
  await countChatsRead(db, workspaceId, review, chats);
  await deriveSuggestions(db, workspaceId, now);
}

export async function finishReview(
  db: Db,
  workspaceId: string,
  review: DueReview,
  now: Date,
): Promise<void> {
  await deriveSuggestions(db, workspaceId, now);
  await finishReviewDay(db, workspaceId, review, now);
}

export async function reopenReview(db: Db, workspaceId: string, now = new Date()): Promise<void> {
  const setting = await memoryReviewSetting(db, workspaceId);
  if (!setting.enabled) throw new MemorySuggestionsOffError();
  await reopenReviewDay(db, workspaceId, localDay(now));
}

export async function offerDismissedAgain(db: Db, workspaceId: string): Promise<void> {
  await withTransaction(db, async (client) => {
    await lockMemoryReview(client, workspaceId);
    await resetSuppressions(client, workspaceId);
    await rescanSuggestions(client, workspaceId);
  });
}

async function waitOf(db: Db, workspaceId: string): Promise<MemoryReviewWait | null> {
  const [provider, connected, paused, busy] = await Promise.all([
    hiddenRunProvider(db, workspaceId),
    hasConnectedProvider(db, workspaceId),
    sparkPaused(db, workspaceId),
    workspaceBusy(db, workspaceId),
  ]);
  if (!provider || !connected) return 'no_provider';
  if (paused) return 'paused';
  return busy ? 'busy' : null;
}

export async function memorySuggestionsState(
  db: Db,
  workspaceId: string,
  now = new Date(),
): Promise<MemorySuggestionsState> {
  const [historyEnabled, setting, state, reviewedAt, dismissed] = await Promise.all([
    memoryHistoryEnabled(db, workspaceId),
    memoryReviewSetting(db, workspaceId),
    reviewState(db, workspaceId),
    lastReviewedAt(db, workspaceId),
    dismissedSuppressions(db, workspaceId),
  ]);
  const today = localDay(now);
  const review =
    setting.enabled && state.day === today ? await reviewOfDay(db, workspaceId, today) : null;
  const reviewing = review !== null && review.finishedAt === null;
  return {
    historyEnabled,
    enabled: setting.enabled,
    since: setting.since?.toISOString() ?? null,
    reviewing,
    waitingOn: reviewing ? await waitOf(db, workspaceId) : null,
    lastReviewedAt: setting.enabled ? (reviewedAt?.toISOString() ?? null) : null,
    chatsReadToday: review?.chatsRead ?? 0,
    suggestions: setting.enabled ? await openMemorySuggestions(db, workspaceId, now) : [],
    dismissed: setting.enabled ? dismissed : 0,
  };
}
