import { useEffect, useId, useRef } from 'react';
import type { CustomAgent } from '@spark-outpost/contracts';
import { MarkTile, markLetters } from '../../brand/MarkTile.tsx';
import { BackIcon, PlusIcon } from '../../ui/icons.tsx';
import { ConfigSection } from '../ConfigSection.tsx';
import { NotReviewedTag } from '../NotReviewedTag.tsx';
import { StatusChip } from '../StatusChip.tsx';
import { AgentCommandForm } from './AgentCommandForm.tsx';
import { AgentDefaults } from './AgentDefaults.tsx';
import { AgentRemove } from './AgentRemove.tsx';
import { AgentTestSection } from './AgentTestSection.tsx';
import { agentStatus } from './agent-status.ts';
import { AGENT_HUE } from './AgentTiles.tsx';
import { useAgentActions } from './use-agent-actions.ts';
import '../provider-configure.css';
import '../provider-compact.css';
import './agents.css';

interface AgentDetailProps {
  agent: CustomAgent | null;
  density: 'compact' | 'roomy';
  onOpen: (agentId: string | null) => void;
}

const NOT_SET_UP = { tone: 'off', label: 'Not set up', hint: '' } as const;

export function AgentDetail({ agent, density, onOpen }: AgentDetailProps) {
  const titleId = useId();
  const backRef = useRef<HTMLButtonElement>(null);
  const actions = useAgentActions(agent, (id) => onOpen(id));
  const status = agent ? agentStatus(agent) : NOT_SET_UP;

  useEffect(() => {
    backRef.current?.focus({ preventScroll: true });
  }, []);

  const close = () => onOpen(null);

  return (
    <div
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
            <MarkTile
              letters={markLetters(agent.name)}
              hue={AGENT_HUE}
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
          <small>{agent ? 'by your command' : 'Any agent that speaks ACP'}</small>
        </span>
        <StatusChip status={status} />
      </header>
      <ConfigSection title="How to connect">
        <AgentCommandForm
          key={agent?.id ?? 'new'}
          agent={agent}
          saving={actions.save.isPending}
          error={actions.saveError}
          onSave={(draft, onSaved) => actions.save.mutate(draft, { onSuccess: onSaved })}
        />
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
            />
          </ConfigSection>
          <ConfigSection title="Defaults for new chats">
            <AgentDefaults
              agent={agent}
              busy={actions.update.isPending}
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
