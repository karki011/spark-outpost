import { useEffect, useRef } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { ConversationDetail } from '@spark-outpost/contracts';
import { applyRunEvent, initialRunProjection } from '../chat/run-projection.ts';
import { runStreamClient } from '../chat/use-run-stream.ts';
import { desktopSpeech } from '../voice/speech-bridge.ts';
import { useSpeechSeeds } from '../voice/speech-seed.tsx';
import type { AskRow } from './ask-history-model.ts';
import { createSpokenAnswer } from './spoken-answer.ts';

export interface SpokenRequest {
  key: string;
  seedId?: number;
  aloud: boolean;
}

export function useSpokenAnswer(
  request: SpokenRequest | null,
  detail: ConversationDetail | undefined,
  rows: AskRow[],
) {
  const client = useQueryClient();
  const { seed, onPlaybackEnd, speakAnswers } = useSpeechSeeds();
  const stream = useRef<ReturnType<typeof createSpokenAnswer> | null>(null);
  const run = request
    ? detail?.runs.findLast((r) => r.userMessageId === request.key && !r.parentRunId)
    : null;
  const active = run?.status === 'running' || run?.status === 'queued';
  const runId = active && request?.aloud && speakAnswers ? run.id : null;
  const conversationId = run?.conversationId;
  const failed =
    run?.cancelRequested ||
    run?.status === 'failed' ||
    run?.status === 'cancelled' ||
    run?.status === 'outcome_unknown';
  const exchange = request ? rows.findLast((r) => r.key === request.key) : null;
  const answer = exchange?.kind === 'exchange' && !exchange.live ? exchange.answer : null;

  useEffect(() => {
    const speech = desktopSpeech();
    if (!request || !speech) return;
    const output = createSpokenAnswer(
      request.aloud ? speech : { speak: async () => null, hush: speech.hush },
      (outcome) => {
        if (request.seedId === undefined || stream.current !== output) return;
        if (outcome !== 'silent') onPlaybackEnd?.(request.seedId);
        if (outcome !== 'interrupted') void speech.follow?.();
      },
    );
    stream.current = output;
    const off = speech.onEvent((event) => {
      if (event.kind === 'spoken') output.spoken(event.id, event.interrupted);
      if (
        event.kind === 'press' ||
        event.kind === 'wake' ||
        event.kind === 'speechInterrupted' ||
        event.kind === 'wakeStop'
      )
        output.cancel();
    });
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') output.cancel(false);
    };
    window.addEventListener('keydown', escape, true);
    return () => {
      off();
      window.removeEventListener('keydown', escape, true);
      stream.current = null;
      output.cancel();
    };
  }, [request, onPlaybackEnd]);

  useEffect(() => {
    if (failed || (request?.aloud && !speakAnswers) || (seed && seed.kind !== 'ask'))
      stream.current?.cancel();
    else if (answer && !active) stream.current?.update(answer, true);
  }, [request, seed, failed, answer, active, speakAnswers]);

  useEffect(() => {
    const output = stream.current;
    if (!output || !runId || !conversationId || failed) return;
    let projection = initialRunProjection;
    return runStreamClient(client).subscribe(runId, conversationId, {
      event(seq, event) {
        const previous = projection.text;
        projection = applyRunEvent(projection, seq, event);
        if (projection.status === 'failed' || projection.status === 'cancelled') output.cancel();
        else if (projection.text !== previous) output.update(projection.text);
      },
    });
  }, [client, request, runId, conversationId, failed]);
}
