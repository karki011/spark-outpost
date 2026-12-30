import './approvals/timed-out.css';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { providerIdSchema, shownModelName } from '@spark-outpost/contracts';
import { CAPABILITIES_STALE_MS, capabilitiesQuery, queryKeys, useApi } from '../api/client.ts';
import { invalidateChatDetail } from '../api/chat-detail.ts';
import { limitSwitchChoices, reachedLimit } from './limit-switch.ts';

interface LimitSwitchProps {
  compact?: boolean;
  conversationId: string;
  provider: string;
  chatProvider: string | null;
  chatModel: string | null;
  error: string | null;
  details: string | null;
  retryContent: string | null;
}

export function LimitSwitch(props: LimitSwitchProps) {
  const provider = providerIdSchema.safeParse(props.provider);
  const limited =
    reachedLimit(props.error) && provider.success && props.chatProvider === props.provider;
  const api = useApi();
  const capabilities = useQuery({
    ...capabilitiesQuery(provider.data ?? 'claude', api),
    staleTime: CAPABILITIES_STALE_MS,
    enabled: limited,
  });
  const queryClient = useQueryClient();
  const switchModel = useMutation({
    mutationFn: async (model: string) => {
      await api.updateChatSettings(props.conversationId, { model });
      if (props.retryContent) {
        await api.sendMessage(props.conversationId, crypto.randomUUID(), props.retryContent);
      }
    },
    onSettled: () =>
      Promise.all([
        invalidateChatDetail(queryClient, props.conversationId),
        queryClient.invalidateQueries({ queryKey: queryKeys.conversations, exact: true }),
      ]),
  });
  if (!limited) return null;
  const choices = limitSwitchChoices(capabilities.data, props.chatModel, props.details, new Date());
  if (choices.length === 0 && !switchModel.isError) return null;
  const busy = switchModel.isPending || (switchModel.isSuccess && props.retryContent !== null);
  const controls = (
    <div className="timed-out" role="group" aria-label="Switch this chat's model">
      {choices.map((model) => (
        <button
          key={model.id}
          type="button"
          className="btn line sm"
          disabled={busy}
          onClick={() => switchModel.mutate(model.id)}
        >
          {props.retryContent
            ? `Switch to ${shownModelName(model)} and try again`
            : `Switch to ${shownModelName(model)}`}
        </button>
      ))}
      {switchModel.isError && (
        <span className="timed-out-err" role="alert">
          {switchModel.error.message}
        </span>
      )}
    </div>
  );
  return props.compact ? (
    <details className="handoff-alternatives">
      <summary>Other models</summary>
      {controls}
    </details>
  ) : (
    controls
  );
}
