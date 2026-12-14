import type { TeammateView } from '@spark-outpost/contracts';
import { hostWords } from '../desktop/host-words.ts';
import { TeammateFace } from '../teammates/TeammateFace.tsx';
import { MenuItem } from './MenuShell.tsx';

export const CAMP_LEADER_LABEL = 'Camp leader';
export const NO_LEADER = 'No leader';

export const CAMP_LEADER_NOTE =
  'The leader’s instructions run this camp’s conversation from its next turn, on the leader’s ' +
  'agent when it names one. The conversation, its messages and its threads stay. ' +
  'To start a chat with a Spark instead, use Talk to… in a new chat.';

export function manageOnHost(): string {
  return `Manage on your ${hostWords().computer}`;
}

function Blank() {
  return <i className="camp-leader-blank" aria-hidden="true" />;
}

interface CampLeaderItemProps {
  leader: TeammateView | null;
  remote: boolean;
  onOpen: () => void;
}

export function CampLeaderItem({ leader, remote, onOpen }: CampLeaderItemProps) {
  const who = leader?.name ?? NO_LEADER;
  return (
    <MenuItem
      icon={leader ? <TeammateFace face={leader.face} size={16} /> : <Blank />}
      label={CAMP_LEADER_LABEL}
      detail={remote ? `${who} · ${manageOnHost()}` : who}
      disabled={remote}
      onSelect={onOpen}
    />
  );
}

interface CampLeaderPageProps {
  leader: TeammateView | null;
  sparks: readonly TeammateView[];
  onPick: (teammateId: string | null) => void;
  onBack: () => void;
}

export function CampLeaderPage({ leader, sparks, onPick, onBack }: CampLeaderPageProps) {
  return (
    <>
      <p className="ctx-note camp-leader-note">{CAMP_LEADER_NOTE}</p>
      <MenuItem
        icon={<Blank />}
        label={NO_LEADER}
        detail="Your own settings"
        checked={leader === null}
        onSelect={() => onPick(null)}
      />
      {sparks.map((spark) => (
        <MenuItem
          key={spark.id}
          icon={<TeammateFace face={spark.face} size={16} />}
          label={spark.name}
          detail={spark.role || 'Spark'}
          checked={spark.id === leader?.id}
          onSelect={() => onPick(spark.id)}
        />
      ))}
      {sparks.length === 0 && (
        <p className="ctx-note">No Sparks yet. Make one on the Sparks page.</p>
      )}
      <hr />
      <MenuItem label="Back" onSelect={onBack} />
    </>
  );
}
