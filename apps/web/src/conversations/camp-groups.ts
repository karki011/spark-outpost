import { type ConversationSummary } from '@spark-outpost/contracts';
import { asCampThread, tuckDone } from './row-mark.ts';
import type { ActiveGroups } from './sidebar-groups.ts';

export interface Camp {
  conversation: ConversationSummary | null;
  threads: ConversationSummary[];
  leads: ReadonlySet<string>;
  tucked: number;
  doneShown: boolean;
}

export interface CampView {
  groups: ActiveGroups;
  camps: ReadonlyMap<string, Camp>;
}

export const campDoneKey = (projectId: string): string => `camp-done-shown:${projectId}`;

interface CampOptions {
  openIds: readonly string[];
  doneShown: (projectId: string) => boolean;
}

export function campView(grouped: ActiveGroups, { openIds, doneShown }: CampOptions): CampView {
  const camps = new Map<string, Camp>();
  const groups = grouped.groups.map(({ project, chats }) => {
    const found = chats.find((chat) => chat.id === project.campConversationId) ?? null;
    const own = found ? asCampThread(found, 0) : null;
    const leads = new Set(
      chats.map((chat) => chat.parent?.id).filter((id): id is string => id != null),
    );
    const threads = chats
      .filter((chat) => chat !== found)
      .map((chat, index) => asCampThread(chat, index));
    const pinned = threads.filter((chat) => chat.pinnedAt);
    const shown = doneShown(project.id);
    const tuck = tuckDone(
      threads.filter((chat) => !chat.pinnedAt),
      openIds,
      shown,
      leads,
    );
    camps.set(project.id, {
      conversation: own,
      threads,
      leads,
      tucked: tuck.done,
      doneShown: shown,
    });
    return { project, chats: [...pinned, ...tuck.shown] };
  });
  return { groups: { groups, loose: grouped.loose }, camps };
}

export function campRows(camps: ReadonlyMap<string, Camp>): Map<string, ConversationSummary> {
  const rows = new Map<string, ConversationSummary>();
  for (const camp of camps.values()) {
    if (camp.conversation) rows.set(camp.conversation.id, camp.conversation);
    for (const chat of camp.threads) rows.set(chat.id, chat);
  }
  return rows;
}
