import type { Db } from '../persistence/db.ts';
import { advanceSuggestions } from './service.ts';

const CHECK_EVERY_MS = 10 * 60_000;

export interface ChatSuggestionsSchedule {
  stop(): void;
  tick(): Promise<void>;
}

export function startChatSuggestions(
  db: Db,
  workspaceId: string,
  everyMs = CHECK_EVERY_MS,
): ChatSuggestionsSchedule {
  let running = false;
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      await advanceSuggestions(db, workspaceId, false);
    } finally {
      running = false;
    }
  };
  const timer = setInterval(() => {
    tick().catch((error: unknown) => console.error('Chat suggestions failed', error));
  }, everyMs);
  timer.unref();
  return { stop: () => clearInterval(timer), tick };
}
