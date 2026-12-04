import { useId } from 'react';
import type { HostedAgentChoice, HostedProviderId } from '@spark-outpost/contracts';
import { ChoicePicker } from '../ui/ChoicePicker.tsx';

const SEPARATOR = ':';

export interface AgentPick {
  agent: HostedProviderId;
  model: string;
}

export function agentKey(agent: HostedProviderId, model: string): string {
  return `${agent}${SEPARATOR}${model}`;
}

export function defaultAgentKey(agents: readonly HostedAgentChoice[]): string {
  const first = agents.find((agent) => agent.id === 'claude') ?? agents[0];
  return first ? agentKey(first.id, first.defaultModel) : '';
}

export function agentPick(agents: readonly HostedAgentChoice[], key: string): AgentPick | null {
  for (const agent of agents) {
    const model = agent.models.find((entry) => agentKey(agent.id, entry.id) === key);
    if (model) return { agent: agent.id, model: model.id };
  }
  return null;
}

interface AgentFieldProps {
  agents: readonly HostedAgentChoice[];
  value: string;
  onChange: (key: string) => void;
}

export function AgentField({ agents, value, onChange }: AgentFieldProps) {
  const labelId = useId();
  const choices = agents.flatMap((agent) =>
    agent.models.map((model) => ({
      id: agentKey(agent.id, model.id),
      label: `${agent.name} · ${model.label}`,
    })),
  );
  return (
    <div className="field">
      <span id={labelId}>Agent</span>
      <ChoicePicker
        label="Agent"
        describedBy={labelId}
        value={value}
        choices={choices}
        onChange={onChange}
      />
    </div>
  );
}
