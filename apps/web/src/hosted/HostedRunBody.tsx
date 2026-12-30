import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  HOSTED_TASK_MAX_LENGTH,
  SPARK_RUN_STATUS_WORDS,
  type HostedPublishChoice,
  type HostedRunView,
} from '@spark-outpost/contracts';
import { usePlaceApi } from '../places/PlaceScope.tsx';
import { sparkRunKeys } from '../spark-run/spark-run-api.ts';
import { QueryWait } from '../ui/loading/QueryWait.tsx';
import { Skeleton } from '../ui/loading/Skeleton.tsx';
import { createHostedRunApi, hostedRunKeys } from './hosted-run-api.ts';
import { PublishChoiceField } from './PublishResult.tsx';
import { RunCards, RunConversation } from './RunConversation.tsx';
import { useWindowFocused } from './use-window-focused.ts';
import './hosted-run.css';

const WORKING_POLL_MS = 3_000;
const IDLE_POLL_MS = 15_000;

type HostedRunApi = ReturnType<typeof createHostedRunApi>;

type Change =
  | { kind: 'send'; text: string; messageId: string }
  | { kind: 'stop' }
  | { kind: 'answer'; cardId: string; answer: 'allow' | 'deny' }
  | { kind: 'publish'; publish: HostedPublishChoice };

function apply(hostedRunApi: HostedRunApi, id: string, change: Change): Promise<HostedRunView> {
  if (change.kind === 'send') return hostedRunApi.send(id, change.messageId, change.text);
  if (change.kind === 'stop') return hostedRunApi.stop(id);
  if (change.kind === 'publish') return hostedRunApi.publish(id, change.publish);
  return hostedRunApi.answer(id, change.cardId, { answer: change.answer });
}

function failedWhat(change: Change): string {
  if (change.kind === 'send') return 'send your message';
  if (change.kind === 'stop') return 'stop the run';
  if (change.kind === 'publish') return 'change what happens when it finishes';
  return 'answer the card';
}

interface ComposerProps {
  busy: boolean;
  onSend: (text: string, sent: () => void) => void;
}

function Composer({ busy, onSend }: ComposerProps) {
  const [text, setText] = useState('');
  const box = useRef<HTMLTextAreaElement>(null);
  const submit = (event?: FormEvent) => {
    event?.preventDefault();
    if (busy || text.trim() === '') return;
    box.current?.focus();
    const sentText = text;
    onSend(sentText, () => setText((draft) => (draft === sentText ? '' : draft)));
  };
  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) submit();
  };
  return (
    <form className="hr-composer" onSubmit={submit}>
      <label className="field">
        <span>Follow-up</span>
        <textarea
          ref={box}
          className="inp"
          rows={3}
          maxLength={HOSTED_TASK_MAX_LENGTH}
          placeholder="Tell the agent more"
          value={text}
          onChange={(event) => setText(event.target.value)}
          onKeyDown={onKeyDown}
        />
      </label>
      <div className="hr-buttons">
        <button type="submit" className="btn primary sm" disabled={busy || text.trim() === ''}>
          Send
        </button>
      </div>
    </form>
  );
}

export function useHostedCanAct(conversationId: string): boolean {
  const hostedRunApi = usePlaceApi(createHostedRunApi);
  const view = useQuery({
    queryKey: hostedRunKeys.view(conversationId),
    queryFn: () => hostedRunApi.view(conversationId),
    select: (data) => data.canAct,
  });
  return view.data ?? false;
}

export function HostedRunBody({ conversationId }: { conversationId: string }) {
  const client = useQueryClient();
  const hostedRunApi = usePlaceApi(createHostedRunApi);
  const focused = useWindowFocused();
  const key = hostedRunKeys.view(conversationId);
  const view = useQuery({
    queryKey: key,
    queryFn: () => hostedRunApi.view(conversationId),
    refetchInterval: (query) =>
      focused ? (query.state.data?.working ? WORKING_POLL_MS : IDLE_POLL_MS) : false,
    refetchIntervalInBackground: false,
  });
  const section = useRef<HTMLElement>(null);
  const keepFocus = () => {
    const active = document.activeElement;
    if (active && active !== document.body && active.isConnected) return;
    section.current?.closest('aside')?.querySelector<HTMLElement>('h3')?.focus();
  };
  const change = useMutation({
    mutationFn: (next: Change) => apply(hostedRunApi, conversationId, next),
    onSuccess: (next) => {
      client.setQueryData(key, next);
      void client.invalidateQueries({ queryKey: sparkRunKeys.all });
      requestAnimationFrame(keepFocus);
    },
    onError: () => void view.refetch(),
  });
  const data = view.data;
  const status = data?.status;
  useEffect(() => {
    if (status) void client.invalidateQueries({ queryKey: sparkRunKeys.all });
  }, [status, client]);
  if (!data) {
    return (
      <QueryWait query={view} what="this run">
        <Skeleton label="Loading the run" shape="lines" rows={4} />
      </QueryWait>
    );
  }
  const busy = change.isPending;
  return (
    <section ref={section} className="hr-body" aria-label="Run conversation">
      <p className="sr-only" role="status">
        Status: {SPARK_RUN_STATUS_WORDS[data.status]}
      </p>
      {data.canAct && data.working && (
        <div className="hr-buttons">
          <button
            type="button"
            className="btn line sm"
            disabled={busy}
            onClick={() => change.mutate({ kind: 'stop' })}
          >
            Stop
          </button>
        </div>
      )}
      {data.publish && data.canAct && (
        <PublishChoiceField
          value={data.publish}
          disabled={busy}
          onChange={(publish) => change.mutate({ kind: 'publish', publish })}
        />
      )}
      <RunConversation entries={data.entries} starter={data.owner} />
      <RunCards
        cards={data.cards}
        canAct={data.canAct}
        busy={busy}
        onAnswer={(cardId, answer) => change.mutate({ kind: 'answer', cardId, answer })}
      />
      {change.isError && (
        <p className="hr-error" role="alert">
          Could not {failedWhat(change.variables)}: {change.error.message}
        </p>
      )}
      {data.canAct ? (
        <Composer
          busy={busy}
          onSend={(text, sent) =>
            change.mutate(
              { kind: 'send', text, messageId: crypto.randomUUID() },
              { onSuccess: sent },
            )
          }
        />
      ) : (
        <p className="sr-quiet">
          You can read this run. Only {data.owner ?? 'the person who started it'} or an admin can
          change it.
        </p>
      )}
    </section>
  );
}
