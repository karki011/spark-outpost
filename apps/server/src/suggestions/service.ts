import type { ChatSuggestionsState } from '@spark-outpost/contracts';
import { digestModelFor } from '../digest/service.ts';
import {
  loadReviewChats,
  reviewCounts,
  saveReviews,
  unusedHabits,
  waitingChatCount,
  waitingChatIds,
  type ReviewWindow,
} from '../persistence/chat-reviews.ts';
import {
  habitsSince,
  claimSuggestWeek,
  latestSuggestionRun,
  openSuggestions,
  releaseSuggestWeek,
  startSuggestionRun,
  suggestionsEnabled,
} from '../persistence/chat-suggestions.ts';
import type { Db } from '../persistence/db.ts';
import { getSetupState } from '../persistence/setup.ts';
import { sparkPaused } from '../persistence/spark-pause.ts';
import { localDay, weekStart } from '../recap/week.ts';
import { buildReviewPrompt, REVIEW_MESSAGES_PER_CHAT, type ReviewChat } from './review-prompt.ts';
import { buildSuggestPrompt, SUGGEST_HABITS_MAX } from './suggest-prompt.ts';

const DAY_MS = 24 * 3_600_000;
export const REVIEW_WINDOW_DAYS = 14;
export const REVIEW_QUIET_MS = 2 * 3_600_000;
export const REVIEW_BATCH = 6;
export const SUGGESTIONS_MIN_GAP_MS = 10 * 60_000;

export function reviewWindow(now: Date, refresh: boolean): ReviewWindow {
  return {
    since: new Date(now.getTime() - REVIEW_WINDOW_DAYS * DAY_MS),
    quietBefore: refresh ? now : new Date(now.getTime() - REVIEW_QUIET_MS),
  };
}

export async function suggestionsState(
  db: Db,
  workspaceId: string,
  now = new Date(),
): Promise<ChatSuggestionsState> {
  const window = reviewWindow(now, true);
  const [setup, enabled, latest, counts, waiting, suggestions] = await Promise.all([
    getSetupState(db, workspaceId),
    suggestionsEnabled(db, workspaceId),
    latestSuggestionRun(db, workspaceId, now),
    reviewCounts(db, workspaceId, window.since),
    waitingChatCount(db, workspaceId, window),
    openSuggestions(db, workspaceId),
  ]);
  const nextAt = latest ? new Date(latest.createdAt.getTime() + SUGGESTIONS_MIN_GAP_MS) : null;
  return {
    available: setup.profile.defaultProvider !== null,
    enabled,
    running: latest?.running ?? false,
    error: latest?.error ?? null,
    reviewed: counts.reviewed,
    waiting: enabled ? waiting : 0,
    outcomes: counts.outcomes,
    suggestions,
    lastRun: latest?.lastFinished
      ? {
          provider: latest.lastFinished.provider,
          modelLabel: latest.lastFinished.modelLabel,
          finishedAt: latest.lastFinished.finishedAt.toISOString(),
        }
      : null,
    weekCostUsd: latest?.weekCostUsd ?? null,
    refreshableAt: nextAt && nextAt > now ? nextAt.toISOString() : null,
  };
}

async function skipUntyped(db: Db, workspaceId: string, chats: readonly ReviewChat[]) {
  await saveReviews(
    db,
    workspaceId,
    chats.map((chat) => ({
      chatId: chat.id,
      through: chat.through,
      state: 'refused',
      outcome: null,
      habits: [],
    })),
  );
}

async function chatsToLabel(db: Db, workspaceId: string, window: ReviewWindow) {
  const ids = await waitingChatIds(db, workspaceId, window, REVIEW_BATCH);
  const chats = await loadReviewChats(db, ids, REVIEW_MESSAGES_PER_CHAT);
  const typed = (chat: ReviewChat) => chat.messages.some((message) => message.typed);
  await skipUntyped(
    db,
    workspaceId,
    chats.filter((chat) => !typed(chat)),
  );
  return chats.filter(typed);
}

export async function advanceSuggestions(
  db: Db,
  workspaceId: string,
  refresh: boolean,
  now = new Date(),
): Promise<void> {
  if (!(await suggestionsEnabled(db, workspaceId))) return;
  if (!refresh && (await sparkPaused(db, workspaceId))) return;
  const provider = (await getSetupState(db, workspaceId)).profile.defaultProvider;
  if (!provider) return;
  const latest = await latestSuggestionRun(db, workspaceId, now);
  if (latest?.running) return;
  const model = await digestModelFor(db, workspaceId, provider);
  const run = { provider, model: model.model, modelLabel: model.label, effort: model.effort };
  const chats = await chatsToLabel(db, workspaceId, reviewWindow(now, refresh));
  if (chats.length > 0) {
    const { prompt, sent } = buildReviewPrompt(chats);
    await startSuggestionRun(db, workspaceId, {
      ...run,
      prompt,
      input: { step: 'label', refresh, sent },
    });
    return;
  }
  const fresh = await habitsSince(db, workspaceId, latest?.lastSuggestAt ?? null);
  if (fresh === 0) return;
  const week = localDay(weekStart(now));
  if (!refresh && !(await claimSuggestWeek(db, workspaceId, week))) return;
  const { prompt, sent } = buildSuggestPrompt(
    await unusedHabits(db, workspaceId, SUGGEST_HABITS_MAX),
  );
  const started = await startSuggestionRun(db, workspaceId, {
    ...run,
    prompt,
    input: { step: 'suggest', refresh, sent },
  });
  if (started === null && !refresh) await releaseSuggestWeek(db, workspaceId, week);
}

export async function refreshSuggestions(
  db: Db,
  workspaceId: string,
  now = new Date(),
): Promise<ChatSuggestionsState> {
  const state = await suggestionsState(db, workspaceId, now);
  if (state.running || state.refreshableAt) return state;
  await advanceSuggestions(db, workspaceId, true, now);
  return suggestionsState(db, workspaceId, now);
}
