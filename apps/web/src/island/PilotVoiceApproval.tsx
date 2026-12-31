import { useCallback, useEffect, useRef, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { createApprovalsApi } from '../api/approvals.ts';
import { invalidateChatDetail } from '../api/chat-detail.ts';
import { challengeFor, challengeMs, confirms, type VoiceCard } from '../voice/pilot-approval.ts';
import { VOICE_APPROVAL_NOTE } from '@spark-outpost/contracts';
import { usePlaceApi } from '../places/PlaceScope.tsx';
import { desktopSpeech, useSpeechEvents } from '../voice/speech-bridge.ts';

export function PilotVoiceApproval({
  card,
  conversationId,
}: {
  card: VoiceCard;
  conversationId: string;
}) {
  const client = useQueryClient();
  const approvalsApi = usePlaceApi(createApprovalsApi);
  const root = useRef<HTMLDivElement>(null);
  const [challenge, setChallenge] = useState<ReturnType<typeof challengeFor> | null>(null);
  const key = JSON.stringify([card.id, card.runId, card.decision.payloadHash, card.app, card.read]);
  const armButton = useRef<HTMLButtonElement>(null);
  const cancelButton = useRef<HTMLButtonElement>(null);
  const restore = useRef(false);
  const armed = useRef(false);
  const decision = useMutation({
    mutationFn: async () => {
      if ((await desktopSpeech()?.pilotChallenge?.({ key })) !== true)
        throw new Error('Voice approval expired');
      return approvalsApi.decide(card.id, { ...card.decision, note: VOICE_APPROVAL_NOTE });
    },
    retry: false,
    networkMode: 'always',
    onSettled: () => {
      void invalidateChatDetail(client, conversationId);
    },
  });
  const clear = useCallback(() => {
    void desktopSpeech()
      ?.pilotChallenge?.(null)
      .catch(() => undefined);
    armed.current = false;
    setChallenge(null);
  }, []);
  function reset() {
    armed.current = false;
    setChallenge(null);
  }
  useEffect(() => {
    if (!challenge) {
      if (restore.current) armButton.current?.focus();
      restore.current = false;
      return;
    }
    restore.current = true;
    cancelButton.current?.focus();
    const timer = window.setTimeout(clear, challengeMs);
    document.addEventListener('visibilitychange', clear);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', clear);
    };
  }, [challenge, clear]);
  useSpeechEvents((event) => {
    if (!armed.current || !challenge) return;
    if (
      event.kind === 'wakeStop' ||
      event.kind === 'screenClosed' ||
      event.kind === 'speakerRejected'
    )
      return clear();
    if (event.kind !== 'wake') return;
    reset();
    if (
      !document.hidden &&
      root.current?.checkVisibility({ visibilityProperty: true, opacityProperty: true }) &&
      confirms(challenge, event, performance.now())
    )
      decision.mutate();
    else clear();
  });
  return (
    <div className="isl-screen-actions" ref={root}>
      {decision.isError ? (
        <span role="alert">Check this request in Spark before trying again.</span>
      ) : decision.isPending || decision.isSuccess ? (
        <span role="status">Checking approval…</span>
      ) : challenge ? (
        <>
          <span role="status">
            Say within 20 seconds
            <strong>
              Hey {card.name}, <span data-testid="pilot-phrase">{challenge.phrase}</span>
            </strong>
          </span>
          <button ref={cancelButton} type="button" className="isl-btn" onClick={clear}>
            Cancel voice approval
          </button>
        </>
      ) : (
        <button
          type="button"
          className="isl-btn"
          ref={armButton}
          onClick={() => {
            const next = challengeFor(card);
            void desktopSpeech()?.pilotChallenge?.({ key, phrase: next.phrase }).catch(clear);
            setChallenge(next);
            armed.current = true;
          }}
        >
          Use Voice ID to {card.read ? 'read' : 'open'} {card.app} for this request
        </button>
      )}
    </div>
  );
}
