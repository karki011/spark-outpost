import type { Db } from '../persistence/db.ts';
import { startWeekRecap } from '../recap/schedule.ts';
import { startChatSuggestions } from '../suggestions/schedule.ts';

export interface WeeklyWriters {
  stop(): void;
}

export function startWeeklyWriters(
  db: Db,
  workspaceId: string,
  config: { WEEK_RECAP: boolean; CHAT_SUGGESTIONS: boolean },
): WeeklyWriters {
  const schedules = [
    config.WEEK_RECAP ? startWeekRecap(db, workspaceId) : null,
    config.CHAT_SUGGESTIONS ? startChatSuggestions(db, workspaceId) : null,
  ];
  return { stop: () => schedules.forEach((schedule) => schedule?.stop()) };
}
