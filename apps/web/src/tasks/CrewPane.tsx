import { useState } from 'react';
import './task-panes.css';
import { CrewMemberRow } from '../crew/CrewMemberRow.tsx';
import { modelLabel, roleLabel, type CrewAgent } from '../crew/crew-model.ts';

function jobLine(agent: CrewAgent, piece: string | undefined): string {
  return [piece ?? roleLabel(agent), modelLabel(agent)].filter(Boolean).join(' · ');
}

interface CrewPaneProps {
  agents: readonly CrewAgent[];
  labels: ReadonlyMap<string, string>;
}

export function CrewPane({ agents, labels }: CrewPaneProps) {
  const [query, setQuery] = useState('');
  const rows = agents.filter((a) =>
    [a.name, a.state, a.line, jobLine(a, labels.get(a.id))]
      .join(' ')
      .toLowerCase()
      .includes(query.trim().toLowerCase()),
  );
  return (
    <div className="wsec">
      <div className="wsec-h">
        <h3>Crew</h3>
        <span className="r">
          {agents.length} {agents.length === 1 ? 'agent' : 'agents'}
        </span>
      </div>
      {(agents.length > 5 || query) && (
        <div className="chg-find">
          <input
            className="inp"
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            aria-label="Search crew"
            placeholder="Find a crew member or task"
          />
        </div>
      )}
      {!rows.length && <p className="wnote">No matching crew members.</p>}
      <ul className="tlist" aria-label="Crew">
        {rows.map((agent) => (
          <CrewMemberRow key={agent.id} agent={agent} job={jobLine(agent, labels.get(agent.id))} />
        ))}
      </ul>
    </div>
  );
}
