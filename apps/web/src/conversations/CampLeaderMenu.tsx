import type { TeammateView } from '@spark-outpost/contracts';
import { hostWords } from '../desktop/host-words.ts';
import { TeammateFace } from '../teammates/TeammateFace.tsx';
import { Skeleton } from '../ui/loading/Skeleton.tsx';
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

export type SparksState = 'loading' | 'error' | 'ready';

const UNREAD_LEADER: Record<SparksState, string | null> = {
  loading: null,
  error: 'Couldn’t load',
  ready: NO_LEADER,
};

const SPARKS_LOADING = 'Loading your Sparks';
const SPARKS_FAILED = 'Couldn’t load your Sparks. Close this menu and try again.';
const NO_SPARKS = 'No Sparks yet. Make one on the Sparks page.';

function NoSparks({ state }: { state: SparksState }) {
  if (state === 'loading') return <Skeleton label={SPARKS_LOADING} shape="list" rows={2} />;
  return <p className="ctx-note">{state === 'error' ? SPARKS_FAILED : NO_SPARKS}</p>;
}

interface CampLeaderItemProps {
  leaderId: string | null;
  leader: TeammateView | null;
  sparksState: SparksState;
  remote: boolean;
  onOpen: () => void;
}

export function CampLeaderItem({
  leaderId,
  leader,
  sparksState,
  remote,
  onOpen,
}: CampLeaderItemProps) {
  const who = leader?.name ?? (leaderId ? UNREAD_LEADER[sparksState] : NO_LEADER);
  const detail = remote ? [who, manageOnHost()].filter(Boolean).join(' · ') : who;
  return (
    <MenuItem
      icon={leader ? <TeammateFace face={leader.face} size={16} /> : <Blank />}
      label={CAMP_LEADER_LABEL}
      {...(detail ? { detail } : {})}
      disabled={remote}
      onSelect={onOpen}
    />
  );
}

interface CampLeaderPageProps {
  leaderId: string | null;
  sparks: readonly TeammateView[];
  sparksState: SparksState;
  onPick: (teammateId: string | null) => void;
  onBack: () => void;
}

export function CampLeaderPage({
  leaderId,
  sparks,
  sparksState,
  onPick,
  onBack,
}: CampLeaderPageProps) {
  return (
    <>
      <p className="ctx-note camp-leader-note">{CAMP_LEADER_NOTE}</p>
      <MenuItem
        icon={<Blank />}
        label={NO_LEADER}
        detail="Your own settings"
        checked={leaderId === null}
        onSelect={() => onPick(null)}
      />
      {sparks.map((spark) => (
        <MenuItem
          key={spark.id}
          icon={<TeammateFace face={spark.face} size={16} />}
          label={spark.name}
          detail={spark.role || 'Spark'}
          checked={spark.id === leaderId}
          onSelect={() => onPick(spark.id)}
        />
      ))}
      {sparks.length === 0 && <NoSparks state={sparksState} />}
      <hr />
      <MenuItem label="Back" onSelect={onBack} />
    </>
  );
}
