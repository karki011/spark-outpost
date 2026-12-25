import { ScreenCard } from './ScreenCard.tsx';
import { desktopSpeech, useSpeechEvents } from '../voice/speech-bridge.ts';
import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { assistantSpeaker } from '@spark-outpost/contracts';
import { api, queryKeys } from '../api/client.ts';
import { assistantApi, assistantKeys } from '../api/assistant.ts';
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

export function AskSpark({ voice, focusDelay, session, links }: AskSparkProps) {
  const queryClient = useQueryClient();
  const assistant = useAssistant();
  const { history, pages, asks, send, sending, error: askError } = useAsk();
  const now = useMinuteClock();
  const [text, setText] = useState('');
  const [screen, setScreen] = useState<{ id: number; question: string } | null>(null);
  const [reviewing, setReviewing] = useState(false);
  const [blockedWake, setBlockedWake] = useState(false);
  const heard = useRef<string | null>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const secrets = useSecretGuard(text);
  const detail = assistant.detail;
  const voiceDraft = useDictationDraft(
    text,
    (value) => {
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
    const timer = setTimeout(() => inputRef.current?.focus({ preventScroll: true }), focusDelay);
    return () => clearTimeout(timer);
  }, [focusDelay]);

  useEffect(() => {
    const conversation = detail?.conversation;
    if (conversation?.unread && !thinking)
      void api.markConversationSeen(conversation.id).catch(() => null);
  }, [detail, thinking]);

  const newTopic = useMutation({
    mutationFn: assistantApi.newTopic,
    onSuccess: (view) => {
      heard.current = null;
      setSpokenId(null);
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

  const [spokenId, setSpokenId] = useState<string | null>(null);
  const readId = useRef<string | null>(null);
  const submit = () => {
    const question = text.trim();
    if (voiceDraft.dictation.active || !question || secrets.blocks(text)) return;
    setBlockedWake(false);
    setText('');
    const spoken = reviewing || heard.current === question;
    setReviewing(false);
    heard.current = null;
    const id = send(question, spoken);
    setSpokenId(spoken ? id : null);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return;
    event.preventDefault();
    submit();
  };

  const { speak, focusAsk } = useSpeechSeeds();
  const automatic = useRef<string | null>(null);
  const playback = useRef<string | null>(null);
  useSpeechEvents((event) => {
    if (event.kind === 'spoken' && event.id === playback.current) {
      playback.current = null;
      if (!event.interrupted) void desktopSpeech()?.follow?.();
    }
  });
  const seed = useSeed(
    'ask',
    (next) => {
      if (consumed.has(next)) return;
      setBlockedWake(false);
      setScreen(null);
      if (reviewing && text.trim()) {
        setBlockedWake(true);
        return;
      }
      if (next.screen) {
        consumed.add(next);
        if (text.trim() || voiceDraft.dictation.active) setBlockedWake(true);
        else setScreen(next);
        return;
      }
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
        automatic.current = send(question, true);
        setSpokenId(automatic.current);
        return;
      }
      setSpokenId(null);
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
  useEffect(() => {
    if (!latest?.answer || latest.live || latest.key !== spokenId || readId.current === spokenId)
      return;
    readId.current = spokenId;
    const line = plainLine(latest.answer);
    const speech = desktopSpeech();
    if (!speech || automatic.current !== spokenId) return speak(line);
    automatic.current = null;
    void speech.speak(line).then((id) => {
      if (id) playback.current = id;
      else void speech.follow?.();
    });
  }, [latest, speak, spokenId]);
  const cheer = useCheer(thinking, latest?.answer ? latest.key : null);
  const step = run?.step ? plainLine(run.step) : null;
  const cards = assistantCards(detail);
  const busy = thinking || sending || latest?.status === 'waiting';
  const error = askError ?? newTopic.error ?? assistant.error ?? history.error;
  if (screen)
    return (
      <div className="isl-panel">
        <ScreenCard
          key={screen.id}
          question={screen.question}
          close={() => {
            setScreen(null);
            focusAsk?.();
          }}
          draft={(value) => {
            setReviewing(true);
            focusAsk?.();
            heard.current = value;
            setText(value);
            setScreen(null);
          }}
        />
      </div>
    );
  return (
    <div className="isl-panel">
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
      <AskLog
        rows={rows}
        pages={pages?.length ?? 0}
        older={{
          more: history.hasNextPage,
          loading: history.isFetchingNextPage,
          load: () => void history.fetchNextPage(),
        }}
        voice={voice}
        step={step}
        cheer={cheer}
        links={links}
        cards={{ conversationId: assistant.id, byRun: cards }}
      />
      <div className="isl-ask-chips" role="group" aria-label="Suggested questions">
        {ASKED_CHIPS.map((chip) => (
          <button key={chip} type="button" className="isl-chip" onClick={() => send(chip)}>
            {chip}
          </button>
        ))}
      </div>
      <div className="isl-qc">
        <SecretWarning guard={secrets} input={inputRef} onText={setText} onSendAnyway={submit} />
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
            setBlockedWake(false);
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
      {error && (
        <p className="isl-err" role="alert">
          {error.message}
        </p>
      )}
    </div>
  );
}

const consumed = new WeakSet<object>();
