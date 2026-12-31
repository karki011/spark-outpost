import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CAPABILITIES_STALE_MS, capabilitiesQuery, queryKeys, useApi } from '../api/client.ts';
import {
  unavailableText,
  type CapabilityOption,
  type Choice,
  type ModelOption,
  type ProviderCapabilities,
  type ProviderConnection,
  type ProviderSetup,
  type UpdateProviderDefaultsRequest,
} from '@spark-outpost/contracts';
import { createSetupApi, setupKey } from '../api/setup.ts';
import { usePlaceApi } from '../places/PlaceScope.tsx';
import {
  cleanDescription,
  effortNote,
  optionLabel,
  effortFallback,
  effortsOfModel,
  selectableEfforts,
  type UnusableChoice,
} from '../chat/composer/model-options.ts';
import { UnusableModelNotice } from '../chat/composer/UnusableModelNotice.tsx';
import { withCurrentMode } from '../chat/composer/mode-summary.ts';
import { ChoicePicker } from '../ui/ChoicePicker.tsx';

function toChoice(
  id: string,
  label: string,
  description: string,
  unavailableReason: string | null = null,
): Choice {
  return { id, label, description, risky: false, unavailableReason };
}

function unusableReason(model: ModelOption, capabilities: ProviderCapabilities): string | null {
  if (model.availability !== 'unusable') return null;
  return `Not available with your ${capabilities.access?.signIn ?? 'sign-in'}`;
}

export function modeChoices(
  capabilities: ProviderCapabilities | undefined,
  current: string | null,
) {
  const modes = withCurrentMode(capabilities?.modes ?? [], current);
  return modes.map((mode) =>
    toChoice(
      mode.id,
      mode.id === capabilities?.defaultMode ? `${mode.label} (default)` : mode.label,
      mode.description ?? '',
    ),
  );
}

export function modelChoices(
  connection: ProviderConnection,
  capabilities: ProviderCapabilities | undefined,
): Choice[] {
  return connection.method === 'cli' && capabilities
    ? capabilities.models.map((model) =>
        toChoice(
          model.id,
          optionLabel(model, capabilities),
          cleanDescription(model) ?? '',
          unusableReason(model, capabilities),
        ),
      )
    : connection.models.map((model) => toChoice(model.id, model.label, ''));
}

export function defaultIssue(
  capabilities: ProviderCapabilities | undefined,
): UnusableChoice | null {
  const access = capabilities?.access;
  if (!access?.defaultIssue) return null;
  return {
    text: unavailableText(access.signIn, access.defaultIssue.model.label),
    switchTo: access.defaultIssue.suggestion,
  };
}

const MODEL_NOTE = 'New chats start on this model. A chat can pick another in its model picker.';
const PER_CHAT = 'per-chat';
const PER_CHAT_NOTE = 'Each chat keeps its own effort.';
const STARTING_EFFORT = 'medium';

function effortDefaultNote(effort: string): string {
  return effort === STARTING_EFFORT
    ? 'New chats start at the model’s own default effort, or at this one when it has none.'
    : 'New chats start at this effort on every model that offers it.';
}

export function effortOptions(
  provider: ProviderSetup,
  capabilities: ProviderCapabilities | undefined,
  modelId?: string | null,
): CapabilityOption[] {
  const reported = selectableEfforts(capabilities);
  const efforts =
    reported.length > 0
      ? reported
      : provider.efforts.map(({ id, label, description }) => ({ id, label, description }));
  return effortsOfModel(efforts, capabilities, modelId);
}

function ProbeFailed({ provider, error }: { provider: ProviderSetup; error: Error }) {
  const queryClient = useQueryClient();
  const api = useApi();
  const retry = useMutation({
    mutationFn: () => api.getCapabilities(provider.id, true),
    onSuccess: (capabilities) =>
      queryClient.setQueryData(queryKeys.capabilities(provider.id), capabilities),
  });
  const reason = retry.error instanceof Error ? retry.error.message : error.message;
  return (
    <div className="pconf-actions" role="alert">
      <small className="pconf-muted">
        Couldn't read {provider.name}'s models and modes: {reason}
      </small>
      <button
        type="button"
        className="btn line xs"
        onClick={() => retry.mutate()}
        disabled={retry.isPending}
      >
        {retry.isPending ? 'Asking…' : 'Try again'}
      </button>
    </div>
  );
}

interface ProviderDefaultsProps {
  provider: ProviderSetup;
  connection: ProviderConnection;
}

