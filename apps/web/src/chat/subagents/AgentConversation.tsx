import { useId, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { workerPresentation } from '../../crew/worker-identity.ts';
import { createBackgroundTasksApi } from '../../api/background-tasks.ts';
import { usePlaceApi } from '../../places/PlaceScope.tsx';
import { SecretWarning } from '../../ui/SecretWarning.tsx';
import { useSecretGuard } from '../../ui/use-secret-guard.ts';
import { ArrowUpIcon, ChevronIcon } from '../../ui/icons.tsx';
import { Markdown } from '../markdown/Markdown.tsx';
import { usePaneFocused } from '../split/chat-pane.ts';
import { StopAgent } from './StopAgent.tsx';
import { SubagentDetail } from './SubagentDetail.tsx';
import { agentMeta } from './agent-cards.ts';
import type { ChatAgents } from './use-chat-agents.ts';
import './agent-conversation.css';

interface Props {
  agents: ChatAgents;
  send?: (runId: string, childId: string, text: string) => Promise<'direct' | 'relay'>;
}

interface Session {
  draft: string;
  pending: boolean;
  requests: { text: string; route: 'relay' | 'direct' }[];
  error: string | null;
}

const empty: Session = { draft: '', pending: false, requests: [], error: null };

export function AgentConversation({ agents, send: sendGiven }: Props) {
  const backgroundTasksApi = usePlaceApi(createBackgroundTasksApi);
  const send = sendGiven ?? backgroundTasksApi.message;
  const { selection, board, close } = agents;
  const entry = useSyncExternalStore(
    board.subscribe,
    () => selection && board.entry(selection.runId),
  );
  const row = entry?.rows.find((agent) => agent.id === selection?.workerId);
  const key = JSON.stringify([selection?.runId, selection?.workerId]);
  const [sessions, setSessions] = useState<Record<string, Session>>({});
  const session = sessions[key] ?? empty;
  const update = (patch: Partial<Session>) =>
    setSessions((current) => ({
      ...current,
      [key]: { ...(current[key] ?? empty), ...patch },
    }));
  const input = useRef<HTMLTextAreaElement>(null);
  const secrets = useSecretGuard(session.draft);
  const back = useRef<HTMLButtonElement>(null);
  const scroll = useRef<HTMLDivElement>(null);
  const positions = useRef(new Map<string, number>());
  const following = useRef(true);
  const focused = usePaneFocused();
  const detailId = useId();

  useLayoutEffect(() => {
    if (!selection) return;
    const position = positions.current.get(key);
    following.current = position === undefined;
    if (scroll.current && position !== undefined) scroll.current.scrollTop = position;
    const lead = back.current?.closest('.main');
    back.current?.focus({ preventScroll: true });
    return () => {
      const trigger = selection.trigger;
      queueMicrotask(() => {
        if (!lead?.isConnected || lead.querySelector('.agent-conversation')) return;
        const target =
          trigger instanceof HTMLElement && trigger.isConnected && trigger !== document.body
            ? trigger
            : lead.querySelector<HTMLElement>('.composer textarea');
        target?.focus({ preventScroll: true });
      });
    };
  }, [selection, key]);

  useLayoutEffect(() => {
    const el = scroll.current;
    if (el && following.current) el.scrollTop = el.scrollHeight;
  }, [selection, row, session.requests]);

  if (!selection) return null;
  const live = Boolean(entry?.live);
  const working = live && row?.state === 'working';
  const status = row && workerPresentation(row.state, live);
  const others = live
    ? entry?.rows.filter((agent) => agent !== row && agent.state === 'working').length
    : 0;
  const submit = async () => {
    const request = session.draft.trim();
    if (!working || !request || session.pending || secrets.blocks(session.draft)) return;
    update({ pending: true, error: null });
    try {
      const route = await send(selection.runId, selection.workerId, request);
      update({
        pending: false,
        draft: '',
        requests: [...session.requests, { text: request, route }],
      });
    } catch (error) {
      update({
        pending: false,
        error:
          error instanceof Error ? error.message : 'Delivery unconfirmed. Check the agent report.',
      });
    }
  };
  return (
    <section
      className="agent-conversation"
      aria-label="Agent chat"
      key={key}
      onKeyDown={(event) => {
        if (
          focused &&
          event.key === 'Escape' &&
          !event.nativeEvent.isComposing &&
          !event.defaultPrevented
        ) {
          event.preventDefault();
          event.stopPropagation();
          close();
        }
      }}
    >
      <header className="head">
        <button
          ref={back}
          type="button"
          className="btn ghost sm"
          aria-label="Back to lead"
          onClick={close}
        >
          <ChevronIcon /> Lead chat
        </button>
        <span aria-hidden="true">/</span>
        <strong title={row?.name}>{row?.name ?? 'Agent'}</strong>
        {working && row.canStop && <StopAgent runId={selection.runId} row={row} />}
      </header>
      <div
        className="agent-history"
        ref={scroll}
        onScroll={(event) => {
          const el = event.currentTarget;
          following.current = el.scrollHeight - el.scrollTop - el.clientHeight < 48;
          if (following.current) positions.current.delete(key);
          else positions.current.set(key, el.scrollTop);
        }}
      >
        <div className="agent-column">
          {row && status ? (
            <>
              {row.task && (
                <div className="agent-request">
                  <b>Lead</b>
                  <Markdown text={row.task} />
                </div>
              )}
              {session.requests.map(({ text, route }, index) => (
                <div className="agent-request" key={index}>
                  <b>You · {route === 'direct' ? 'Received by agent' : 'Sent for relay'}</b>
                  <p>{text}</p>
                </div>
              ))}
              <div className="agent-byline">
                <b>{row.name}</b>
                <span>{agentMeta(row)}</span>
              </div>
              <SubagentDetail id={detailId} row={row} task={null} live={live} />
            </>
          ) : (
            <p role="status">This agent’s activity is unavailable.</p>
          )}
        </div>
      </div>
      <div className="agent-column agent-bottom">
        {status && (
          <div className="agent-byline" role="status">
            <span aria-hidden="true">{working ? '●' : row?.state === 'done' ? '✓' : '–'}</span>
            <b>{status.label}</b>
            {others ? (
              <span>
                {others}
                {others === 1 ? ' other agent working' : ' other agents working'}
              </span>
            ) : null}
          </div>
        )}
        {session.error && <p role="alert">{session.error}</p>}
        {(working || session.draft) && (
          <form
            onSubmit={(event) => {
              event.preventDefault();
              void submit();
            }}
          >
            <SecretWarning
              guard={secrets}
              input={input}
              onText={(draft) => update({ draft })}
              onSendAnyway={() => void submit()}
            />
            <textarea
              ref={input}
              rows={2}
              value={session.draft}
              readOnly={!working || session.pending}
              aria-label={'Message ' + (row?.name ?? 'this agent')}
              placeholder={'Message ' + (row?.name ?? 'agent') + '…'}
              onChange={(event) => update({ draft: event.target.value })}
              onKeyDown={(event) => {
                if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
                  event.preventDefault();
                  if (!event.repeat) void submit();
                }
              }}
            />
            <div className="agent-byline">
              <span>
                {session.pending ? 'Sending…' : working ? '' : 'Agent inactive · Draft kept'}
              </span>
              <button
                type="submit"
                className="btn primary sm"
                aria-label="Send"
                disabled={!working || session.pending || !session.draft.trim()}
              >
                <ArrowUpIcon />
              </button>
            </div>
          </form>
        )}
      </div>
    </section>
  );
}
