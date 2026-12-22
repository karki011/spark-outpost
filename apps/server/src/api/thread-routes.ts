import { Router } from 'express';
import {
  allThreadsQuerySchema,
  type AllThreadsResponse,
  type SettleThreadResponse,
  type ThreadsResponse,
} from '@spark-outpost/contracts';
import { listAllThreads } from '../persistence/all-threads.ts';
import { ConversationNotFoundError } from '../persistence/conversations.ts';
import { getThread, ThreadError, threadRows } from '../persistence/threads.ts';
import type { NativeRuntime } from '../terminal/native-runtime-types.ts';
import { skipCheck } from '../threads/checks/skip.ts';
import { reopenByUser, settleByUser } from '../threads/settle.ts';
import { stackedOnWorkCommitted } from '../threads/stacked-parent-work.ts';
import { NOT_THIS_CHATS_THREAD, startHeldThread } from '../threads/start.ts';
import { startSuggestion } from '../threads/suggestion-start.ts';
import { resolveRunTarget } from './run-target.ts';
import { shipDepsOf, type ShipRouteDeps } from './ship-routes.ts';
import { paramId, parseQuery } from './validation.ts';

export interface ThreadRouteDeps extends ShipRouteDeps {
  fixedRunProvider?: string;
  nativeTerminals?: Pick<NativeRuntime, 'stopRun'>;
}

export const STARTED_BY_USER = 'the user chose Start anyway';
export const STACKED_WORK_NOT_COMMITTED =
  'The work it is stacked on could not be committed, so it stays held. Commit that work in its chat, then start it again.';

async function stackedWorkCommitted(deps: ShipRouteDeps, threadChatId: string): Promise<boolean> {
  try {
    return await stackedOnWorkCommitted(shipDepsOf(deps), threadChatId);
  } catch {
    return false;
  }
}

export function threadErrorStatus(error: unknown): { status: number; message: string } | null {
  return error instanceof ThreadError ? { status: 409, message: error.message } : null;
}

export function threadRoutes(deps: ThreadRouteDeps): Router {
  const { db, workspaceId, fixedRunProvider, nativeTerminals } = deps;
  const router = Router();

  const known = async (id: string) => {
    const found = await db.query(
      'SELECT 1 FROM conversations WHERE id = $1 AND workspace_id = $2',
      [id, workspaceId],
    );
    if (!found.rowCount) throw new ConversationNotFoundError(id);
  };

  router.get('/threads', async (req, res) => {
    const query = parseQuery(allThreadsQuerySchema, req);
    const threads = await listAllThreads(db, workspaceId, {
      statuses: query.status,
      camp: query.camp ?? null,
    });
    const body: AllThreadsResponse = { threads };
    res.json(body);
  });

  router.post('/threads/:id/settle', async (req, res) => {
    const id = paramId(req);
    await known(id);
    const body: SettleThreadResponse = await settleByUser({ db, workspaceId, nativeTerminals }, id);
    res.json(body);
  });

  router.post('/threads/:id/reopen', async (req, res) => {
    const id = paramId(req);
    await known(id);
    const body: SettleThreadResponse = await reopenByUser({ db, workspaceId }, id);
    res.json(body);
  });

  router.get('/conversations/:id/threads', async (req, res) => {
    const id = paramId(req);
    await known(id);
    const body: ThreadsResponse = { threads: await threadRows(db, id) };
    res.json(body);
  });

  router.post('/conversations/:id/threads/:threadChatId/start', async (req, res) => {
    const id = paramId(req);
    const threadChatId = paramId(req, 'threadChatId');
    await known(id);
    const thread = await getThread(db, threadChatId);
    if (thread?.parentConversationId !== id) throw new ThreadError(NOT_THIS_CHATS_THREAD);
    const held = thread.startedAt === null;
    if (held && thread.stackedOn !== null && !(await stackedWorkCommitted(deps, threadChatId))) {
      throw new ThreadError(STACKED_WORK_NOT_COMMITTED);
    }
    await startHeldThread(
      {
        db,
        workspaceId,
        resolveTarget: (conversationId) =>
          resolveRunTarget({ db, workspaceId, fixedRunProvider }, conversationId),
      },
      threadChatId,
      STARTED_BY_USER,
    );
    const body: ThreadsResponse = { threads: await threadRows(db, id) };
    res.json(body);
  });

  router.post('/conversations/:id/threads/:threadChatId/skip-check', async (req, res) => {
    const id = paramId(req);
    const threadChatId = paramId(req, 'threadChatId');
    await known(id);
    const thread = await getThread(db, threadChatId);
    if (thread?.parentConversationId !== id) throw new ThreadError(NOT_THIS_CHATS_THREAD);
    await skipCheck(db, workspaceId, threadChatId);
    const body: ThreadsResponse = { threads: await threadRows(db, id) };
    res.json(body);
  });

  router.post('/conversations/:id/thread-suggestions/:suggestionId/start', async (req, res) => {
    const id = paramId(req);
    await known(id);
    const body = await startSuggestion(
      {
        db,
        workspaceId,
        resolveTarget: (conversationId) =>
          resolveRunTarget({ db, workspaceId, fixedRunProvider }, conversationId),
      },
      id,
      paramId(req, 'suggestionId'),
    );
    res.json(body);
  });

  return router;
}
