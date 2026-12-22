import { useEffect, useId, useRef } from 'react';
import type { CustomAgent } from '@spark-outpost/contracts';
import { useInstalledAgents } from '../../api/agent-installs.ts';
import { BackIcon, PlusIcon } from '../../ui/icons.tsx';
import { ConfigSection } from '../ConfigSection.tsx';
import { NotReviewedTag } from '../NotReviewedTag.tsx';
import { StatusChip } from '../StatusChip.tsx';
import { AddAgent } from './AddAgent.tsx';
import { AgentIcon, savedAgentIcon } from './AgentIcon.tsx';
import { AgentCommandForm } from './AgentCommandForm.tsx';
import { AgentDefaults } from './AgentDefaults.tsx';
import { AgentRemove } from './AgentRemove.tsx';
import { AgentTestSection } from './AgentTestSection.tsx';
import { AgentVersion } from './AgentVersion.tsx';
import { agentOrigin, agentStatus } from './agent-status.ts';
import type { StartAgentChat } from './StartChatButton.tsx';
import { useAgentActions } from './use-agent-actions.ts';
import { anyActive, useAgentInstalls } from './use-agent-installs.ts';
import '../provider-configure.css';
import '../provider-compact.css';
import './agents.css';

interface AgentDetailProps {
  agent: CustomAgent | null;
  density: 'compact' | 'roomy';
  onOpen: (agentId: string | null) => void;
  onStartChat?: StartAgentChat | undefined;
}

const NOT_SET_UP = { tone: 'off', label: 'Not set up', hint: '' } as const;

export function AgentDetail({ agent, density, onOpen, onStartChat }: AgentDetailProps) {
  const titleId = useId();
  const regionRef = useRef<HTMLDivElement>(null);
  const backRef = useRef<HTMLButtonElement>(null);
  const actions = useAgentActions(agent, (id) => onOpen(id));
  const fromRegistry = agent?.source === 'registry';
  const installedList = useInstalledAgents(fromRegistry).data?.agents ?? [];
  const installed = installedList.find((entry) => entry.agentId === agent?.id) ?? null;
  const installs = useAgentInstalls(fromRegistry);
  const changing = anyActive(installs.filter((entry) => entry.agentId === agent?.id));
  const status = agent ? agentStatus(agent, installed) : NOT_SET_UP;

  useEffect(() => {
    const active = document.activeElement;
    if (active !== document.body && active?.closest('.agent-detail') === regionRef.current) return;
    backRef.current?.focus({ preventScroll: !fromRegistry });
  }, [agent?.id, fromRegistry]);

  const close = () => onOpen(null);
  const commandForm = (
    <AgentCommandForm
      key={agent ? `${agent.id}:${agent.version ?? ''}` : 'new'}
      agent={agent}
      saving={actions.save.isPending}
      busy={changing}
      error={actions.saveError}
      onSave={(draft, onSaved) => actions.save.mutate(draft, { onSuccess: onSaved })}
    />
  );

  return (
    <div
      ref={regionRef}
      className={`pconf ${density} agent-detail`}
      role="region"
      aria-labelledby={titleId}
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || event.defaultPrevented) return;
        event.preventDefault();
        close();
      }}
    >
      <header className="pconf-head">
        <button
          ref={backRef}
          type="button"
          className="pconf-back"
          aria-label="Back to AI providers"
          onClick={close}
        >
          <BackIcon />
        </button>
        <span className="plogo">
          {agent ? (
            <AgentIcon
              name={agent.name}
              src={savedAgentIcon(agent)}
              size={density === 'compact' ? 34 : 48}
            />
          ) : (
            <span className="agent-add-mark" aria-hidden="true">
              <PlusIcon />
            </span>
          )}
        </span>
        <span className="pconf-name">
          <h3 id={titleId}>{agent?.name ?? 'Add an agent'}</h3>
          <small>{agent ? agentOrigin(agent, installed) : 'Any agent that speaks ACP'}</small>
        </span>
        <StatusChip status={status} />
      </header>
      <ConfigSection title="How to connect">
        {agent ? (
          commandForm
        ) : (
          <AddAgent commandForm={commandForm} onOpenAgent={onOpen} onStartChat={onStartChat} />
        )}
        <p className="agent-warning" role="note">
          Spark can’t see inside this agent’s own permissions. Its requests show as cards, every
          other step is marked <b>ran without review</b>, and Spark doesn’t use it for Ask, Plan,
          reviews, workflows or Ask Spark. <NotReviewedTag />
        </p>
      </ConfigSection>
      {agent && (
        <>
          <ConfigSection title="Test">
            <AgentTestSection
              agent={agent}
              result={actions.result}
              testing={actions.test.isPending}
              error={actions.testError}
              onTest={() => actions.test.mutate(agent.id)}
              onStartChat={fromRegistry && installed?.state !== 'ready' ? undefined : onStartChat}
            />
          </ConfigSection>
          {installed && (
            <ConfigSection title="Version">
              <AgentVersion key={agent.id} agent={agent} installed={installed} />
            </ConfigSection>
          )}
          <ConfigSection title="Defaults for new chats">
            <AgentDefaults
              agent={agent}
              busy={actions.update.isPending || changing}
              onDefaults={(defaults) => actions.update.mutate({ defaults })}
              onTrust={(trustProjectFolders) => actions.update.mutate({ trustProjectFolders })}
            />
            {actions.updateError && (
              <p className="agent-error" role="alert">
                {actions.updateError}
              </p>
            )}
          </ConfigSection>
          <ConfigSection title="Danger zone" tone="danger">
            <AgentRemove
              agent={agent}
              removing={actions.remove.isPending}
              error={actions.remove.error ? 'Spark couldn’t remove it. Try again.' : null}
              onRemove={() => actions.remove.mutate(undefined, { onSuccess: close })}
            />
          </ConfigSection>
        </>
      )}
    </div>
  );
}
