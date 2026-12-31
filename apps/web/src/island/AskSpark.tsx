import { suggestedGuide } from '../voice/guide-plan.ts';
import { useSpeechStatus } from '../voice/speech-bridge.ts';
import { ScreenCard } from './ScreenCard.tsx';
import { useSpokenAnswer, type SpokenRequest } from './use-spoken-answer.ts';
import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { assistantSpeaker } from '@spark-outpost/contracts';
import { queryKeys, useApi } from '../api/client.ts';
import { assistantKeys, createAssistantApi } from '../api/assistant.ts';
import { usePlaceApi } from '../places/PlaceScope.tsx';
import { keepSettingsReply } from '../api/assistant-cache.ts';
import { useAssistantIdentity } from '../api/assistant-identity.ts';
import { TeammateFace } from '../teammates/TeammateFace.tsx';
import type { Voice } from '../spark/voice.ts';
import { ExternalLinkIcon } from '../ui/icons.tsx';
import { useMinuteClock } from '../ui/use-minute-clock.ts';
import { SecretWarning } from '../ui/SecretWarning.tsx';
import { useSecretGuard } from '../ui/use-secret-guard.ts';
import { askRows, lastExchange } from './ask-history-model.ts';
import { AskLog, type AskLinks } from './AskLog.tsx';
import { assistantCards, useAssistant } from './ask-assistant.ts';
import { useAsk } from '../ask/use-ask.ts';
import { plainLine } from './plain-line.ts';
import type { AskSession } from './use-ask-session.ts';
import { MicButton } from '../voice/MicButton.tsx';
import { useSeed, useSpeechSeeds } from '../voice/speech-seed.tsx';
import { useDictationDraft } from '../voice/use-dictation-draft.ts';

interface AskSparkProps {
  closeScreen?: (() => void) | undefined;
  compact?: boolean;
  voiceAnswer?: boolean;
  voice: Voice;
  focusDelay: number;
  session: AskSession;
  links: AskLinks;
}

const CHEER_MS = 1_400;
const ASKED_CHIPS = ['Who needs me?', 'What’s running?'];

function useCheer(thinking: boolean, latest: string | null): string | null {
  const [cheer, setCheer] = useState<string | null>(null);
  const was = useRef(thinking);
  useEffect(() => {
    const finished = was.current && !thinking;
    was.current = thinking;
    if (!finished || !latest) return;
    const start = setTimeout(() => setCheer(latest), 0);
    const stop = setTimeout(() => setCheer(null), CHEER_MS);
    return () => {
      clearTimeout(start);
      clearTimeout(stop);
    };
  }, [thinking, latest]);
  return cheer;
}

