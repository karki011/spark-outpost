import type { ConversationSummary, TeammateState, TeammateTag } from '@spark-outpost/contracts';
import { useCampLeaders } from '../projects/camp-leaders.ts';
import { useListening } from './listening.ts';
import { TeammateFace } from './TeammateFace.tsx';

export const CAMP_LEADER_ROLE = 'Camp leader';

function chatState(chat: ConversationSummary): TeammateState {
  if (chat.needsInput) return 'needs_you';
  const status = chat.latestRun?.status;
  if (status === 'queued' || status === 'running') return 'working';
  if (status === 'failed' || status === 'outcome_unknown') return 'failed';
  return 'idle';
}

function LeaderHead({ chat, leader }: { chat: ConversationSummary; leader: TeammateTag }) {
  return (
    <span className="tm-head" title={`${leader.name} · ${CAMP_LEADER_ROLE}`}>
      <TeammateFace face={leader.face} size={24} state={chatState(chat)} />
      <span className="tm-head-name">{leader.name}</span>
      <span className="tm-head-role">{CAMP_LEADER_ROLE}</span>
    </span>
  );
}

export function ChatTeammate({ chat }: { chat: ConversationSummary }) {
  const leader = useCampLeaders().byConversation.get(chat.id);
  const { teammate } = chat;
  const listening = useListening(chat.id);
  if (leader) return <LeaderHead chat={chat} leader={leader} />;
  if (!teammate) return null;
  return (
    <span
      className="tm-head"
      title={teammate.role ? `${teammate.name} · ${teammate.role}` : teammate.name}
    >
      <TeammateFace face={teammate.face} size={24} state={chatState(chat)} listening={listening} />
      <span className="tm-head-name">
        {chat.title === teammate.name ? teammate.role || 'Spark' : teammate.name}
      </span>
    </span>
  );
}
