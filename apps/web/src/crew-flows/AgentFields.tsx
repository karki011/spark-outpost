import { useQuery } from '@tanstack/react-query';
import type { ProviderSetup, WorkflowAgent } from '@spark-outpost/contracts';
import { CAPABILITIES_STALE_MS, capabilitiesQuery, useApi } from '../api/client.ts';
import { useCustomAgents } from '../api/custom-agents.ts';
import { createSetupApi, setupKey } from '../api/setup.ts';
import { usePlaceApi } from '../places/PlaceScope.tsx';
import { effortOptions, modeChoices, modelChoices } from '../providers/ProviderDefaults.tsx';
import { modeLabel } from '../chat/composer/mode-summary.ts';
import { modelName } from '../tasks/model-names.ts';
import { requestSettings } from '../settings/settings-request.ts';
import { ChoicePicker, type PickerChoice } from '../ui/ChoicePicker.tsx';
import {
  agentChoices,
  agentKey,
  markChosen,
  modeChoiceLabel,
  patchAgent,
  withAgentKey,
  type KeepLabels,
} from './agent-choice.ts';
import { MODE_FROM_CHAT } from './agent-words.ts';

const KEEP = '';

interface AgentFieldsProps {
  agent: WorkflowAgent | undefined;
  below: string | null;
  empty: string;
  name: string;
  showMode: boolean;
  modeHint?: string;
  chosenFrom?: string;
  keep?: (provider: string) => KeepLabels;
  onChange: (agent: WorkflowAgent | undefined) => void;
}

export function useProviderSetups(): readonly ProviderSetup[] {
  const setupApi = usePlaceApi(createSetupApi);
  const setup = useQuery({ queryKey: setupKey, queryFn: setupApi.get });
  return setup.data?.providers ?? [];
}

function useReadyCapabilities(provider: string | null) {
  const api = useApi();
  const providers = useProviderSetups();
  const ready = providers.find((entry) => entry.id === provider && entry.connection);
  return useQuery({
    ...capabilitiesQuery(ready?.id ?? 'claude', api),
    staleTime: CAPABILITIES_STALE_MS,
    enabled: ready?.connection?.method === 'cli',
  });
}

export function useModelLabel(provider: string | null): (model: string) => string {
  const capabilities = useReadyCapabilities(provider);
  return (model) => modelName(capabilities.data?.models ?? [], model);
}

export function useModeLabel(provider: string | null): (mode: string) => string {
  const capabilities = useReadyCapabilities(provider);
  return (mode) => modeLabel(capabilities.data?.modes ?? [], mode);
}

function withKeep(label: string, choices: readonly PickerChoice[]): PickerChoice[] {
  return [{ id: KEEP, label }, ...choices];
}

export function AgentFields(props: AgentFieldsProps) {
  const { agent, below, empty, name, showMode, onChange } = props;
  const api = useApi();
  const providers = useProviderSetups();
  const { agents: custom } = useCustomAgents();
  const providerId = agent?.provider ?? below;
  const provider = providers.find((entry) => entry.id === providerId && entry.connection) ?? null;
  const capabilities = useQuery({
    ...capabilitiesQuery(provider?.id ?? 'claude', api),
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
  const modes = modeChoices(capabilities.data, agent?.agentMode ?? null).map((choice) => ({
    ...choice,
    label: modeChoiceLabel(choice.label),
  }));
  const chosen = (choices: readonly PickerChoice[], value: string | null | undefined) =>
    markChosen(choices, value, props.chosenFrom);
  const fallback = provider ? `${provider.name} default` : 'Default';
  const keep = provider && props.keep ? props.keep(provider.name) : null;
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
            choices={withKeep(keep?.model ?? fallback, chosen(models, agent?.model))}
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
            choices={withKeep(keep?.effort ?? fallback, chosen(efforts, agent?.effort))}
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
            choices={withKeep(keep?.mode ?? MODE_FROM_CHAT, chosen(modes, agent?.agentMode))}
            value={agent?.agentMode ?? KEEP}
            onChange={(id) => onChange(patchAgent(agent, { agentMode: id || null }))}
          />
          {props.modeHint && <small className="note">{props.modeHint}</small>}
        </div>
      )}
    </div>
  );
}
