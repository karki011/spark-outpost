import { useId } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ChatSuggestion, ChatSuggestionsState } from '@spark-outpost/contracts';
import { aboutMeKey, createAboutMeApi } from '../api/about-me.ts';
import { requestChat } from '../app/chat-request.ts';
import { providerName } from '../chat/provider-name.ts';
import { usePaneRemote } from '../phone/use-pane-remote.ts';
import { usePlaceApi } from '../places/PlaceScope.tsx';
import { createSuggestionsApi, suggestionsKey } from './analytics-api.ts';
import {
  costLine,
  evidence,
  KIND_LABELS,
  outcomeLine,
  readLine,
  nextCheckMs,
  skillChatDraft,
} from './suggestions-text.ts';

const KIND_PATHS: Record<ChatSuggestion['kind'], string> = {
  draft_skill: 'M4 2.5h6l2.5 2.5v8.5h-8.5zM6 7h4M6 9.5h4',
  about_me: 'M8 8a2.6 2.6 0 1 0 0-5.2A2.6 2.6 0 0 0 8 8zM3 13.5a5 5 0 0 1 10 0',
};

function KindChip({ kind }: { kind: ChatSuggestion['kind'] }) {
  return (
    <span className="an-chip">
      <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
        <path
          d={KIND_PATHS[kind]}
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
      {KIND_LABELS[kind]}
    </span>
  );
}

function useSuggestionChange<Input>(change: (input: Input) => Promise<ChatSuggestionsState>) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: change,
    onSuccess: (state) => queryClient.setQueryData(suggestionsKey, state),
  });
}

async function addToAboutMe(
  aboutMeApi: ReturnType<typeof createAboutMeApi>,
  suggestionsApi: ReturnType<typeof createSuggestionsApi>,
  suggestion: ChatSuggestion,
): Promise<ChatSuggestionsState> {
  const view = await aboutMeApi.view();
  const text = view.text.trim() ? `${view.text.trimEnd()}\n${suggestion.text}` : suggestion.text;
  await aboutMeApi.save({ text, base: view.text });
  return suggestionsApi.done(suggestion.id);
}

interface CardProps {
  suggestion: ChatSuggestion;
  onMac: boolean;
  onStartChat: (text: string) => void;
}

function SuggestionCard({ suggestion, onMac, onStartChat }: CardProps) {
  const id = useId();
  const queryClient = useQueryClient();
  const aboutMeApi = usePlaceApi(createAboutMeApi);
  const suggestionsApi = usePlaceApi(createSuggestionsApi);
  const dismiss = useSuggestionChange(suggestionsApi.dismiss);
  const done = useSuggestionChange(suggestionsApi.done);
  const remember = useSuggestionChange((chosen: ChatSuggestion) =>
    addToAboutMe(aboutMeApi, suggestionsApi, chosen),
  );
  const busy = dismiss.isPending || done.isPending || remember.isPending;
  const failure = remember.error ?? done.error ?? dismiss.error;
  const act = () => {
    if (suggestion.kind === 'about_me') {
      remember.mutate(suggestion, {
        onSuccess: () => queryClient.invalidateQueries({ queryKey: aboutMeKey }),
      });
      return;
    }
    onStartChat(skillChatDraft(suggestion));
    done.mutate(suggestion.id);
  };
  return (
    <li className="an-suggestion" aria-labelledby={id}>
      <div className="an-card-h">
        <h4 id={id}>{suggestion.title}</h4>
        <KindChip kind={suggestion.kind} />
      </div>
      <p className="an-insight-lead">{suggestion.why}</p>
      {suggestion.habits > 0 && <p className="an-sum">{evidence(suggestion)}</p>}
      {suggestion.kind === 'about_me' ? (
        <p className="an-suggestion-line">{suggestion.text}</p>
      ) : (
        <details className="an-how">
          <summary>What the skill would say</summary>
          <pre className="an-suggestion-text">{suggestion.text}</pre>
        </details>
      )}
      {suggestion.chats.length > 0 && (
        <div className="an-insight-chats">
          <span>From</span>
          {suggestion.chats.map((chat) => (
            <button
              key={chat.conversationId}
              type="button"
              className="btn xs line"
              onClick={() => requestChat(chat.conversationId)}
            >
              {chat.title || 'Untitled chat'}
            </button>
          ))}
        </div>
      )}
      {onMac ? (
        <div className="an-suggestion-actions">
          <button type="button" className="btn sm soft" disabled={busy} onClick={act}>
            {suggestion.kind === 'about_me' ? 'Add to About me' : 'Draft this skill in a chat'}
          </button>
          <button
            type="button"
            className="btn sm line"
            disabled={busy}
            onClick={() => dismiss.mutate(suggestion.id)}
          >
            Dismiss
          </button>
        </div>
      ) : (
        <p className="an-sum">Use or dismiss this on your Mac.</p>
      )}
      {failure && (
        <p className="an-error" role="alert">
          {failure.message}
        </p>
      )}
    </li>
  );
}

