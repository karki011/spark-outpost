import { Router } from 'express';
import {
  type AgentCommandsResponse,
  conversationOrderRequestSchema,
  updateConversationRequestSchema,
} from '@spark-outpost/contracts';
import type { Db } from '../persistence/db.ts';
import {
  deleteConversation,
  markConversationSeen,
  orderPinned,
  updateConversation,
} from '../persistence/conversation-actions.ts';
import {
  SESSION_CLOSE_REASONS,
  closeConversationSessions,
  conversationWorkdirs,
} from '../persistence/provider-sessions.ts';
import { removeWorkdirs } from '../workflow/session-sweep.ts';
import { removeChatFolder } from '../chat-files/folders.ts';
import { finishArchive } from '../workflow/archive-chat.ts';
import { resumesNextTurn } from '../workflow/conversation-session.ts';
import { releaseConversation } from '../projects/chat-worktree-cleanup.ts';
import { allowedCommands } from '../agents/acp/slash-commands.ts';
import { resolveChatSettings } from '../persistence/chat-settings.ts';
import { latestChatCommands } from '../persistence/session-commands.ts';
import type { TerminalSessions } from '../terminal/sessions.ts';
import type { NativeRuntime } from '../terminal/native-runtime.ts';
import { DEFAULT_SETTLE_MS, stopConversationWork } from '../workflow/stop-conversation.ts';
import { paramId, parseBody } from './validation.ts';
import { earliestMacOnlyCard } from '../remote/card-place.ts';
import { remoteDeviceOf } from '../remote/principal.ts';

export interface ConversationActionDeps {
  db: Db;
  workspaceId: string;
  terminals: Pick<TerminalSessions, 'endChat'>;
  deleteSettleMs?: number;
  nativeTerminals?: NativeRuntime;
  chatFolders?: string;
  researchCopies?: string;
  sweepShares?: () => Promise<void>;
}

export function conversationActionRoutes({
  db,
  workspaceId,
  terminals,
  nativeTerminals,
  deleteSettleMs = DEFAULT_SETTLE_MS,
  chatFolders,
  researchCopies,
  sweepShares,
}: ConversationActionDeps): Router {
  const router = Router();

  router.put('/conversations/pinned-order', async (req, res) => {
    const { conversationIds } = parseBody(conversationOrderRequestSchema, req);
    await orderPinned(db, workspaceId, conversationIds);
    res.status(204).end();
  });

  router.patch('/conversations/:id', async (req, res) => {
    const update = parseBody(updateConversationRequestSchema, req);
    const id = paramId(req);
    const summary = await updateConversation(db, workspaceId, id, update);
    if (update.archived === true) await finishArchive(db, workspaceId, id, nativeTerminals);
    res.json(summary);
  });

  router.post('/conversations/:id/fresh-session', async (req, res) => {
    const id = paramId(req);
    const closed = await closeConversationSessions(
      db,
      workspaceId,
      id,
      SESSION_CLOSE_REASONS.fresh,
    );
    res.json({ closed });
  });

  router.get('/conversations/:id/agent-commands', async (req, res) => {
    const id = paramId(req);
    const { provider } = await resolveChatSettings(db, id);
    const latest = provider ? await latestChatCommands(db, workspaceId, id, provider) : null;
    const commands = latest && resumesNextTurn(latest.closeReason) ? latest.commands : [];
    const response: AgentCommandsResponse = { provider, commands: allowedCommands(commands) };
    res.json(response);
  });

  router.post('/conversations/:id/seen', async (req, res) => {
    const id = paramId(req);
    const device = remoteDeviceOf(res);
    const before = device ? await earliestMacOnlyCard(db, workspaceId, device.id, id) : null;
    await markConversationSeen(db, workspaceId, id, before);
    res.status(204).end();
  });

  router.delete('/conversations/:id', async (req, res) => {
    const id = paramId(req);
    await nativeTerminals?.stop(id);
    await stopConversationWork(db, id, deleteSettleMs);
    const workdirs = await conversationWorkdirs(db, id);
    await terminals.endChat(id);
    await releaseConversation(db, id, 'deleted');
    await deleteConversation(db, workspaceId, id);
    void sweepShares?.();
    await removeWorkdirs(workdirs);
    if (chatFolders) await removeChatFolder(chatFolders, id);
    if (researchCopies) await removeChatFolder(researchCopies, id);
    res.status(204).end();
  });

  return router;
}
