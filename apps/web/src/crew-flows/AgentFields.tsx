import { useQuery } from '@tanstack/react-query';
import type { ProviderSetup, WorkflowAgent } from '@spark-outpost/contracts';
import { CAPABILITIES_STALE_MS, capabilitiesQuery } from '../api/client.ts';
import { useCustomAgents } from '../api/custom-agents.ts';
import { setupApi, setupKey } from '../api/setup.ts';
import { effortOptions, modeChoices, modelChoices } from '../providers/ProviderDefaults.tsx';
import { shortLabel } from '../chat/composer/model-options.ts';
import { requestSettings } from '../settings/settings-request.ts';
import { ChoicePicker, type PickerChoice } from '../ui/ChoicePicker.tsx';
import { agentChoices, agentKey, patchAgent, withAgentKey } from './agent-choice.ts';

const KEEP = '';

interface AgentFieldsProps {
  agent: WorkflowAgent | undefined;
  below: string | null;
  empty: string;
  name: string;
  showMode: boolean;
  modeHint?: string;
  onChange: (agent: WorkflowAgent | undefined) => void;
}

export function useProviderSetups(): readonly ProviderSetup[] {
  const setup = useQuery({ queryKey: setupKey, queryFn: setupApi.get });
  return setup.data?.providers ?? [];
}

export function useModelLabel(provider: string | null): (model: string) => string {
  const providers = useProviderSetups();
  const ready = providers.find((entry) => entry.id === provider && entry.connection);
  const capabilities = useQuery({
    ...capabilitiesQuery(ready?.id ?? 'claude'),
    staleTime: CAPABILITIES_STALE_MS,
    enabled: ready?.connection?.method === 'cli',
  });
  return (model) =>
    shortLabel(capabilities.data?.models.find((entry) => entry.id === model)?.label ?? model);
}

function withKeep(label: string, choices: readonly PickerChoice[]): PickerChoice[] {
  return [{ id: KEEP, label }, ...choices];
}

export function AgentFields(props: AgentFieldsProps) {
  const { agent, below, empty, name, showMode, onChange } = props;
  const providers = useProviderSetups();
  const { agents: custom } = useCustomAgents();
  const providerId = agent?.provider ?? below;
  const provider = providers.find((entry) => entry.id === providerId && entry.connection) ?? null;
  const capabilities = useQuery({
    ...capabilitiesQuery(provider?.id ?? 'claude'),
    staleTime: CAPABILITIES_STALE_MS,
    enabled: provider?.connection?.method === 'cli',
  });
  const models = provider?.connection ? modelChoices(provider.connection, capabilities.data) : [];
  const efforts = provider
    ? effortOptions(provider, capabilities.data, agent?.model ?? null).map(({ id, label }) => ({
        id,
        label,
      }))
    : [];
  const modes = modeChoices(capabilities.data, agent?.agentMode ?? null);
  const keep = provider ? `${provider.name} default` : 'Default';
  return (
    <div className="wf-agent-fields">
      <div className="field">
        <span>Agent</span>
        <ChoicePicker
          label={`Agent for ${name}`}
          showNote={false}
          choices={agentChoices(providers, custom, empty)}
          value={agentKey(agent)}
          actions={[
            {
              id: 'set-up',
              label: 'Set up another agent…',
              description: 'Opens Settings → AI providers.',
              onSelect: () => requestSettings('ai'),
            },
          ]}
          onChange={(key) => onChange(withAgentKey(key))}
        />
      </div>
      {provider && (
        <div className="field">
          <span>Model</span>
          <ChoicePicker
            label={`Model for ${name}`}
            showNote={false}
            choices={withKeep(keep, models)}
            value={agent?.model ?? KEEP}
            onChange={(id) => onChange(patchAgent(agent, { model: id || null }))}
          />
        </div>
      )}
      {provider && efforts.length > 0 && (
        <div className="field">
          <span>Effort</span>
          <ChoicePicker
            label={`Effort for ${name}`}
            showNote={false}
            choices={withKeep(keep, efforts)}
            value={agent?.effort ?? KEEP}
            onChange={(id) => onChange(patchAgent(agent, { effort: id || null }))}
          />
        </div>
      )}
      {provider && showMode && (
        <div className="field">
          <span>Mode</span>
          <ChoicePicker
            label={`Mode for ${name}`}
            showNote={false}
            choices={withKeep('The run’s mode', modes)}
            value={agent?.agentMode ?? KEEP}
            onChange={(id) => onChange(patchAgent(agent, { agentMode: id || null }))}
          />
          {props.modeHint && <small className="note">{props.modeHint}</small>}
        </div>
      )}
    </div>
  );
}