function OffState({ state, onMac }: { state: ChatSuggestionsState; onMac: boolean }) {
  const suggestionsApi = usePlaceApi(createSuggestionsApi);
  const turnOn = useSuggestionChange(suggestionsApi.setEnabled);
  return (
    <>
      <p className="an-insight-lead">
        Spark can read your quiet chats with a small model and suggest things to set up once: a
        skill for an instruction you keep repeating, or a line for About me.
      </p>
      <p className="an-sum">
        It is off. When on, short excerpts of your chats from the last 14 days go to your default AI
        provider about once a week, with passwords, keys and tokens removed. Nothing changes until
        you use a suggestion.
      </p>
      {!state.available && <p className="an-sum">Connect an AI provider first.</p>}
      {onMac ? (
        <div className="an-suggestion-actions">
          <button
            type="button"
            className="btn sm soft"
            disabled={!state.available || turnOn.isPending}
            onClick={() => turnOn.mutate(true)}
          >
            Turn on
          </button>
        </div>
      ) : (
        <p className="an-sum">Turn this on on your Mac.</p>
      )}
    </>
  );
}

function OnState({ state, onMac, onStartChat }: SectionBodyProps) {
  const suggestionsApi = usePlaceApi(createSuggestionsApi);
  const refresh = useSuggestionChange(suggestionsApi.refresh);
  const turnOff = useSuggestionChange(suggestionsApi.setEnabled);
  const outcomes = outcomeLine(state);
  const cost = costLine(state, state.lastRun ? providerName(state.lastRun.provider) : null);
  const waitingOnGap = state.refreshableAt !== null;
  return (
    <>
      <p className="an-insight-lead" role="status">
        {readLine(state)}
      </p>
      {outcomes && <p className="an-sum">{outcomes}</p>}
      {state.error && (
        <p className="an-error" role="alert">
          {state.error}
        </p>
      )}
      {state.suggestions.length > 0 ? (
        <ul className="an-suggestions">
          {state.suggestions.map((suggestion) => (
            <SuggestionCard
              key={suggestion.id}
              suggestion={suggestion}
              onMac={onMac}
              onStartChat={onStartChat}
            />
          ))}
        </ul>
      ) : (
        !state.running && <p className="an-sum">Nothing to suggest right now.</p>
      )}
      <div className="an-suggestion-foot">
        {cost && <span>{cost}</span>}
        {onMac && (
          <>
            <button
              type="button"
              className="btn xs line"
              disabled={state.running || waitingOnGap || refresh.isPending}
              onClick={() => refresh.mutate(undefined)}
            >
              Look again now
            </button>
            <button
              type="button"
              className="btn xs line"
              disabled={turnOff.isPending}
              onClick={() => turnOff.mutate(false)}
            >
              Turn off
            </button>
          </>
        )}
      </div>
    </>
  );
}

interface SectionBodyProps {
  state: ChatSuggestionsState;
  onMac: boolean;
  onStartChat: (text: string) => void;
}

export function SuggestionsSection({ onStartChat }: { onStartChat: (text: string) => void }) {
  const id = useId();
  const onMac = !usePaneRemote().remote;
  const suggestionsApi = usePlaceApi(createSuggestionsApi);
  const query = useQuery({
    queryKey: suggestionsKey,
    queryFn: suggestionsApi.state,
    refetchInterval: (latest) => nextCheckMs(latest.state.data),
  });
  if (!query.data) return null;
  const state = query.data;
  return (
    <section className="an-card an-wide an-insight" aria-labelledby={id}>
      <header className="an-card-h">
        <h3 id={id}>Suggestions from your chats</h3>
        <span className="an-chip an-insight-state">{state.enabled ? 'On' : 'Off'}</span>
      </header>
      {state.enabled ? (
        <OnState state={state} onMac={onMac} onStartChat={onStartChat} />
      ) : (
        <OffState state={state} onMac={onMac} />
      )}
    </section>
  );
}
