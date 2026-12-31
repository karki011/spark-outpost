import { usePaneRemote } from '../phone/use-pane-remote.ts';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import {
  providerName,
  handoffStateSchema,
  type HandoffAction,
  type Run,
} from '@spark-outpost/contracts';
import { queryKeys } from '../api/client.ts';
import { usePlaceConnection } from '../places/PlaceScope.tsx';
import { invalidateChatDetail } from '../api/chat-detail.ts';
import './usage-handoff.css';

export function UsageHandoff({ run, chat }: { run: Run; chat: string }) {
  const client = useQueryClient();
  const { remote } = usePaneRemote();
  const { request } = usePlaceConnection();
  const path = '/runs/' + run.id + '/usage-handoff';
  const active = run.status === 'running';
  const info = useQuery({
    queryKey: ['usage-handoff', run.id, run.status],
    queryFn: () => request(handoffStateSchema.nullable(), path),
    enabled: !remote && (run.provider === 'claude' || run.provider === 'codex'),
    retry: false,
    refetchInterval: (q) => (active || q.state.data?.waiting ? 30000 : false),
  });
  const act = useMutation({
    mutationFn: (action: HandoffAction) =>
      request(z.object({ ok: z.boolean() }), path, {
        method: 'POST',
        body: JSON.stringify({ action }),
      }),
    onSettled: () =>
      Promise.all([
        info.refetch(),
        invalidateChatDetail(client, chat),
        client.invalidateQueries({ queryKey: queryKeys.conversations, exact: true }),
      ]),
  });
  const data = info.data;
  if (remote || !data) return null;
  const button = (action: HandoffAction, label: string, primary = false) => (
    <button
      type="button"
      disabled={act.isPending}
      className={'btn sm ' + (primary ? 'primary' : 'line')}
      onClick={() => act.mutate(action)}
    >
      {label}
    </button>
  );
  const backup = data.backup ? providerName(data.backup) : null;
  const reset = data.reset
    ? new Date(data.reset).toLocaleString(undefined, {
        weekday: 'short',
        hour: 'numeric',
        minute: '2-digit',
      })
    : null;
  const failed = data.reason === 'exhausted' && run.status === 'failed';
  const notice =
    data.automatic &&
    button('disable', 'Turn off automatic handoff from ' + providerName(data.automatic));
  if (!failed && notice && (!active || !data.reason))
    return (
      <div className="handoff-pref">
        {notice}
        {act.error && <span role="alert">{act.error.message}</span>}
      </div>
    );
  if (!failed && !active && !notice) return null;
  if (!failed && !data.reason && !notice) return null;
  return (
    <section className="usage-handoff" aria-label="Usage handoff">
      {failed ? (
        <>
          <strong>
            {data.waiting
              ? 'Waiting for ' + providerName(run.provider)
              : 'Progress saved · ' +
                data.steps +
                (data.steps === 1 ? ' step recorded' : ' steps recorded')}
          </strong>
          {data.waiting ? (
            <>
              <span>Check availability at {reset} before resuming.</span>
              {button('cancel', 'Cancel resume')}
            </>
          ) : (
            <>
              {backup ? (
                <>
                  <span>
                    Continue in this chat with {backup}. It can read the chat context and workspace.
                    Previous one-time approvals expire.
                  </span>
                  {button('switch', 'Continue with ' + backup, true)}
                  {!data.automatic && (
                    <details>
                      <summary>Handoff options</summary>
                      <p>
                        Automatically switch from {providerName(run.provider)} to {backup} on future
                        usage limits in this chat.
                      </p>
                      {button('automatic', 'Switch and remember')}
                    </details>
                  )}
                </>
              ) : (
                <span>No other supported provider is available.</span>
              )}
              {reset && button('wait', 'Resume at ' + reset)}
            </>
          )}
        </>
      ) : active && data.reason ? (
        <>
          <strong>Handoff ready</strong>
          <span>Progress saved locally. {providerName(run.provider)} is still working.</span>
        </>
      ) : null}
      {notice}
      {act.error && <span role="alert">{act.error.message}</span>}
    </section>
  );
}
