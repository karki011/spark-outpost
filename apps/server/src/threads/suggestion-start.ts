import type { StartSuggestionResponse, ThreadSuggestion } from '@spark-outpost/contracts';
import { redactText, storableText } from '../audit/redact.ts';
import { getChatAsk } from '../persistence/chat-asks.ts';
import type { Queryable } from '../persistence/db.ts';
import {
  getSuggestion,
  markSuggestionStarted,
  type StoredSuggestion,
} from '../persistence/thread-suggestions.ts';
import { getThread, ThreadError } from '../persistence/threads.ts';
import { planFacts, PlanFactsError } from './plan-facts.ts';
import { planThreads, quoted } from './plan.ts';
import { withSuggesterChoices } from './suggester-choice.ts';
import type { StartDeps } from './start.ts';
import { SUGGESTION_NOT_HERE, startThreadsWithSuggestions } from './suggestions.ts';

function taskOf(suggestion: StoredSuggestion): string {
  const line = suggestion.line ? `: ${suggestion.line}` : '';
  return storableText(
    redactText(
      `${suggestion.title}${line}\n\nThe chat ${quoted(suggestion.fromTitle)} suggested this thread; the user started it.`,
    ),
  );
}

async function shown(db: Queryable, suggestion: StoredSuggestion): Promise<ThreadSuggestion> {
  const ask = await getChatAsk(db, suggestion.askId);
  const found = ask?.suggestions.find((item) => item.id === suggestion.id);
  if (!found) throw new ThreadError(SUGGESTION_NOT_HERE);
  return found;
}

async function parentTitle(db: Queryable, id: string): Promise<string> {
  const { rows } = await db.query<{ title: string }>(
    'SELECT title FROM conversations WHERE id = $1',
    [id],
  );
  return rows[0]?.title ?? '';
}

export async function startSuggestion(
  deps: StartDeps,
  parentId: string,
  suggestionId: string,
): Promise<StartSuggestionResponse> {
  const { db } = deps;
  const suggestion = await getSuggestion(db, suggestionId);
  if (suggestion?.toConversationId !== parentId) throw new ThreadError(SUGGESTION_NOT_HERE);
  const made = (await getThread(db, suggestion.conversationId))?.parentConversationId === parentId;
  if (made && !suggestion.startedAt) await markSuggestionStarted(db, suggestion.id, 'user');
  if (made || suggestion.startedAt) {
    const now = (await getSuggestion(db, suggestionId)) ?? suggestion;
    return { suggestion: await shown(db, now), already: true, notStarted: null };
  }
  const facts = await planFacts(db, deps.workspaceId, parentId, deps.folderExists).catch(
    (error: unknown) => {
      if (error instanceof PlanFactsError) throw new ThreadError(error.message);
      throw error;
    },
  );
  const pieces = await withSuggesterChoices(
    db,
    deps.workspaceId,
    [
      {
        title: suggestion.title,
        task: taskOf(suggestion),
        startsAfter: [],
        suggestion: suggestion.id,
      },
    ],
    facts.agents,
  );
  const plan = planThreads(pieces, {
    ...facts,
    suggestionThreads: new Map([[suggestion.id, suggestion.conversationId]]),
  });
  if (plan.kind === 'refusal') throw new ThreadError(plan.message);
  const started = await startThreadsWithSuggestions(deps, {
    action: {
      action: 'start_threads',
      parent: { id: parentId, title: await parentTitle(db, parentId) },
      pieces: plan.pieces,
    },
    approvalId: null,
    runId: null,
    startedBy: 'user',
  });
  const after = (await getSuggestion(db, suggestionId)) ?? suggestion;
  return {
    suggestion: await shown(db, after),
    already: started.threads.some((thread) => thread.already),
    notStarted: started.notStarted[0]?.reason ?? null,
  };
}
