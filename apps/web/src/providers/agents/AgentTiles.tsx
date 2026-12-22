import { CompactHelp } from '../../settings/RowHelp.tsx';
import { use, useEffect, useId, useRef } from 'react';
import type { CustomAgent, InstalledAgent } from '@spark-outpost/contracts';
import { useInstalledAgents } from '../../api/agent-installs.ts';
import { ChevronIcon, PlusIcon } from '../../ui/icons.tsx';
import { SettingsGroup } from '../../settings/SettingsGroup.tsx';
import { StatusChip } from '../StatusChip.tsx';
import { AgentIcon, savedAgentIcon } from './AgentIcon.tsx';
import { agentOrigin, agentStatus, modelName } from './agent-status.ts';
import './agents.css';

function commandName(agent: CustomAgent): string {
  const program = agent.command.split('/').pop() ?? agent.command;
  return [program, ...agent.args].join(' ');
}

interface AgentTileProps {
  agent: CustomAgent;
  installed: InstalledAgent | null;
  onOpen: () => void;
}

function AgentTile({ agent, installed, onOpen }: AgentTileProps) {
  const id = useId();
  const status = agentStatus(agent, installed);
  const model = modelName(agent);
  return (
    <li>
      <button
        type="button"
        className={`ptile ${status.tone}`}
        data-agent={agent.id}
        aria-labelledby={`${id}-name ${id}-status`}
        aria-describedby={`${id}-detail`}
        onClick={onOpen}
      >
        <span className="ptile-top">
          <span className="plogo">
            <AgentIcon name={agent.name} src={savedAgentIcon(agent)} size={36} />
          </span>
          <span className="ptile-name">
            <b id={`${id}-name`}>{agent.name}</b>
            <small>{agentOrigin(agent, installed)}</small>
          </span>
          <ChevronIcon />
        </span>
        <StatusChip status={status} id={`${id}-status`} />
        <span className="ptile-detail" id={`${id}-detail`}>
          {model ? (
            <span className="ptile-model">
              Model <b>{model}</b>
            </span>
          ) : (
            <span className="ptile-hint agent-command">{commandName(agent)}</span>
          )}
          <span className="ptile-hint">{status.hint}</span>
        </span>
      </button>
    </li>
  );
}

interface AgentTilesProps {
  agents: readonly CustomAgent[];
  focusId: string | null;
  onOpen: (agentId: string) => void;
}

export function AgentTiles({ agents, focusId, onOpen }: AgentTilesProps) {
  const compact = use(CompactHelp);
  const id = useId();
  const listRef = useRef<HTMLUListElement>(null);
  const installed = useInstalledAgents(agents.some((agent) => agent.source === 'registry')).data;

  useEffect(() => {
    if (!focusId) return;
    listRef.current
      ?.querySelector<HTMLButtonElement>(`[data-agent="${CSS.escape(focusId)}"]`)
      ?.focus({ preventScroll: false });
  }, [focusId]);

  const content = (
    <>
      <p className="advisors-note">
        Any agent that speaks ACP. Spark records what it does but can’t approve its steps first.
      </p>
      <ul className="ptiles" aria-label="Agents" ref={listRef}>
        {agents.map((agent) => (
          <AgentTile
            key={agent.id}
            agent={agent}
            installed={installed?.agents.find((entry) => entry.agentId === agent.id) ?? null}
            onOpen={() => onOpen(agent.id)}
          />
        ))}
        <li>
          <button
            type="button"
            className="agent-add"
            data-agent="new"
            onClick={() => onOpen('new')}
          >
            <span className="agent-add-mark" aria-hidden="true">
              <PlusIcon />
            </span>
            <span className="ptile-name">
              <b>Add an agent</b>
              <small>From the ACP registry or your own command</small>
            </span>
          </button>
        </li>
      </ul>
    </>
  );
  return compact ? (
    <SettingsGroup title="Agents" expanded={agents.length > 0 || Boolean(focusId)}>
      {content}
    </SettingsGroup>
  ) : (
    <section className="advisors" aria-labelledby={id}>
      <h3 className="advisors-title" id={id}>
        Agents
      </h3>
      {content}
    </section>
  );
}
