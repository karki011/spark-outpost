import './subagents-line.css';
import { createContext, use, useId, useState } from 'react';
import type { SubagentRow } from '@spark-outpost/contracts';
import { ChatFace } from '../../brand/ChatFace.tsx';
import { workerIdentity, workerModelLabel, workerRole } from '../../crew/worker-identity.ts';
import { AgentCards } from './AgentCards.tsx';
import type { AgentFocus } from './agent-board.ts';
import { agentCounts, agentsLine } from './agent-cards.ts';

export const OpenAgentsContext = createContext<((runId: string, workerId?: string) => void) | null>(
  null,
);

interface WorkersProps {
  rows: readonly SubagentRow[];
  onPick: (workerId: string) => void;
}

function Workers({ rows, onPick }: WorkersProps) {
  return (
    <ul className="sl-workers" aria-label="Agent progress">
      {rows.map((row) => {
        const role = workerRole(row.name);
        const model = workerModelLabel(row.usage);
        const described = [row.name, model, 'Working'].filter(Boolean).join(', ');
        return (
          <li key={row.id} className="sl-worker" data-worker-id={row.id} data-state={row.state}>
            <button
              type="button"
              className="sl-face"
              aria-label={described}
              title={[row.name, model, row.task].filter(Boolean).join(' · ')}
              onClick={() => onPick(row.id)}
            >
              <ChatFace chatId={workerIdentity(row.id)} size="row" state="working" />
              <span className="sl-name">{role ?? row.name}</span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

interface SubagentsLineProps {
  runId: string;
  rows: readonly SubagentRow[];
  active?: readonly SubagentRow[];
  leadModel?: string | null;
}

export function SubagentsLine({ runId, rows, active, leadModel = null }: SubagentsLineProps) {
  const openAgents = use(OpenAgentsContext);
  const [open, setOpen] = useState(false);
  const [focus, setFocus] = useState<AgentFocus | null>(null);
  const listId = useId();
  if (rows.length === 0) return null;
  const counts = agentCounts(active ?? rows);
  const text = agentsLine(active ? counts : { ...counts, working: 0 });
  const pick = (workerId: string) => {
    if (openAgents) {
      openAgents(runId, workerId);
      return;
    }
    setOpen(true);
    setFocus((current) => ({ workerId, nonce: (current?.nonce ?? 0) + 1 }));
  };
  return (
    <>
      <div className={active ? 'sl sl-line' : 'sl-history'}>
        {active && <Workers rows={active} onPick={pick} />}
        <span className="sl-text sr-only" role="status">
          {text}
        </span>
        {openAgents ? (
          <button
            type="button"
            className="sl-view"
            aria-label="View agents"
            onClick={() => openAgents(runId)}
          >
            {active ? (
              <>
                View <span aria-hidden="true">→</span>
              </>
            ) : (
              'Agents'
            )}
          </button>
        ) : (
          <button
            type="button"
            className="sl-view"
            aria-expanded={open}
            aria-controls={listId}
            onClick={() => setOpen(!open)}
          >
            {open ? 'Hide agents' : 'View agents'}
          </button>
        )}
      </div>
      {!openAgents && open && (
        <div id={listId} className="sl-cards">
          <AgentCards
            rows={rows}
            live={!!active}
            focus={focus}
            leadModel={leadModel}
            runId={runId}
          />
        </div>
      )}
    </>
  );
}