export function AskSpark({
  closeScreen,
  voiceAnswer,
  compact,
  voice,
  focusDelay,
  session,
  links,
}: AskSparkProps) {
  const queryClient = useQueryClient();
  const api = useApi();
  const assistantApi = usePlaceApi(createAssistantApi);
  const speechStatus = useSpeechStatus();
  const { startGuide, focusAsk, speakAnswers, pilot, seed: currentSeed } = useSpeechSeeds();
  const [ignoredScreen, setIgnoredScreen] = useState<number | null>(null);
  const screenOnly =
    currentSeed?.kind === 'ask' && currentSeed.screen && currentSeed.id !== ignoredScreen;
  const assistant = useAssistant(!pilot?.search && !screenOnly);
  const { history, pages, asks, send, sending, error: askError } = useAsk();
  const now = useMinuteClock();
  const [text, setText] = useState('');

  const [reviewing, setReviewing] = useState(false);
  const [blockedWake, setBlockedWake] = useState(false);
  const heard = useRef<string | null>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const secrets = useSecretGuard(text);
  const detail = assistant.detail;
  const voiceDraft = useDictationDraft(
    text,
    (value) => {
      setBlockedWake(false);
      heard.current = value.trim();
      setText(value);
    },
    assistant.id ?? 'ask',
    () => {
      inputRef.current?.focus({ preventScroll: true });
    },
  );
  const run = detail?.conversation.latestRun;
  const thinking = run?.status === 'queued' || run?.status === 'running';

  useEffect(() => {
    if (compact || voiceAnswer) return;
    const timer = setTimeout(() => inputRef.current?.focus({ preventScroll: true }), focusDelay);
    return () => clearTimeout(timer);
  }, [compact, focusDelay, voiceAnswer]);

  useEffect(() => {
    const conversation = detail?.conversation;
    if (!screenOnly && !compact && conversation?.unread && !thinking)
      void api.markConversationSeen(conversation.id).catch(() => null);
  }, [api, compact, detail, thinking, screenOnly]);

  const newTopic = useMutation({
    mutationFn: assistantApi.newTopic,
    onSuccess: (view) => {
      heard.current = null;
      setRequest(null);
      keepSettingsReply(queryClient, view);
      void queryClient.invalidateQueries({ queryKey: assistantKeys.history });
      if (view.conversationId) {
        void queryClient.invalidateQueries({
          queryKey: queryKeys.conversation(view.conversationId),
        });
      }
      inputRef.current?.focus({ preventScroll: true });
    },
  });

  const [request, setRequest] = useState<SpokenRequest | null>(null);
  const submit = () => {
    const question = text.trim();
    if (voiceDraft.dictation.active || !question || secrets.blocks(text)) return;
    setBlockedWake(false);
    setText('');
    const spoken = reviewing || heard.current === question;
    setReviewing(false);
    heard.current = null;
    const id = send(question, spoken);
    setRequest(spoken && !reviewing && speakAnswers ? { key: id, aloud: true } : null);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return;
    event.preventDefault();
    submit();
  };

  const seed = useSeed(
    'ask',
    (next) => {
      if (consumed.has(next)) return;
      setBlockedWake(false);

      if (next.screen && (text.trim() || voiceDraft.dictation.active)) {
        setIgnoredScreen(next.id);
        setBlockedWake(true);
        return;
      }
      if (reviewing && text.trim()) {
        setBlockedWake(true);
        return;
      }
      if (next.screen) return;
      if (next.handsFree !== undefined) {
        consumed.add(next);
        if (text.trim() || voiceDraft.dictation.active) {
          setBlockedWake(true);
          return;
        }
      }
      const question = next.question.trim();
      if (
        next.handsFree &&
        !next.answer &&
        !sending &&
        !thinking &&
        question &&
        !secrets.blocks(question)
      ) {
        heard.current = null;
        setRequest({ key: send(question, true), seedId: next.id, aloud: !!speakAnswers });
        return;
      }
      setRequest(null);
      heard.current = null;
      if (next.answer) {
        session.add(next.question, next.answer.text, next.answer.chats);
        return;
      }
      heard.current = next.question.trim();
      setText(next.question);
      inputRef.current?.focus({ preventScroll: true });
    },
    () => {
      if (!blockedWake && !reviewing) submit();
    },
  );

  const identity = useAssistantIdentity();
  const speaker = assistantSpeaker(identity);
  const rows = askRows(pages ?? [], session.answers, asks, now);
  const latest = lastExchange(rows);
  const answerOnly = !!(
    (voiceAnswer || compact) &&
    request &&
    request?.seedId === seed?.id &&
    seed?.handsFree &&
    !blockedWake &&
    !text
  );
  const visibleRows = answerOnly
    ? rows.filter((row) => row.kind === 'exchange' && row.key === request.key)
    : rows;
  useSpokenAnswer(request, detail, rows);
  const cheer = useCheer(thinking, latest?.answer ? latest.key : null);
  const step = run?.step ? plainLine(run.step) : null;
  const cards = assistantCards(detail);
  const busy = thinking || sending || latest?.status === 'waiting';
  const error = askError ?? newTopic.error ?? assistant.error ?? history.error;
  const steps =
    latest?.status === 'answered' &&
    latest.answer &&
    speechStatus?.settings.screenAware &&
    suggestedGuide(latest.question, latest.answer);
  const screen = screenOnly && !text.trim() && !voiceDraft.dictation.active ? currentSeed : null;
  if (screen)
    return (
      <div className="isl-panel">
        <ScreenCard
          key={screen.id}
          question={screen.question}
          close={() => (closeScreen ?? focusAsk)?.()}
          draft={(value) => {
            setReviewing(true);
            focusAsk?.();
            heard.current = value;
            setText(value);
          }}
        />
      </div>
    );
  return (
    <div className="isl-panel">
      {!answerOnly && (
        <div className="isl-ask-head">
          {(identity.name ?? identity.face) && (
            <span className="isl-ask-who">
              {identity.face && <TeammateFace face={identity.face} size={20} />}
              <b>{speaker}</b>
            </span>
          )}
          <span className="isl-sp" />
          <button
            type="button"
            className="isl-btn"
            disabled={busy || newTopic.isPending}
            title={busy ? `Wait for ${speaker} to finish answering first` : undefined}
            onClick={() => newTopic.mutate()}
          >
            New topic
          </button>
          <button
            type="button"
            className="isl-btn"
            disabled={!assistant.id}
            onClick={() => assistant.id && links.onOpenChat(assistant.id)}
          >
            Open in Spark <ExternalLinkIcon />
          </button>
        </div>
      )}
      <AskLog
        answerOnly={answerOnly}
        compact={!!compact}
        rows={visibleRows}
        pages={pages?.length ?? 0}
        older={{
          more: !answerOnly && history.hasNextPage,
          loading: history.isFetchingNextPage,
          load: () => void history.fetchNextPage(),
        }}
        voice={voice}
        step={step}
        cheer={cheer}
        links={links}
        cards={{ conversationId: assistant.id, byRun: cards }}
      />
      {steps && startGuide && !busy && !text && (
        <button className="isl-btn primary" type="button" onClick={() => startGuide(steps)}>
          Guide me · {steps.length} {steps.length === 1 ? 'step' : 'steps'}
        </button>
      )}
      {!answerOnly && (
        <>
          <div className="isl-ask-chips" role="group" aria-label="Suggested questions">
            {ASKED_CHIPS.map((chip) => (
              <button
                key={chip}
                type="button"
                className="isl-chip"
                onClick={() => {
                  setRequest(null);
                  send(chip);
                }}
              >
                {chip}
              </button>
            ))}
          </div>
          <div className="isl-qc">
            <SecretWarning
              guard={secrets}
              input={inputRef}
              onText={setText}
              onSendAnyway={submit}
            />
            <label className="sr-only" htmlFor="isl-ask-text">
              {identity.name ? `Ask ${identity.name}` : speaker}
            </label>
            <textarea
              id="isl-ask-text"
              ref={inputRef}
              rows={1}
              placeholder="Ask about your chats, tickets, spend, calendar…"
              value={voiceDraft.value}
              onChange={(event) => {
                if (!event.target.value.trim()) setReviewing(false);
                voiceDraft.change(event.target.value);
                heard.current = null;
              }}
              onKeyDown={onKeyDown}
            />
            <div className="isl-qc-bar">
              <span className="isl-qc-hint" role="status">
                {reviewing
                  ? 'Review before sharing. Sending saves this text in Ask Spark.'
                  : blockedWake
                    ? 'Kept your draft. Ask again when it’s clear.'
                    : seed && !seed.answer && text.trim() === seed.question
                      ? 'Enter to ask, or press the Voice shortcut and say “send”'
                      : 'Answers use the Spark assistant model'}
              </span>
              <span className="isl-sp" />
              <MicButton className="isl-chip" dictation={voiceDraft.dictation} />
              <button
                type="button"
                className="isl-send"
                aria-label="Ask"
                disabled={voiceDraft.dictation.active || !text.trim()}
                onClick={submit}
              >
                <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
                  <path
                    d="M8 13V3M3.5 7.5 8 3l4.5 4.5"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.8"
                  />
                </svg>
              </button>
            </div>
          </div>
        </>
      )}
      {error && (
        <p className="isl-err" role="alert">
          {error.message}
        </p>
      )}
    </div>
  );
}

const consumed = new WeakSet<object>();