function useDefaultChoices(provider: ProviderSetup, connection: ProviderConnection) {
  const api = useApi();
  const capabilities = useQuery({
    ...capabilitiesQuery(provider.id, api),
    staleTime: CAPABILITIES_STALE_MS,
  });
  const models = modelChoices(connection, capabilities.data);
  const offered = models.some((model) => model.id === connection.model);
  const selectedModel = offered ? connection.model : (capabilities.data?.defaultModel ?? null);
  const efforts = effortOptions(provider, capabilities.data, selectedModel);
  const effort = efforts.find((choice) => choice.id === connection.effort) ?? null;
  const agentMode = connection.agentMode ?? capabilities.data?.defaultMode ?? null;
  const modes = modeChoices(capabilities.data, agentMode);
  return { capabilities, models, efforts, effort, selectedModel, agentMode, modes };
}

export function useDefaultsSummary(provider: ProviderSetup, connection: ProviderConnection) {
  const { models, effort, selectedModel, agentMode, modes } = useDefaultChoices(
    provider,
    connection,
  );
  const model = models.find((choice) => choice.id === selectedModel)?.label ?? 'CLI model';
  const mode = modes.find((choice) => choice.id === agentMode)?.label ?? 'CLI mode';
  return [model, mode, effort ? effort.label : 'effort per chat']
    .map((part) => part.replace(' (default)', ''))
    .join(' · ');
}

export function ProviderDefaults({ provider, connection }: ProviderDefaultsProps) {
  const queryClient = useQueryClient();
  const setupApi = usePlaceApi(createSetupApi);
  const mutation = useMutation({
    mutationFn: (update: UpdateProviderDefaultsRequest) =>
      setupApi.updateDefaults(provider.id, update),
    onSuccess: (state, update) => {
      queryClient.setQueryData(setupKey, state);
      if (update.model !== undefined) {
        void queryClient.invalidateQueries({ queryKey: queryKeys.capabilities(provider.id) });
        void queryClient.invalidateQueries({ queryKey: ['chat-defaults'] });
      }
      if (update.model !== undefined || update.effort !== undefined) {
        void queryClient.invalidateQueries({ queryKey: queryKeys.conversations });
      }
    },
  });
  const { capabilities, models, efforts, effort, selectedModel, agentMode, modes } =
    useDefaultChoices(provider, connection);

  const issue = defaultIssue(capabilities.data);
  const fallback = effortFallback(connection.effort, capabilities.data, selectedModel);
  const probeError = capabilities.isError && !capabilities.data ? capabilities.error : null;
  return (
    <>
      {probeError && <ProbeFailed provider={provider} error={probeError} />}
      <dl className="conn-details pdefaults">
        <div className="pdef">
          <dt>Model</dt>
          <dd>
            {models.length === 0 ? (
              <span className="muted">
                {capabilities.isFetching
                  ? `Asking ${provider.name} for its models…`
                  : `Whatever your ${provider.cli} CLI is set to`}
              </span>
            ) : (
              <ChoicePicker
                label={`${provider.name} model`}
                choices={models}
                value={selectedModel ?? ''}
                onChange={(id) => mutation.mutate({ model: id })}
              />
            )}
            <small className="note">{MODEL_NOTE}</small>
          </dd>
        </div>
        <div className="pdef">
          <dt>Mode</dt>
          <dd>
            {modes.length === 0 ? (
              <span className="muted">
                {capabilities.isFetching
                  ? `Asking ${provider.name} for its modes…`
                  : `Whatever your ${provider.cli} CLI is set to`}
              </span>
            ) : (
              <ChoicePicker
                label={`${provider.name} default mode`}
                choices={modes}
                value={agentMode ?? ''}
                onChange={(id) => mutation.mutate({ agentMode: id })}
              />
            )}
          </dd>
        </div>
        <div className="pdef">
          <dt>Effort</dt>
          <dd>
            <ChoicePicker
              label={`${provider.name} effort`}
              choices={[
                toChoice(PER_CHAT, 'Per chat', PER_CHAT_NOTE),
                ...efforts.map((choice) =>
                  toChoice(choice.id, choice.label, effortNote(choice) ?? ''),
                ),
              ]}
              value={effort?.id ?? PER_CHAT}
              onChange={(id) => mutation.mutate({ effort: id === PER_CHAT ? null : id })}
            />
            {effort && <small className="note">{effortDefaultNote(effort.id)}</small>}
            {fallback && <small className="note">{fallback}</small>}
          </dd>
        </div>
      </dl>
      {issue && (
        <UnusableModelNotice
          issue={issue}
          detail="It is your default model."
          busy={mutation.isPending}
          onSwitch={(model) => mutation.mutate({ model })}
        />
      )}
    </>
  );
}
