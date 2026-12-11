import {
  CAMP_CONVERSATION_TITLE,
  campConversationTitle,
  type ConversationSummary,
  type Project,
} from '@spark-outpost/contracts';
import { asCampThread, tuckDone } from './row-mark.ts';
import type { ActiveGroups } from './sidebar-groups.ts';

export interface Camp {
  conversation: ConversationSummary | null;
  threads: ConversationSummary[];
  tucked: number;
  doneShown: boolean;
}

export interface CampView {
  groups: ActiveGroups;
  camps: ReadonlyMap<string, Camp>;
}

export const campDoneKey = (projectId: string): string => `camp-done-shown:${projectId}`;

function shownConversation(chat: ConversationSummary, project: Project): ConversationSummary {
  if (chat.title !== campConversationTitle(project.name)) return chat;
  return { ...chat, title: CAMP_CONVERSATION_TITLE };
}

interface CampOptions {
  openIds: readonly string[];
  doneShown: (projectId: string) => boolean;
}

export function campView(grouped: ActiveGroups, { openIds, doneShown }: CampOptions): CampView {
  const camps = new Map<string, Camp>();
  const groups = grouped.groups.map(({ project, chats }) => {
    const own = chats.find((chat) => chat.id === project.campConversationId) ?? null;
    const threads = chats
      .filter((chat) => chat !== own)
      .map((chat, index) => asCampThread(chat, index));
    const pinned = threads.filter((chat) => chat.pinnedAt);
    const shown = doneShown(project.id);
    const tuck = tuckDone(
      threads.filter((chat) => !chat.pinnedAt),
      openIds,
      shown,
    );
    camps.set(project.id, {
      conversation: own && shownConversation(own, project),
      threads,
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
