import { queuedAttachmentFiles } from '../persistence/attachments.ts';
import { endSignInWaitsFor } from '../persistence/browser-handoffs.ts';
import { addToQueue } from '../persistence/chat-queue.ts';
import { chatAsksById, markChatAskDelivered } from '../persistence/chat-asks.ts';
import { withTransaction, type Db } from '../persistence/db.ts';
import {
  claimMemberMessages,
  deferToNextTurn,
  deliverMemberMessages,
  interruptForMessages,
  noteMessageDelay,
  removeMemberMessages,
  setMemberMessageStatus,
  settleRunMessages,
} from '../persistence/member-messages.ts';
import { handQueueToWaitingTurn } from '../persistence/queue-handoff.ts';
import { requestCancel } from '../persistence/runs.ts';
import { runBackgroundPark, runWaitingOn } from '../persistence/subagents.ts';
import { askPromptFacts } from '../threads/asks.ts';
import { steeredAskPrompt } from '../threads/message-prompt.ts';
import { reportedThreadLine } from '../threads/open-threads.ts';
import type { RequeuedMessage, RunInbox } from './run-inbox.ts';

async function requeueMessages(
  db: Db,
  conversationId: string,
  messages: readonly RequeuedMessage[],
): Promise<void> {
  await withTransaction(db, async (client) => {
    await client.query('SELECT id FROM conversations WHERE id = $1 FOR UPDATE', [conversationId]);
    const ids = messages.map(({ message }) => message.id);
    await endSignInWaitsFor(client, ids);
    await removeMemberMessages(client, ids);
    for (const { message, fromChat } of [...messages].reverse()) {
      const { id, body, attachmentIds, annotations, createdAt } = message;
      const origin = fromChat ? { origin: 'chat' as const } : {};
      await addToQueue(
        client,
        conversationId,
        { id, content: body, attachmentIds, annotations, createdAt, ...origin },
        'front',
      );
    }
  });
}

export function pgRunInbox(db: Db): RunInbox {
  return {
    claimMessages: (runId, topRunId, urgentOnly, lease) =>
      claimMemberMessages(db, runId, topRunId, urgentOnly, lease),
    deliverMessages: (ids, runId, anchor, delay, acceptedAt) =>
      deliverMemberMessages(db, ids, runId, anchor, delay, acceptedAt),
    noteMessageDelay: (ids, delay) => noteMessageDelay(db, ids, delay),
    deferToNextTurn: (topRunId) => deferToNextTurn(db, topRunId),
    setMessageStatus: (ids, status) => setMemberMessageStatus(db, ids, status),
    requeueMessages: (conversationId, messages) => requeueMessages(db, conversationId, messages),
    handQueueToTurn: (conversationId, topRunId, skip) =>
      handQueueToWaitingTurn(db, conversationId, topRunId, skip),
    backgroundPark: (topRunId) => runBackgroundPark(db, topRunId),
    childRunsWaiting: (topRunId) => runWaitingOn(db, topRunId),
    messageAttachments: (conversationId, ids) => queuedAttachmentFiles(db, conversationId, ids),
    chatAsksAmong: (ids) => chatAsksById(db, ids),
    chatAskPrompt: async (ask) =>
      steeredAskPrompt(await askPromptFacts(db, ask), ask.body, await reportedThreadLine(db, ask)),
    markAskSteered: async (askId, topRunId) => {
      await markChatAskDelivered(db, askId, 'steer', topRunId);
    },
    requestStop: async (runId) => {
      await requestCancel(db, runId);
    },
    interruptFor: async (ids, topRunId) => {
      const interrupting = await interruptForMessages(db, ids, topRunId);
      if (interrupting) await requestCancel(db, topRunId);
      return interrupting;
    },
    settleAtRunEnd: (runId, end) => settleRunMessages(db, runId, end),
  };
}
