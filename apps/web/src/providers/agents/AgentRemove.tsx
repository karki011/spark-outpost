import type { CustomAgent } from '@spark-outpost/contracts';
import { HoldToConfirm } from '../../ui/HoldToConfirm.tsx';

interface AgentRemoveProps {
  agent: CustomAgent;
  removing: boolean;
  error: string | null;
  onRemove: () => void;
}

export function removeHint(agent: CustomAgent): string {
  const chats = `Chats that use ${agent.name} keep their history and ask you to pick another agent. Keychain values saved for it are deleted.`;
  if (agent.source !== 'registry') return chats;
  const copy = agent.installFolder
    ? `Deletes Spark’s copy of ${agent.name}. Its own settings and sign-in stay on this Mac.`
    : `Spark kept no copy of ${agent.name}. Its own settings and sign-in stay on this Mac.`;
  return `${copy} ${chats}`;
}

export function AgentRemove({ agent, removing, error, onRemove }: AgentRemoveProps) {
  return (
    <>
      <HoldToConfirm
        label={`Hold to remove ${agent.name}`}
        hint={removeHint(agent)}
        holdingHint="Keep holding. Let go now to cancel."
        releasedHint="Released early. Nothing happened."
        disabled={removing}
        onConfirm={onRemove}
      />
      {error && (
        <p className="hintline bad" role="alert">
          {error}
        </p>
      )}
    </>
  );
}
