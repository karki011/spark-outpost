import { useQuery } from '@tanstack/react-query';
import type { FoundAgent } from '@spark-outpost/contracts';
import { createCustomAgentsApi, foundAgentsKey } from '../../api/custom-agents.ts';
import { usePlaceApi } from '../../places/PlaceScope.tsx';
import { AgentIcon } from './AgentIcon.tsx';

interface FoundOnMacProps {
  chosen: string | null;
  disabled: boolean;
  onUse: (agent: FoundAgent) => void;
}

const FOUND_STALE_MS = 5 * 60 * 1000;

export function FoundOnMac({ chosen, disabled, onUse }: FoundOnMacProps) {
  const customAgentsApi = usePlaceApi(createCustomAgentsApi);
  const found = useQuery({
    queryKey: foundAgentsKey,
    queryFn: customAgentsApi.found,
    staleTime: FOUND_STALE_MS,
  });
  const agents = found.data?.agents ?? [];
  const note =
    found.data?.registry === 'unavailable'
      ? 'Spark couldn’t reach the ACP registry, so it can’t tell which programs are agents. Enter the command below.'
      : 'Spark looked in your PATH, Homebrew, ~/.local/bin, npm and bun for agents the ACP registry knows. It only reads names and runs nothing.';

  return (
    <section
      className="agent-found"
      aria-labelledby="agent-found-title"
      aria-busy={found.isFetching}
    >
      <h5 id="agent-found-title">Found on this Mac</h5>
      {found.isPending ? (
        <p className="muted">Looking…</p>
      ) : found.isError ? (
        <p className="agent-error" role="alert">
          Spark couldn’t look for agents.{' '}
          <button type="button" className="btn line xs" onClick={() => void found.refetch()}>
            Try again
          </button>
        </p>
      ) : agents.length === 0 ? (
        <p className="muted">No known agents found.</p>
      ) : (
        <ul>
          {agents.map((agent) => (
            <li key={agent.registryId} className="agent-found-row">
              <AgentIcon name={agent.name} src={null} size={28} />
              <span className="agent-found-name">
                <b>{agent.name}</b>
                {agent.maker && <span> · {agent.maker}</span>}
                <small>{agent.path}</small>
              </span>
              <button
                type="button"
                className={chosen === agent.path ? 'btn line sm' : 'btn primary sm'}
                aria-label={`Use ${agent.name}`}
                disabled={disabled}
                onClick={() => onUse(agent)}
              >
                {chosen === agent.path ? 'In use' : 'Use'}
              </button>
            </li>
          ))}
        </ul>
      )}
      {!found.isError && <p className="note">{note}</p>}
    </section>
  );
}
