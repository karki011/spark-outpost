import './rail-crew.css';
import type { ReactNode } from 'react';
import type { ConversationDetail } from '@spark-outpost/contracts';
import { formatDuration } from '../../audit/audit-model.ts';
import { useLeadSteps } from '../../crew/lead-steps.ts';
import { openAgentTv } from '../../crew/agent-tv-store.ts';
import { CrewBlob } from '../../crew/CrewBlob.tsx';
import { CREW_TONES, type CrewTone } from '../../crew/CrewMemberRow.tsx';
import { crewAgentWord, type CrewAgent, type CrewState } from '../../crew/crew-model.ts';
import { CheckIcon, XIcon } from '../../ui/icons.tsx';
import { CostText } from '../../usage/CostText.tsx';
import { formatTokens } from '../composer/model-options.ts';
import { crewHeading, crewJob, crewSectionLabel, NO_USAGE_YET, railCrew } from './rail-model.ts';

interface RailCrewProps {
  conversationId: string;
  agents: readonly CrewAgent[];
  mode: string;
}

function ToneMark({ tone }: { tone: CrewTone }) {
  if (tone === 'done') return <CheckIcon />;
  if (tone === 'failed') return <XIcon />;
  return <i className="crail-agent-dot" />;
}

const ENDED: ReadonlySet<CrewState> = new Set(['done', 'failed', 'stopped', 'inactive']);

interface UsagePart {
  id: string;
  node: ReactNode;
}

function usageParts(agent: CrewAgent): UsagePart[] {
  const parts: UsagePart[] = [];
  if (agent.tokens !== null)
    parts.push({ id: 'tokens', node: `${formatTokens(agent.tokens)} tok` });
  if (agent.usageWait) parts.push({ id: 'cost', node: agent.usageWait });
  else if (agent.state === 'queued' && agent.costUsd === null)
    parts.push({ id: 'cost', node: 'not started' });
  else if (agent.costUsd !== null || agent.tokens !== null)
    parts.push({
      id: 'cost',
      node: <CostText usd={agent.costUsd} source={agent.costSource} empty="no cost" compact />,
    });
  if (agent.durationMs !== null) parts.push({ id: 'time', node: formatDuration(agent.durationMs) });
  if (parts.length > 0) return parts;
  const ended = ENDED.has(agent.state);
  return [{ id: 'none', node: ended ? 'no usage reported' : NO_USAGE_YET }];
}

function RailAgent({ agent, solo }: { agent: CrewAgent; solo: boolean }) {
  const tone = CREW_TONES[agent.state];
  const job = crewJob(agent);
  const usage = usageParts(agent);
  return (
    <li className="crail-agent" data-state={agent.state}>
      <CrewBlob
        name={agent.name}
        provider={agent.provider}
        state={agent.state}
        size={16}
        blobId={agent.blobId}
      />
      <span className="crail-agent-id">
        <b>{agent.name}</b>
        {(!solo || tone !== 'active') && (
          <span className={`crail-agent-state ${tone}`}>
            <span className="crail-agent-mark" aria-hidden="true">
              <ToneMark tone={tone} />
            </span>
            {crewAgentWord(agent)}
          </span>
        )}
      </span>
      {job && (
        <span className="crail-agent-line" title={job}>
          {job}
        </span>
      )}
      <span className="crail-agent-line crail-agent-usage">
        {usage.map((part, index) => (
          <span key={part.id}>
            {index > 0 && ' · '}
            {part.node}
          </span>
        ))}
      </span>
    </li>
  );
}

export function RailCrew({ conversationId, agents, mode }: RailCrewProps) {
  const label = crewSectionLabel(agents);
  return (
    <section className="crail-crew" aria-label={label}>
      <div className="crail-head">
        <h3 className="crail-title">{crewHeading(agents, mode)}</h3>
        <button
          type="button"
          className="crail-link"
          aria-label="Open Agent TV"
          onClick={() => openAgentTv(conversationId)}
        >
          Agent TV
        </button>
      </div>
      <ul tabIndex={0} aria-label={agents.length === 1 ? label : 'Crew members'}>
        {agents.map((agent) => (
          <RailAgent key={agent.id} agent={agent} solo={agents.length === 1} />
        ))}
      </ul>
    </section>
  );
}

export function LiveRailCrew({ detail, mode }: { detail: ConversationDetail; mode: string }) {
  const agents = railCrew(detail, useLeadSteps());
  if (agents.length === 0) return null;
  return <RailCrew conversationId={detail.conversation.id} agents={agents} mode={mode} />;
}
