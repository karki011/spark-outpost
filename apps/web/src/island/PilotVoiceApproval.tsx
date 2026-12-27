import { useEffect, useRef, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { approvalsApi } from '../api/approvals.ts';
import { invalidateChatDetail } from '../api/chat-detail.ts';
import { challengeFor, challengeMs, confirms, type VoiceCard } from '../voice/pilot-approval.ts';
import { useSpeechEvents } from '../voice/speech-bridge.ts';

export function PilotVoiceApproval({
  card,
  conversationId,
}: {
  card: VoiceCard;
  conversationId: string;
}) {
  const client = useQueryClient();
  const root = useRef<HTMLDivElement>(null);
  const [challenge, setChallenge] = useState<ReturnType<typeof challengeFor> | null>(null);
  const armed = useRef(false);
  const decision = useMutation({
    mutationFn: () => approvalsApi.decide(card.id, card.decision),
    retry: false,
    networkMode: 'always',
    onSettled: () => {
      void invalidateChatDetail(client, conversationId);
    },
  });
  function clear() {
    armed.current = false;
    setChallenge(null);
  }
  useEffect(() => {
    if (!challenge) return;
    const timer = window.setTimeout(clear, challengeMs);
    document.addEventListener('visibilitychange', clear);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', clear);
    };
  }, [challenge]);
  useSpeechEvents((event) => {
    if (!armed.current || !challenge) return;
    if (
      event.kind === 'wakeStop' ||
      event.kind === 'screenClosed' ||
      event.kind === 'speakerRejected'
    )
      return clear();
    if (event.kind !== 'wake') return;
    clear();
    if (
      !document.hidden &&
      root.current?.checkVisibility({ visibilityProperty: true, opacityProperty: true }) &&
      confirms(challenge, event, performance.now())
    )
      decision.mutate();
  });
  return (
    <div className="isl-screen-actions" ref={root}>
      {decision.isError ? (
        <span role="alert">Check this request in Spark before trying again.</span>
      ) : decision.isPending || decision.isSuccess ? (
        <span role="status">Checking approval…</span>
      ) : challenge ? (
        <>
          <span>Say within 20 seconds</span>
          <strong>
            Hey {card.name}, <span data-testid="pilot-phrase">{challenge.phrase}</span>
          </strong>
          <button type="button" className="isl-btn" onClick={clear}>
            Cancel voice approval
          </button>
        </>
      ) : (
        <button
          type="button"
          className="isl-btn"
          onClick={() => {
            setChallenge(challengeFor(card));
            armed.current = true;
          }}
        >
          Use Voice ID to {card.read ? 'read' : 'open'} {card.app} for this request
        </button>
      )}
    </div>
  );
}
