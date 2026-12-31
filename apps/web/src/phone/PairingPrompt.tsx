import './pairing-prompt.css';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { PendingPairing } from '@spark-outpost/contracts';
import { usePanelAnchor } from '../app/connection/use-panel-anchor.ts';
import { usePageHidden } from '../ui/use-page-hidden.ts';
import { requestRemoteTab, useDevicesTabShown } from './devices-tab.ts';
import { createPhoneApi, phoneKeys } from './phone-api.ts';
import { LOCAL_CONNECTION } from '../places/place-connection.ts';
import { apiFor } from '../places/place-queries.ts';
import {
  PAIRING_PROMPT_LABEL,
  PAIRING_PROMPT_OPEN,
  pairingPromptPollMs,
} from './pairing-prompt.ts';
import { useRemoteClient } from './use-remote-client.ts';

const phoneApi = apiFor(LOCAL_CONNECTION, createPhoneApi);

interface AnswerRequest {
  request: PendingPairing;
  to: 'confirm' | 'deny';
}

function Prompt({
  request,
  onOpenDevices,
}: {
  request: PendingPairing;
  onOpenDevices: () => void;
}) {
  const queryClient = useQueryClient();
  const anchor = usePanelAnchor();
  const answer = useMutation({
    mutationFn: ({ request: asked, to }: AnswerRequest) => phoneApi.answerPairing(asked.id, to),
    onSuccess: async (pending, { to }) => {
      await queryClient.cancelQueries({ queryKey: phoneKeys.pairings, exact: true });
      queryClient.setQueryData(phoneKeys.pairings, pending);
      if (to === 'confirm') void queryClient.invalidateQueries({ queryKey: phoneKeys.devices });
    },
    onError: () => void queryClient.invalidateQueries({ queryKey: phoneKeys.pairings }),
  });
  return (
    <aside className="pairing-prompt" aria-label={PAIRING_PROMPT_LABEL} style={anchor}>
      <p className="pairing-prompt-text" role="status" aria-live="polite">
        {request.deviceName} wants to pair ·{' '}
        <span className="pairing-prompt-code">{request.matchCode}</span>
      </p>
      <div className="pairing-prompt-actions">
        <button
          type="button"
          className="btn primary sm"
          disabled={answer.isPending}
          onClick={() => answer.mutate({ request, to: 'confirm' })}
        >
          Confirm
        </button>
        <button
          type="button"
          className="btn line sm"
          disabled={answer.isPending}
          onClick={() => answer.mutate({ request, to: 'deny' })}
        >
          Deny
        </button>
        <button
          type="button"
          className="btn ghost sm"
          onClick={() => {
            requestRemoteTab('devices');
            onOpenDevices();
          }}
        >
          {PAIRING_PROMPT_OPEN}
        </button>
      </div>
      {answer.error && (
        <p className="pairing-prompt-problem" role="alert">
          {answer.error.message}
        </p>
      )}
    </aside>
  );
}

export function PairingPrompt({ onOpenDevices }: { onOpenDevices: () => void }) {
  const hidden = usePageHidden();
  const { remote, session } = useRemoteClient();
  const onDevicesTab = useDevicesTabShown();
  const on = session !== undefined && !remote && session.address !== null;
  const pairings = useQuery({
    queryKey: phoneKeys.pairings,
    queryFn: phoneApi.pairings,
    enabled: on,
    refetchInterval: pairingPromptPollMs({ on, hidden, onDevicesTab }),
  });
  const request = pairings.data?.[0];
  if (!on || onDevicesTab || !request) return null;
  return <Prompt key={request.id} request={request} onOpenDevices={onOpenDevices} />;
}
