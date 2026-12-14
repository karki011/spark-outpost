import type { ConversationSummary, Project, TeammateView } from '@spark-outpost/contracts';
import { useProjects } from '../chat/project/use-chat-repos.ts';
import { useTeammates } from '../teammates/use-teammates.ts';

export interface CampLeaders {
  byCamp: ReadonlyMap<string, TeammateView>;
  byConversation: ReadonlyMap<string, TeammateView>;
}

export function campLeaders(
  projects: readonly Project[],
  teammates: readonly TeammateView[],
): CampLeaders {
  const sparks = new Map(teammates.map((teammate) => [teammate.id, teammate]));
  const byCamp = new Map<string, TeammateView>();
  const byConversation = new Map<string, TeammateView>();
  for (const project of projects) {
    const leader = project.campLeaderTeammateId
      ? sparks.get(project.campLeaderTeammateId)
      : undefined;
    if (!leader) continue;
    byCamp.set(project.id, leader);
    if (project.campConversationId) byConversation.set(project.campConversationId, leader);
  }
  return { byCamp, byConversation };
}

export function leaderOfChat(
  leaders: CampLeaders,
  chat: Pick<ConversationSummary, 'id' | 'parent' | 'projectIds'>,
): TeammateView | null {
  const own = leaders.byConversation.get(chat.id);
  if (own) return own;
  if (chat.parent) return leaders.byConversation.get(chat.parent.id) ?? null;
  const camp = chat.projectIds[0];
  return camp ? (leaders.byCamp.get(camp) ?? null) : null;
}

export function ledByText(name: string): string {
  return `Led by ${name}`;
}

export function useCampLeaders(): CampLeaders {
  const projects = useProjects().data;
  const { teammates } = useTeammates();
  return campLeaders(projects ?? [], teammates);
}
