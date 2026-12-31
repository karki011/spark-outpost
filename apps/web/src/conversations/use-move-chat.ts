import { useQueryClient } from '@tanstack/react-query';
import type { CampMoveKind, ConversationSummary, Project } from '@spark-outpost/contracts';
import { queryKeys, useApi } from '../api/client.ts';
import { createProjectsApi, projectKeys } from '../api/projects.ts';
import { usePlaceApi } from '../places/PlaceScope.tsx';
import { errorText, patchSummaries, refreshLists } from './chat-summary-cache.ts';
import { movedProjectIds } from './sidebar-groups.ts';
import type { Toaster } from './use-toast.ts';

export type MoveChat = (
  chat: ConversationSummary,
  target: string | null,
  placed?: boolean,
) => Promise<boolean>;

interface MoveChatOptions {
  toaster: Toaster;
  projects: readonly Project[];
  onChanged?: (chatId: string) => void;
}

export function movedText(
  target: Project | undefined,
  from: Project | undefined,
  leads: boolean,
): string {
  if (!target) return `Removed from ${from?.name ?? 'the camp'}`;
  return leads
    ? `Moved to ${target.name} as its camp conversation`
    : `Moved to ${target.name} as a thread`;
}

export function useMoveChat({ toaster, projects, onChanged }: MoveChatOptions): MoveChat {
  const client = useQueryClient();
  const api = useApi();
  const projectsApi = usePlaceApi(createProjectsApi);

  const save = async (
    chat: ConversationSummary,
    projectIds: string[],
    move: CampMoveKind | null,
  ): Promise<boolean> => {
    const before = chat.projectIds;
    patchSummaries(client, chat.id, { projectIds });
    onChanged?.(chat.id);
    try {
      await api.updateChatSettings(chat.id, move ? { projectIds, move } : { projectIds });
    } catch (error) {
      patchSummaries(client, chat.id, { projectIds: before });
      toaster.show({ text: errorText(error) });
      void refreshLists(client);
      return false;
    }
    const detail = client.invalidateQueries({ queryKey: queryKeys.conversation(chat.id) });
    if (!move) return true;
    await Promise.all([
      detail,
      client.invalidateQueries({ queryKey: projectKeys.all }),
      refreshLists(client),
    ]);
    return true;
  };

  const freshProjects = (): Promise<readonly Project[]> =>
    client
      .fetchQuery({ queryKey: projectKeys.all, queryFn: projectsApi.list, staleTime: 0 })
      .catch(() => projects);

  return async (chat, target, placed = false) => {
    const previous = chat.projectIds;
    const next = movedProjectIds(previous, target);
    if (next.join() === previous.join()) return true;
    if (!(await save(chat, next, placed ? null : 'move'))) return false;
    const known = placed ? projects : [...(await freshProjects()), ...projects];
    const byId = (id: string | null | undefined) => known.find((project) => project.id === id);
    const camp = byId(target);
    toaster.show({
      text: movedText(camp, byId(previous[0]), camp?.campConversationId === chat.id),
      undo: () => void save({ ...chat, projectIds: next }, previous, placed ? null : 'undo'),
    });
    return true;
  };
}
