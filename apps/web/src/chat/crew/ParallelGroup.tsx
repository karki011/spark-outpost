import { useId, useState, type ReactNode } from 'react';
import { CrewBlob } from '../../crew/CrewBlob.tsx';
import { crewAgentWord, roleLabel, type CrewAgent } from '../../crew/crew-model.ts';
import { useFinding } from '../find/finding-context.ts';
import { CrewName } from './CrewHint.tsx';

const SETTLED = new Set<CrewAgent['state']>(['done', 'failed', 'stopped']);

export function parallelTitle(agents: readonly CrewAgent[]): string {
  const live = agents.some((agent) => !SETTLED.has(agent.state));
  const names = [...new Set(agents.map((agent) => agent.name))];
  const list = names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : names[0];
  return `${live ? 'Working' : 'Worked'} in parallel: ${list}`;
}

interface ParallelGroupProps {
  agents: readonly CrewAgent[];
  labels: ReadonlyMap<string, string>;
  renderMember: (agent: CrewAgent) => ReactNode;
}

export function ParallelGroup({ agents, labels, renderMember }: ParallelGroupProps) {
  const [chosen, setChosen] = useState<Record<string, boolean>>({});
  const baseId = useId();
  const finding = useFinding();
  const title = parallelTitle(agents);
  const shown = (agent: CrewAgent) => chosen[agent.id] ?? !SETTLED.has(agent.state);
  return (
    <div className="par-group" role="group" aria-label={title}>
      <p className="par-h">{title}</p>
      <div className="par-heads">
        {agents.map((agent) => (
          <button
            key={agent.id}
            type="button"
            className={`par-head ${agent.state}`}
            aria-expanded={shown(agent)}
            aria-controls={`${baseId}-${agent.id}`}
            onClick={() => setChosen({ ...chosen, [agent.id]: !shown(agent) })}
          >
            <span className="agent-ava sm" aria-hidden="true">
              <CrewBlob name={agent.name} provider={agent.provider} state={agent.state} size={20} />
            </span>
            <span className="agent-who">
              <CrewName name={agent.name} />
              <span className="agent-role">{labels.get(agent.id) ?? roleLabel(agent)}</span>
            </span>
            <span className={`agent-state ${agent.state}`}>{crewAgentWord(agent)}</span>
          </button>
        ))}
      </div>
      {agents.map((agent) =>
        shown(agent) || finding ? (
          <div
            key={agent.id}
            id={`${baseId}-${agent.id}`}
            className="par-body"
            hidden={!shown(agent)}
          >
            {renderMember(agent)}
          </div>
        ) : null,
      )}
    </div>
  );
}
