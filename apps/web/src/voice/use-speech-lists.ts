import type { QueryClient } from '@tanstack/react-query';
import { createProjectsApi, projectKeys } from '../api/projects.ts';
import { apiFor, connectionOf } from '../places/place-queries.ts';
import { useMemo } from 'react';
import { ticketsFlowFrom, type ConversationSummary, type Project } from '@spark-outpost/contracts';
import { useTicketInbox } from '../tickets/use-ticket-inbox.ts';
import type { SpeechLists } from './commands.ts';
const CHAT_LIMIT = 200;
export function projectRefs(projects: readonly Project[]): SpeechLists['projects'] {
  return projects.map((project) => ({
    id: project.id,
    name: project.name,
    folder: project.rootPath,
  }));
}

export function useLists(
  chats: readonly ConversationSummary[],
  projects: readonly Project[],
): SpeechLists & { sourcesPending: boolean } {
  const { connected, connections, inbox } = useTicketInbox();
  const tickets = connected ? inbox.data?.tickets : undefined;
  const sources = connections.data?.connections;
  return useMemo(
    () => ({
      sourcesPending: connections.isPending,
      projects: projectRefs(projects),
      chats: chats
        .filter((chat) => !chat.archivedAt)
        .slice(0, CHAT_LIMIT)
        .map((chat) => ({ id: chat.id, title: chat.title })),
      tickets: (tickets ?? []).map((ticket) => ({
        source: ticket.source,
        key: ticket.key,
        title: ticket.title,
      })),
      sources: (sources ?? []).filter(ticketsFlowFrom).map((entry) => entry.source),
    }),
    [chats, projects, tickets, sources, connections.isPending],
  );
}

export const refreshProjects = async (
  queryClient: QueryClient,
): Promise<SpeechLists['projects'] | null> => {
  const fresh = queryClient
    .fetchQuery({
      queryKey: projectKeys.all,
      queryFn: apiFor(connectionOf(queryClient), createProjectsApi).list,
      staleTime: 0,
      retry: false,
    })
    .catch(() => null);
  const late = new Promise<null>((resolve) => setTimeout(() => resolve(null), 500));
  const projects = await Promise.race([fresh, late]);
  return projects ? projectRefs(projects) : null;
};
