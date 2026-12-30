import { useId, useState } from 'react';
import { useQueryClient, type QueryClient } from '@tanstack/react-query';
import { conversationSummarySchema, type GithubInboxItem } from '@spark-outpost/contracts';
import type { PullRow } from './pull-rows.ts';
import { apiOf, newDraftId, queryKeys } from '../api/client.ts';
import { queueDraft } from '../chat/composer/pending-draft.ts';
import { createAdoptApi } from '../chat/project/adopt-api.ts';
import { usePaneRemote } from '../phone/use-pane-remote.ts';
import { apiFor, connectionOf } from '../places/place-queries.ts';
import { Glyph } from '../tickets/ticket-icons.tsx';
import { githubKeys } from './github-api.ts';
import { chatOpening } from './review/review-share.ts';

const TITLE_LIMIT = 100;
const LEFT_BEHIND = 'The new chat could not be removed.';

class StartChatError extends Error {
  constructor(
    message: string,
    readonly leftChatId: string | null,
    cause: unknown,
  ) {
    super(message, { cause });
  }
}

interface Problem {
  text: string;
  leftChatId: string | null;
}

function chatTitle(item: GithubInboxItem): string {
  return `PR #${item.number}: ${item.title}`.slice(0, TITLE_LIMIT);
}

async function startOnBranch(
  client: QueryClient,
  item: GithubInboxItem,
  projectId: string,
): Promise<string> {
  const connection = connectionOf(client);
  const id = crypto.randomUUID();
  await connection.request(conversationSummarySchema, '/conversations', {
    method: 'POST',
    body: JSON.stringify({
      id,
      sessionType: 'chat',
      projectIds: [projectId],
      title: chatTitle(item),
    }),
  });
  try {
    await apiFor(connection, createAdoptApi).adopt(id, {
      projectId,
      number: item.number,
      url: item.url,
    });
  } catch (error) {
    const removed = await apiOf(client)
      .deleteConversation(id)
      .then(
        () => true,
        () => false,
      );
    const reason = error instanceof Error ? error.message : 'The chat could not start.';
    throw removed
      ? new StartChatError(reason, null, error)
      : new StartChatError(`${reason} ${LEFT_BEHIND}`, id, error);
  }
  return id;
}

function startWithoutProject(row: PullRow): string {
  const id = newDraftId();
  queueDraft(id, chatOpening(row));
  return id;
}

interface StartChatProps {
  row: PullRow;
  onOpenChat: (conversationId: string) => void;
}

export function StartChat({ row, onOpenChat }: StartChatProps) {
  const item = row.item;
  const queryClient = useQueryClient();
  const { remote } = usePaneRemote();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<Problem | null>(null);
  const noteId = useId();
  if (remote || item?.conversationId) return null;
  const projectId = item && !item.folder?.missing ? item.projectId : null;

  const start = async () => {
    if (!item || !projectId) {
      onOpenChat(startWithoutProject(row));
      return;
    }
    setBusy(true);
    setProblem(null);
    try {
      const id = await startOnBranch(queryClient, item, projectId);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.conversations }),
        queryClient.invalidateQueries({ queryKey: githubKeys.inbox }),
      ]);
      onOpenChat(id);
    } catch (error) {
      setProblem({
        text: error instanceof Error ? error.message : 'The chat could not start.',
        leftChatId: error instanceof StartChatError ? error.leftChatId : null,
      });
      if (error instanceof StartChatError && error.leftChatId) {
        void queryClient.invalidateQueries({ queryKey: queryKeys.conversations });
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <button
        type="button"
        className="btn line xs"
        disabled={busy}
        aria-describedby={projectId ? undefined : noteId}
        onClick={() => void start()}
      >
        <Glyph name="chat" size={13} />
        {busy ? 'Starting chat…' : 'Start chat'}
      </button>
      {!projectId && (
        <p id={noteId} className="rv-note">
          {item?.projectId
            ? "The linked folder is missing, so the chat won't have the pull request's branch. Locate the folder first to work on the branch."
            : "This repository isn't a linked camp, so the chat won't have the pull request's branch."}
        </p>
      )}
      {problem && (
        <p className="rv-error" role="alert">
          {problem.text}{' '}
          {problem.leftChatId && (
            <button
              type="button"
              className="btn line xs"
              onClick={() => onOpenChat(problem.leftChatId!)}
            >
              Open that chat
            </button>
          )}
        </p>
      )}
    </>
  );
}
