import {
  REOPEN_LABEL,
  SETTLE_LABEL,
  THREAD_STATUS_WORDS,
  settleHint,
  type ConversationSummary,
  type ThreadSettled,
} from '@spark-outpost/contracts';
import { MenuItem } from '../../conversations/MenuShell.tsx';
import { ThreadStatusWord } from '../../conversations/ThreadStatusWord.tsx';
import { useReopenThread, useSettleThread, useThreads } from '../../tasks/use-threads.ts';
import { HeadMenu } from './HeadMenu.tsx';

function settledByText({ by, reason }: ThreadSettled): string {
  if (by === 'user') return 'You settled this thread.';
  return ['Settled by its camp conversation’s agent', reason].filter(Boolean).join(' · ');
}

export function ThreadStatusMenu({ chat }: { chat: ConversationSummary }) {
  const rows = useThreads(chat.parent?.id);
  const settle = useSettleThread();
  const reopen = useReopenThread();
  if (!chat.thread) return null;

  const { status, settled } = chat.thread;
  const pullRequest = rows.data?.find((row) => row.id === chat.id)?.pullRequest ?? null;
  const pending = settle.isPending || reopen.isPending;
  const error = settle.error ?? reopen.error;
  const change = settled ? reopen : settle;
  return (
    <HeadMenu
      label={`Thread status: ${THREAD_STATUS_WORDS[status]}`}
      menuLabel="Thread status"
      face={<ThreadStatusWord status={status} />}
      onOpen={() => {
        settle.reset();
        reopen.reset();
      }}
    >
      {(close) => (
        <>
          {settled ? (
            <>
              <MenuItem
                label={REOPEN_LABEL}
                onSelect={() => !pending && change.mutate(chat.id, { onSuccess: close })}
              />
              <p className="ctx-note">{settledByText(settled)}</p>
            </>
          ) : (
            <MenuItem
              label={SETTLE_LABEL}
              detail={settleHint(status, pullRequest)}
              onSelect={() => !pending && change.mutate(chat.id, { onSuccess: close })}
            />
          )}
          {error && (
            <p className="ctx-note thread-head-error" role="alert">
              {error.message}
            </p>
          )}
        </>
      )}
    </HeadMenu>
  );
}
