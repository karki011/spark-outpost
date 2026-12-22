import { type ConversationSummary, type Project } from '@spark-outpost/contracts';
import { asCampThread, tuckDone } from './row-mark.ts';
import type { ActiveGroups } from './sidebar-groups.ts';

export interface Camp {
  conversation: ConversationSummary | null;
  threads: ConversationSummary[];
  rows: ConversationSummary[];
  leads: ReadonlySet<string>;
  count: number;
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
  hidden: ReadonlySet<string>;
}

export function campView(
  grouped: ActiveGroups,
  { openIds, doneShown, hidden }: CampOptions,
): CampView {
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
    const rows = threads.filter((chat) => !hidden.has(chat.id));
    const pinned = rows.filter((chat) => chat.pinnedAt);
    const shown = doneShown(project.id);
    const tuck = tuckDone(
      rows.filter((chat) => !chat.pinnedAt),
      openIds,
      shown,
      leads,
    );
    camps.set(project.id, {
      conversation: own,
      threads,
      rows,
      leads,
      count: rows.length,
      tucked: tuck.done,
      doneShown: shown,
    });
    return { project, chats: [...pinned, ...tuck.shown] };
  });
  const loose = grouped.loose.filter((chat) => !hidden.has(chat.id));
  return { groups: { groups, loose }, camps };
}

export function campRows(camps: ReadonlyMap<string, Camp>): Map<string, ConversationSummary> {
  const rows = new Map<string, ConversationSummary>();
  for (const camp of camps.values()) {
    if (camp.conversation) rows.set(camp.conversation.id, camp.conversation);
    for (const chat of camp.threads) rows.set(chat.id, chat);
  }
  return rows;
}

export function campFamilyIds(chats: readonly ConversationSummary[], projects: readonly Project[]) {
  const homes = new Map(projects.map((project) => [project.id, project.campConversationId]));
  const members = new Set<string>();
  for (const chat of chats) {
    const home = chat.projectIds[0];
    if (!home || chat.archivedAt || !homes.has(home)) continue;
    if (chat.id === homes.get(home)) members.add(chat.id);
    if (chat.parent?.id) {
      members.add(chat.id);
      members.add(chat.parent.id);
    }
  }
  return members;
}
